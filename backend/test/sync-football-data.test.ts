import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { ensureCompetition, provisionalSeason, syncMatches, syncStandings, syncTeams, type Fetch } from "../src/sync/footballData";
import competitionFixture from "./fixtures/football-data-competition.json";
import matchesFixture from "./fixtures/football-data-matches.json";
import standingsFixture from "./fixtures/football-data-standings.json";
import teamsFixture from "./fixtures/football-data-teams.json";
import { countingDb, createAdmin, nowPlus } from "./helpers";
import { addMember, createSession, pointsOf, pred, resetDb, send } from "./game";

type FdMatch = (typeof matchesFixture.matches)[number] & { status: string; score: { fullTime: { home: number | null; away: number | null } } };

type FakeOptions = { status?: number; mutate?: (matches: FdMatch[]) => void };

/** fetch factice servant les fixtures football-data v4 ; mémorise les requêtes reçues. */
function fakeFetch(opts: FakeOptions = {}) {
  const calls: { url: URL; token: string | null }[] = [];
  const f = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = new Request(input, init);
    const url = new URL(req.url);
    calls.push({ url, token: req.headers.get("X-Auth-Token") });
    if (opts.status) {
      return new Response(JSON.stringify({ message: "You reached your request limit." }), {
        status: opts.status,
        statusText: "Too Many Requests",
      });
    }
    const path = url.pathname;
    let body: unknown;
    if (path === "/v4/competitions/FL1") body = competitionFixture;
    else if (path === "/v4/competitions/FL1/teams") body = teamsFixture;
    else if (path === "/v4/competitions/FL1/standings") body = standingsFixture;
    else if (path === "/v4/competitions/FL1/matches") {
      const copy = structuredClone(matchesFixture) as unknown as { matches: FdMatch[] };
      opts.mutate?.(copy.matches);
      body = copy;
    } else return new Response("{}", { status: 404 });
    return Response.json(body);
  }) as Fetch;
  return Object.assign(f, { calls });
}

/** Remplace le fetch global (même isolat que le worker testé) le temps d'un appel. */
async function withGlobalFetch<T>(f: Fetch, run: () => Promise<T>): Promise<T> {
  const previous = globalThis.fetch;
  globalThis.fetch = f;
  try {
    return await run();
  } finally {
    globalThis.fetch = previous;
  }
}

const matchRow = (id: number) =>
  env.DB.prepare("SELECT * FROM matches WHERE id = ?")
    .bind(id)
    .first<{ kickoff_utc: string; status: string; matchday: number; home_score: number | null; away_score: number | null; score_source: string | null }>();

const logs = async () =>
  (await env.DB.prepare("SELECT job, ok, detail FROM sync_log ORDER BY id").all<{ job: string; ok: number; detail: string | null }>()).results;

const count = async (sql: string) => (await env.DB.prepare(sql).first<{ n: number }>())!.n;

describe("synchro football-data.org", () => {
  beforeEach(async () => {
    await resetDb();
  });

  it("création de session FL1 → compétition, 18 clubs, matchs et classement importés", async () => {
    const fake = fakeFetch();
    const admin = await createAdmin();
    const session = await withGlobalFetch(fake, () => createSession(admin));
    expect(session.season).toBe(2026);

    const comp = await env.DB.prepare("SELECT * FROM competitions WHERE code = 'FL1' AND season = 2026").first<Record<string, unknown>>();
    expect(comp).toMatchObject({ name: "Ligue 1", enabled: 1, odds_sport_key: "soccer_france_ligue_one", current_matchday: 2 });
    expect(await count("SELECT COUNT(*) AS n FROM teams")).toBe(18);
    expect(await env.DB.prepare("SELECT * FROM teams WHERE id = 524").first()).toMatchObject({
      name: "Paris Saint-Germain FC", short_name: "PSG", tla: "PSG", crest_url: "https://crests.football-data.org/524.png",
    });
    expect(await count("SELECT COUNT(*) AS n FROM matches WHERE competition_code = 'FL1' AND season = 2026")).toBe(18);
    expect(await matchRow(544001)).toMatchObject({
      matchday: 1, kickoff_utc: "2026-08-14T15:00:00.000Z", status: "FINISHED", home_score: 2, away_score: 1, score_source: "football-data",
    });
    expect(await matchRow(544010)).toMatchObject({ matchday: 2, status: "SCHEDULED", home_score: null, away_score: null, score_source: null });

    const standings = JSON.parse(comp!.standings_json as string);
    expect(standings).toHaveLength(18);
    expect(Object.keys(standings[0]).sort()).toEqual(
      ["position", "teamId", "playedGames", "won", "draw", "lost", "points", "goalsFor", "goalsAgainst", "goalDifference"].sort(),
    );
    const first = standingsFixture.standings[0].table[0];
    expect(standings[0]).toEqual({
      position: 1, teamId: first.team.id, playedGames: first.playedGames, won: first.won, draw: first.draw, lost: first.lost,
      points: first.points, goalsFor: first.goalsFor, goalsAgainst: first.goalsAgainst, goalDifference: first.goalDifference,
    });
    expect(comp!.standings_updated_at).toBeTruthy();

    // en-tête, base URL et saison
    expect(fake.calls.length).toBeGreaterThanOrEqual(4);
    for (const c of fake.calls) {
      expect(c.token).toBe("test-football-data");
      expect(c.url.origin + c.url.pathname).toMatch(/^https:\/\/api\.football-data\.org\/v4\/competitions\/FL1/);
    }
    for (const p of ["teams", "matches", "standings"]) {
      expect(fake.calls.find((c) => c.url.pathname.endsWith(p))!.url.searchParams.get("season")).toBe("2026");
    }
    expect((await logs()).filter((l) => l.job === "referentiel:FL1")).toEqual([{ job: "referentiel:FL1", ok: 1, detail: null }]);
  });

  it("football-data injoignable : aucun appel réseau, repli sur la saison provisoire, erreur journalisée", async () => {
    // fetch global = celui de test/no-network.ts : il échoue ; la création de session passe quand même
    const admin = await createAdmin();
    const session = await createSession(admin);
    // règle provisoire recalculée ici (indépendante de la date d'exécution) : année du dernier 1er août UTC
    const now = new Date();
    const y = now.getUTCFullYear();
    const expected = now.getTime() >= Date.UTC(y, 7, 1) ? y : y - 1;
    expect(session.season).toBe(expected);
    expect(
      await env.DB.prepare("SELECT name, enabled FROM competitions WHERE code = 'FL1' AND season = ?").bind(expected).first(),
    ).toEqual({ name: "Ligue 1", enabled: 1 });
    const errs = (await logs()).filter((l) => l.job === "referentiel:FL1");
    expect(errs).toHaveLength(1);
    expect(errs[0].ok).toBe(0);
    expect(errs[0].detail).toContain("réseau désactivé en test");
  });

  it("saison provisoire : année du dernier 1er août UTC", () => {
    expect(provisionalSeason(new Date("2027-07-31T23:59:59Z"))).toBe(2026);
    expect(provisionalSeason(new Date("2027-08-01T00:00:00Z"))).toBe(2027);
    expect(provisionalSeason(new Date("2026-11-23T12:00:00Z"))).toBe(2026);
  });

  it("2e création de session sur la même ligue : seul l'appel compétition, pas de synchro complète", async () => {
    const admin = await createAdmin();
    await withGlobalFetch(fakeFetch(), () => createSession(admin));
    await env.DB.prepare("UPDATE competitions SET enabled = 0 WHERE code = 'FL1'").run();
    const second = fakeFetch({ mutate: (ms) => { ms[9].utcDate = "2026-08-21T19:45:00Z"; } });
    const s2 = await withGlobalFetch(second, () => createSession(admin, 1, 10, "Les collègues"));
    expect(s2.season).toBe(2026);
    expect(second.calls.map((c) => c.url.pathname)).toEqual(["/v4/competitions/FL1"]);
    expect((await matchRow(544010))!.kickoff_utc).toBe("2026-08-21T15:00:00.000Z"); // calendrier non resynchronisé
    expect(await env.DB.prepare("SELECT enabled FROM competitions WHERE code = 'FL1' AND season = 2026").first()).toEqual({ enabled: 1 });
  });

  it("2e synchro : horaire modifié → kickoff_utc mis à jour", async () => {
    expect(await ensureCompetition(env, "FL1", fakeFetch())).toBe(2026);
    await syncMatches(env, "FL1", 2026, undefined, fakeFetch({ mutate: (ms) => { ms[9].utcDate = "2026-08-21T19:45:00Z"; } }));
    expect((await matchRow(544010))!.kickoff_utc).toBe("2026-08-21T19:45:00.000Z");
    // même instant dans un autre format : aucune écriture
    const before = await env.DB.prepare("SELECT updated_at FROM matches WHERE id = 544010").first<{ updated_at: string }>();
    await syncMatches(env, "FL1", 2026, undefined, fakeFetch({ mutate: (ms) => { ms[9].utcDate = "2026-08-21T21:45:00+02:00"; } }));
    expect(await env.DB.prepare("SELECT kickoff_utc, updated_at FROM matches WHERE id = 544010").first()).toEqual({
      kickoff_utc: "2026-08-21T19:45:00.000Z", updated_at: before!.updated_at,
    });
  });

  it("migration 0003 : kickoff_utc existants normalisés au format toISOString", async () => {
    const samples = ["2026-08-14T15:00:00Z", "2026-08-14T15:00:00.000Z", "2026-08-14T15:00:00.5Z", "2026-12-31T23:59:59.123Z"];
    await env.DB.prepare("INSERT INTO teams (id, name) VALUES (1, 'A'), (2, 'B')").run();
    const insert = env.DB.prepare(
      "INSERT INTO matches (id, competition_code, season, matchday, kickoff_utc, home_team_id, away_team_id, status, updated_at) VALUES (?, 'FL1', 2026, 1, ?, 1, 2, 'SCHEDULED', 'x')",
    );
    await env.DB.batch(samples.map((k, i) => insert.bind(i + 1, k)));
    const migration = env.TEST_MIGRATIONS.find((m) => m.name.startsWith("0003"));
    expect(migration).toBeDefined();
    for (const q of migration!.queries) await env.DB.prepare(q).run();
    const rows = (await env.DB.prepare("SELECT id, kickoff_utc FROM matches ORDER BY id").all<{ id: number; kickoff_utc: string }>()).results;
    expect(rows.map((r) => r.kickoff_utc)).toEqual(samples.map((k) => new Date(k).toISOString()));
  });

  it("transmet les filtres dateFrom/dateTo/matchday", async () => {
    const fake = fakeFetch();
    await syncMatches(env, "FL1", 2026, { dateFrom: "2026-08-20", dateTo: "2026-08-24", matchday: 2 }, fake);
    const q = fake.calls[0].url.searchParams;
    expect([q.get("season"), q.get("dateFrom"), q.get("dateTo"), q.get("matchday")]).toEqual(["2026", "2026-08-20", "2026-08-24", "2"]);
  });

  it("score corrigé par l'admin : score et statut conservés, horaire et journée mis à jour", async () => {
    await ensureCompetition(env, "FL1", fakeFetch());
    await env.DB.prepare("UPDATE matches SET home_score = 5, away_score = 4, score_source = 'admin' WHERE id = 544001").run();
    await syncMatches(env, "FL1", 2026, undefined, fakeFetch({
      mutate: (ms) => {
        ms[0].utcDate = "2026-08-14T20:00:00Z";
        ms[0].matchday = 3;
        ms[0].status = "POSTPONED";
        ms[0].score.fullTime = { home: 0, away: 0 };
      },
    }));
    expect(await matchRow(544001)).toMatchObject({
      kickoff_utc: "2026-08-14T20:00:00.000Z", matchday: 3, home_score: 5, away_score: 4, score_source: "admin", status: "FINISHED",
    });
  });

  it("cotes corrigées par l'admin : le score football-data est toujours importé", async () => {
    const admin = await createAdmin();
    const { id: sid } = await withGlobalFetch(fakeFetch(), () => createSession(admin));
    const alice = await addMember(admin, sid, "0610000000", "alice");
    await pred(alice.id, 544010, 2, 1);
    const patched = await send("PATCH", "/admin/matches/544010", { odds: { home: 1.5, draw: 4, away: 6 } }, admin);
    expect(patched.status).toBe(200);
    await syncMatches(env, "FL1", 2026, undefined, fakeFetch({
      mutate: (ms) => { ms[9].utcDate = nowPlus(-120); ms[9].status = "FINISHED"; ms[9].score.fullTime = { home: 2, away: 1 }; },
    }));
    expect(await matchRow(544010)).toMatchObject({ status: "FINISHED", home_score: 2, away_score: 1, score_source: "football-data" });
    const rows = await pointsOf(544010);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ exact_ok: 1, base_points: 15, provisional: 0 });
  });

  it("passage à FINISHED → match_points calculés", async () => {
    const admin = await createAdmin();
    const { id: sid } = await withGlobalFetch(fakeFetch(), () => createSession(admin));
    const alice = await addMember(admin, sid, "0610000000", "alice");
    await pred(alice.id, 544010, 2, 1);
    expect(await pointsOf(544010)).toEqual([]);

    await syncMatches(env, "FL1", 2026, undefined, fakeFetch({
      // coup d'envoi récent : le membre (inscrit il y a ~70 j) l'était déjà
      mutate: (ms) => { ms[9].utcDate = nowPlus(-120); ms[9].status = "FINISHED"; ms[9].score.fullTime = { home: 2, away: 1 }; },
    }));
    expect(await matchRow(544010)).toMatchObject({ status: "FINISHED", home_score: 2, away_score: 1, score_source: "football-data" });
    const rows = await pointsOf(544010);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ session_id: sid, user_id: alice.id, exact_ok: 1, provisional: 0 });
    expect(rows[0].total).toBeGreaterThan(0);
  });

  it("match terminé via SportAPI avec un autre score → score conservé, écart journalisé", async () => {
    await ensureCompetition(env, "FL1", fakeFetch());
    await env.DB.prepare("UPDATE matches SET home_score = 3, away_score = 1, score_source = 'sportapi' WHERE id = 544001").run();
    // 544002 : même score des deux côtés → pas d'alerte
    await env.DB.prepare("UPDATE matches SET score_source = 'sportapi' WHERE id = 544002").run();
    await env.DB.prepare("DELETE FROM sync_log").run();

    await syncMatches(env, "FL1", 2026, undefined, fakeFetch());
    expect(await matchRow(544001)).toMatchObject({ status: "FINISHED", home_score: 3, away_score: 1, score_source: "sportapi" });
    expect(await matchRow(544002)).toMatchObject({ home_score: 0, away_score: 0, score_source: "sportapi" });
    const errs = (await logs()).filter((l) => l.ok === 0);
    expect(errs).toEqual([{ job: "football-data:matches:FL1", ok: 0, detail: "écart de score match 544001" }]);
  });

  it("direct SportAPI en cours : football-data (en retard) ne fait pas reculer le match", async () => {
    await ensureCompetition(env, "FL1", fakeFetch());
    await env.DB.prepare("UPDATE matches SET status = 'LIVE', home_score = 1, away_score = 0, score_source = 'sportapi' WHERE id = 544010").run();
    await syncMatches(env, "FL1", 2026, undefined, fakeFetch());
    expect(await matchRow(544010)).toMatchObject({ status: "LIVE", home_score: 1, away_score: 0, score_source: "sportapi" });
    // … mais il prend le relais quand il donne le score final
    await syncMatches(env, "FL1", 2026, undefined, fakeFetch({
      mutate: (ms) => { ms[9].status = "FINISHED"; ms[9].score.fullTime = { home: 2, away: 0 }; },
    }));
    expect(await matchRow(544010)).toMatchObject({ status: "FINISHED", home_score: 2, away_score: 0, score_source: "football-data" });
  });

  it("9 matchs terminés + 3 statuts inconnus : nombre de requêtes D1 borné", async () => {
    const admin = await createAdmin();
    const { id: sid } = await withGlobalFetch(fakeFetch(), () => createSession(admin));
    const alice = await addMember(admin, sid, "0610000000", "alice");
    const ids = matchesFixture.matches.slice(9, 18).map((m) => m.id);
    for (const id of ids) await pred(alice.id, id, 2, 1);
    const { db, calls } = countingDb(env.DB);
    await syncMatches({ ...env, DB: db }, "FL1", 2026, undefined, fakeFetch({
      mutate: (ms) => {
        for (const m of ms.slice(9, 18)) Object.assign(m, { utcDate: nowPlus(-120), status: "FINISHED", score: { fullTime: { home: 2, away: 1 } } });
        for (const m of ms.slice(0, 3)) m.status = "ABANDONED";
      },
    }));
    expect(calls.n).toBeLessThanOrEqual(15);
    for (const id of ids) expect((await pointsOf(id)).map((p) => p.exact_ok)).toEqual([1]);
    expect((await logs()).filter((l) => l.ok === 0 && l.detail?.startsWith("statut inconnu"))).toHaveLength(3);
  });

  it("réponse HTTP 429 → sync_log.ok = 0, aucune exception", async () => {
    const f = fakeFetch({ status: 429 });
    await expect(syncMatches(env, "FL1", 2026, undefined, f)).resolves.toBeUndefined();
    await expect(syncTeams(env, "FL1", 2026, f)).resolves.toBeUndefined();
    await expect(syncStandings(env, "FL1", 2026, f)).resolves.toBeUndefined();
    const l = await logs();
    expect(l).toHaveLength(3);
    for (const row of l) {
      expect(row.ok).toBe(0);
      expect(row.detail).toMatch(/^HTTP 429/);
    }
    expect(await count("SELECT COUNT(*) AS n FROM matches")).toBe(0);
  });

  it("réponse HTTP 400 → le message de football-data est journalisé", async () => {
    const f = (async () =>
      new Response(JSON.stringify({ message: "Your API token is invalid.", errorCode: 400 }), {
        status: 400,
        statusText: "Bad Request",
        headers: { "Content-Type": "application/json" },
      })) as Fetch;
    await syncStandings(env, "FL1", 2026, f);
    const [row] = await logs();
    expect(row.ok).toBe(0);
    expect(row.detail).toBe("HTTP 400 Bad Request : Your API token is invalid.");
  });

  it("statut inconnu → match ignoré et journalisé, les autres importés", async () => {
    await env.DB.prepare("INSERT INTO competitions (code, season, name) VALUES ('FL1', 2026, 'Ligue 1')").run();
    await syncMatches(env, "FL1", 2026, undefined, fakeFetch({ mutate: (ms) => { ms[9].status = "ABANDONED"; } }));
    expect(await matchRow(544010)).toBeNull();
    expect(await count("SELECT COUNT(*) AS n FROM matches")).toBe(17);
    // clubs référencés par les matchs créés à la volée
    expect(await count("SELECT COUNT(*) AS n FROM teams")).toBe(18);
    const errs = (await logs()).filter((l) => l.ok === 0);
    expect(errs).toHaveLength(1);
    expect(errs[0].detail).toContain("544010");
  });
});
