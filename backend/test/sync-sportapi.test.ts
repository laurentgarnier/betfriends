import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { normalizeStats } from "../src/domain/teamNames";
import type { Fetch } from "../src/sync/footballData";
import { syncLive } from "../src/sync/sportApi";
import fixturesFixture from "./fixtures/sportapi-fixtures-date.json";
import { countingDb, createAdmin } from "./helpers";
import { addMember, createSession, json, pointsOf, pred, resetDb, send } from "./game";

type Fixture = (typeof fixturesFixture.data)[number] & { minute: number | string | null; status: string; home_score: number | null; away_score: number | null };
type FakeOptions = { status?: number; kickoff?: string; mutate?: (fixtures: Fixture[]) => void };

/** fetch factice SportAPI : sert les fixtures dont la date UTC de coup d'envoi correspond à la date demandée. */
function fakeFetch(opts: FakeOptions = {}) {
  const calls: { url: URL; key: string | null }[] = [];
  const f = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = new Request(input, init);
    const url = new URL(req.url);
    calls.push({ url, key: req.headers.get("X-Api-Key") });
    if (opts.status) return new Response(JSON.stringify({ success: false }), { status: opts.status, statusText: "Too Many Requests" });
    const m = url.pathname.match(/^\/api\/fixtures\/date\/(\d{4}-\d{2}-\d{2})$/);
    if (!m) return new Response("{}", { status: 404 });
    const data = structuredClone(fixturesFixture.data) as Fixture[];
    if (opts.kickoff) for (const d of data) d.kickoff_utc = opts.kickoff;
    opts.mutate?.(data);
    return Response.json({ success: true, data: data.filter((d) => d.kickoff_utc.slice(0, 10) === m[1]) });
  }) as Fetch;
  return Object.assign(f, { calls });
}

const PSG = 524, OM = 516, OL = 523, ASM = 548, OTHER = 999;

async function seedTeams() {
  await env.DB.prepare(
    `INSERT INTO teams (id, name, short_name, tla) VALUES
       (524, 'Paris Saint-Germain FC', 'PSG', 'PSG'), (516, 'Olympique de Marseille', 'Marseille', 'MAR'),
       (523, 'Olympique Lyonnais', 'Lyon', 'OL'), (548, 'AS Monaco FC', 'Monaco', 'ASM'),
       (999, 'Équipe Fantôme', 'Fantôme', 'FAN')`,
  ).run();
}

let nextId = 7000;
async function seed(season: number, home: number, away: number, kickoff: string, extra: { status?: string; adminScore?: boolean } = {}) {
  const id = ++nextId;
  await env.DB.prepare(
    `INSERT INTO matches (id, competition_code, season, matchday, kickoff_utc, home_team_id, away_team_id, status, score_source, updated_at)
     VALUES (?, 'FL1', ?, 1, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(id, season, kickoff, home, away, extra.status ?? "SCHEDULED", extra.adminScore ? "admin" : null, kickoff)
    .run();
  return id;
}

const matchRow = (id: number) =>
  env.DB.prepare("SELECT status, live_minute, home_score, away_score, score_source, sportapi_fixture_id, updated_at FROM matches WHERE id = ?")
    .bind(id)
    .first<Record<string, unknown>>();

const logs = async () =>
  (await env.DB.prepare("SELECT job, ok, detail FROM sync_log ORDER BY id").all<{ job: string; ok: number; detail: string | null }>()).results;

const minus = (d: Date, minutes: number) => new Date(d.getTime() - minutes * 60000).toISOString();

describe("direct SportAPI", () => {
  let admin: string;
  let season: number;

  beforeEach(async () => {
    await resetDb();
    admin = await createAdmin();
    season = (await createSession(admin)).season; // fetch global désactivé : saison provisoire, aucun match importé
    await seedTeams();
  });

  it("aucun match en fenêtre → called: false et aucun appel", async () => {
    const now = new Date();
    await seed(season, PSG, OM, minus(now, 200)); // commencé il y a plus de 2 h 30
    await seed(season, OL, ASM, minus(now, -30)); // dans 30 min
    await seed(season, ASM, PSG, minus(now, 60), { status: "FINISHED" });
    await seed(season, OM, OL, minus(now, 60), { adminScore: true }); // score corrigé par l'admin
    await seed(season, OL, PSG, minus(now, 400), { status: "LIVE" }); // LIVE mais commencé il y a plus de 6 h
    await seed(season, OM, ASM, minus(now, 200)); // SCHEDULED au-delà de 2 h 30 : hors fenêtre
    await seed(season - 1, PSG, OL, minus(now, 60)); // saison sans session
    // compétition dont la seule session est clôturée
    await env.DB.prepare(
      `INSERT INTO sessions (name, competition_code, season, start_matchday, end_matchday, stake, invite_code, created_at, closed_at)
       VALUES ('Finie', 'PL', ?, 1, 2, 'x', 'closedpl', ?, ?)`,
    ).bind(season, minus(now, 9000), minus(now, 100)).run();
    await env.DB.prepare(
      `INSERT INTO matches (id, competition_code, season, matchday, kickoff_utc, home_team_id, away_team_id, status, updated_at)
       VALUES (?, 'PL', ?, 1, ?, ?, ?, 'SCHEDULED', ?)`,
    ).bind(++nextId, season, minus(now, 60), OL, ASM, minus(now, 60)).run();
    const fake = fakeFetch();
    expect(await syncLive(env, now, fake)).toEqual({ called: false, updated: 0 });
    expect(fake.calls).toHaveLength(0);
  });

  it("match en cours mis à jour (score, minute, LIVE) et points provisoires", async () => {
    const now = new Date();
    const kickoff = minus(now, 63);
    const s = await createSession(admin, 1, 10, "Autre");
    const alice = await addMember(admin, s.id, "0611111111", "alice");
    const id = await seed(season, PSG, OM, kickoff);
    await pred(alice.id, id, 2, 1);
    const fake = fakeFetch({ kickoff });

    expect(await syncLive(env, now, fake)).toEqual({ called: true, updated: 1 });
    expect(await matchRow(id)).toMatchObject({
      status: "LIVE", live_minute: "63", home_score: 2, away_score: 1, score_source: "sportapi", sportapi_fixture_id: "spa_9001",
    });
    const pts = await pointsOf(id);
    expect(pts).toHaveLength(1);
    expect(pts[0]).toMatchObject({ exact_ok: 1, provisional: 1 });

    // appel : date UTC du jour, en-tête X-Api-Key
    expect(fake.calls.length).toBeGreaterThanOrEqual(1);
    for (const c of fake.calls) {
      expect(c.key).toBe("test-sportapi");
      expect(c.url.origin).toBe("https://sportapi.ai");
    }
    expect(fake.calls.map((c) => c.url.pathname)).toContain(`/api/fixtures/date/${kickoff.slice(0, 10)}`);

    // noms SportAPI mémorisés
    const names = await env.DB.prepare("SELECT id, sportapi_name FROM teams WHERE id IN (524, 516) ORDER BY id").all();
    expect(names.results).toEqual([{ id: OM, sportapi_name: "Marseille" }, { id: PSG, sportapi_name: "Paris Saint Germain" }]);

    // 2e passage sans changement : aucune écriture
    const before = (await matchRow(id))!.updated_at;
    expect(await syncLive(env, now, fakeFetch({ kickoff }))).toEqual({ called: true, updated: 0 });
    expect((await matchRow(id))!.updated_at).toBe(before);
  });

  it("mi-temps : minute « HT » ; prefix de nom (Lyon ↔ Olympique Lyonnais)", async () => {
    const now = new Date();
    const kickoff = minus(now, 50);
    const id = await seed(season, OL, ASM, kickoff);
    expect(await syncLive(env, now, fakeFetch({ kickoff }))).toEqual({ called: true, updated: 1 });
    expect(await matchRow(id)).toMatchObject({ status: "LIVE", live_minute: "HT", home_score: 0, away_score: 0 });
  });

  it("FT → FINISHED, minute effacée, points définitifs", async () => {
    const now = new Date();
    const kickoff = minus(now, 110);
    const s = await createSession(admin, 1, 10, "Autre");
    const alice = await addMember(admin, s.id, "0611111111", "alice");
    const id = await seed(season, PSG, OM, kickoff, { status: "LIVE" });
    await pred(alice.id, id, 1, 0);
    const fake = fakeFetch({
      kickoff,
      mutate: (ds) => Object.assign(ds[0], { status: "FT", minute: null, home_score: 3, away_score: 1 }),
    });
    expect(await syncLive(env, now, fake)).toEqual({ called: true, updated: 1 });
    expect(await matchRow(id)).toMatchObject({ status: "FINISHED", live_minute: null, home_score: 3, away_score: 1 });
    const pts = await pointsOf(id);
    expect(pts).toHaveLength(1);
    expect(pts[0]).toMatchObject({ outcome_ok: 1, exact_ok: 0, provisional: 0 });
  });

  it("match encore LIVE après 2 h 30 : le FT arrive à now − 3 h → FINISHED, points définitifs", async () => {
    const now = new Date();
    const kickoff = minus(now, 180);
    const s = await createSession(admin, 1, 10, "Autre");
    const alice = await addMember(admin, s.id, "0611111111", "alice");
    const id = await seed(season, PSG, OM, kickoff, { status: "LIVE" });
    await env.DB.prepare("UPDATE matches SET home_score = 2, away_score = 1, live_minute = '120' WHERE id = ?").bind(id).run();
    await pred(alice.id, id, 2, 1);
    const fake = fakeFetch({ kickoff, mutate: (ds) => Object.assign(ds[0], { status: "AET", minute: null, home_score: 2, away_score: 1 }) });
    expect(await syncLive(env, now, fake)).toEqual({ called: true, updated: 1 });
    expect(await matchRow(id)).toMatchObject({ status: "FINISHED", live_minute: null, home_score: 2, away_score: 1 });
    const pts = await pointsOf(id);
    expect(pts).toHaveLength(1);
    expect(pts[0]).toMatchObject({ exact_ok: 1, provisional: 0 });
  });

  it("minute vide pendant LIVE → NULL", async () => {
    const now = new Date();
    const kickoff = minus(now, 63);
    const id = await seed(season, PSG, OM, kickoff);
    const fake = fakeFetch({ kickoff, mutate: (ds) => { ds[0].minute = ""; } });
    expect((await syncLive(env, now, fake)).updated).toBe(1);
    expect(await matchRow(id)).toMatchObject({ status: "LIVE", live_minute: null, home_score: 2, away_score: 1 });
  });

  it("club inconnu → match inchangé + sync_log.ok = 0", async () => {
    const now = new Date();
    const kickoff = minus(now, 63);
    const id = await seed(season, OTHER, OM, kickoff);
    const before = await matchRow(id);
    expect(await syncLive(env, now, fakeFetch({ kickoff }))).toEqual({ called: true, updated: 0 });
    expect(await matchRow(id)).toEqual(before);
    const errs = (await logs()).filter((l) => l.job === "live" && l.ok === 0);
    expect(errs).toHaveLength(1);
    expect(errs[0].detail).toBe("match non trouvé: Équipe Fantôme - Olympique de Marseille");
    // pas de journalisation des clubs étrangers (Arsenal, Real Madrid…)
    expect((await logs()).some((l) => l.detail?.includes("Arsenal"))).toBe(false);
  });

  it("coup d'envoi à ±12 h seulement", async () => {
    const now = new Date();
    const kickoff = minus(now, 63);
    const id = await seed(season, PSG, OM, kickoff);
    const far = new Date(new Date(kickoff).getTime() - 13 * 3600000).toISOString();
    const fake = fakeFetch({ kickoff, mutate: (ds) => { ds[0].kickoff_utc = far; } });
    expect((await syncLive(env, now, fake)).updated).toBe(0);
    expect((await matchRow(id))!.status).toBe("SCHEDULED");
  });

  it("deux fixtures candidates → ambigu, match ignoré", async () => {
    const now = new Date();
    const kickoff = minus(now, 63);
    const id = await seed(season, PSG, OM, kickoff);
    const fake = fakeFetch({ kickoff, mutate: (ds) => { ds.push({ ...ds[0], id: "spa_dup" }); } });
    expect((await syncLive(env, now, fake)).updated).toBe(0);
    expect((await matchRow(id))!.status).toBe("SCHEDULED");
    expect((await logs()).some((l) => l.ok === 0 && l.detail?.startsWith("ambigu"))).toBe(true);
  });

  it("sportapi_name existant prioritaire et jamais écrasé", async () => {
    const now = new Date();
    const kickoff = minus(now, 63);
    await env.DB.prepare("UPDATE teams SET sportapi_name = 'PSG Paris' WHERE id = ?").bind(PSG).run();
    const id = await seed(season, PSG, OM, kickoff);
    const fake = fakeFetch({ kickoff, mutate: (ds) => { ds[0].home_team = "PSG Paris"; } });
    expect((await syncLive(env, now, fake)).updated).toBe(1);
    expect((await matchRow(id))!.status).toBe("LIVE");
    expect(await env.DB.prepare("SELECT sportapi_name FROM teams WHERE id = ?").bind(PSG).first()).toEqual({ sportapi_name: "PSG Paris" });
  });

  it("match commencé la veille (UTC) → appel des deux dates", async () => {
    const now = new Date("2026-11-23T00:30:00Z");
    const kickoff = "2026-11-22T23:00:00Z";
    const id = await seed(season, PSG, OM, kickoff);
    const fake = fakeFetch({ kickoff });
    expect(await syncLive(env, now, fake)).toEqual({ called: true, updated: 1 });
    expect(fake.calls.map((c) => c.url.pathname).sort()).toEqual(["/api/fixtures/date/2026-11-22", "/api/fixtures/date/2026-11-23"]);
    expect((await matchRow(id))!.status).toBe("LIVE");
  });

  it("statut SportAPI inconnu → journalisé, match ignoré", async () => {
    const now = new Date();
    const kickoff = minus(now, 63);
    const id = await seed(season, PSG, OM, kickoff);
    const fake = fakeFetch({ kickoff, mutate: (ds) => { ds[0].status = "Abandoned"; } });
    expect((await syncLive(env, now, fake)).updated).toBe(0);
    expect((await matchRow(id))!.status).toBe("SCHEDULED");
    expect((await logs()).some((l) => l.job === "live" && l.ok === 0 && l.detail?.includes("Abandoned"))).toBe(true);
  });

  it("cotes corrigées par l'admin : le direct SportAPI continue et les points sont calculés", async () => {
    const now = new Date();
    const kickoff = minus(now, 63);
    const s = await createSession(admin, 1, 10, "Autre");
    const alice = await addMember(admin, s.id, "0611111111", "alice");
    const id = await seed(season, PSG, OM, kickoff);
    await pred(alice.id, id, 2, 1);
    expect((await send("PATCH", `/admin/matches/${id}`, { odds: { home: 1.5, draw: 4, away: 6 } }, admin)).status).toBe(200);
    expect(await syncLive(env, now, fakeFetch({ kickoff }))).toEqual({ called: true, updated: 1 });
    expect(await matchRow(id)).toMatchObject({ status: "LIVE", home_score: 2, away_score: 1, score_source: "sportapi" });
    const pts = await pointsOf(id);
    expect(pts).toHaveLength(1);
    expect(pts[0]).toMatchObject({ exact_ok: 1, base_points: 15, provisional: 1 });
  });

  it("score corrigé par l'admin : SportAPI ne l'écrase plus, les autres matchs sont suivis", async () => {
    const now = new Date();
    const kickoff = minus(now, 63);
    const fixed = await seed(season, PSG, OM, kickoff);
    const other = await seed(season, OL, ASM, kickoff);
    expect((await send("PATCH", `/admin/matches/${fixed}`, { homeScore: 0, awayScore: 0, status: "LIVE" }, admin)).status).toBe(200);
    expect(await syncLive(env, now, fakeFetch({ kickoff }))).toEqual({ called: true, updated: 1 });
    expect(await matchRow(fixed)).toMatchObject({ status: "LIVE", home_score: 0, away_score: 0, score_source: "admin" });
    expect(await matchRow(other)).toMatchObject({ status: "LIVE", score_source: "sportapi" });
  });

  it("500 fixtures leurres + 9 matchs en fenêtre : résultat correct, normalisations bornées", async () => {
    const now = new Date();
    const kickoff = minus(now, 63);
    const words = ["Alpha", "Bravo", "Charlie", "Delta", "Echo", "Foxtrot", "Golf", "Hotel", "India", "Juliett", "Kilo", "Lima",
      "Mike", "November", "Oscar", "Papa", "Quebec", "Romeo"];
    await env.DB.batch(words.map((w, i) => env.DB.prepare("INSERT INTO teams (id, name, short_name) VALUES (?, ?, ?)").bind(200 + i, `${w} FC`, w)));
    const ids: number[] = [];
    for (let i = 0; i < 18; i += 2) ids.push(await seed(season, 200 + i, 201 + i, kickoff));
    // noms de leurres sans chiffres (les nombres sont ignorés à la normalisation)
    const letters = (n: number) => String.fromCharCode(97 + (n % 26)) + String.fromCharCode(97 + Math.floor(n / 26));
    const far = new Date(Date.parse(kickoff) + 20 * 3600000).toISOString();
    const fixtures: Fixture[] = [];
    for (let i = 0; i < 500; i++) {
      fixtures.push({
        id: `decoy${i}`, league_id: "x", kickoff_utc: i % 2 === 0 ? kickoff : far, status: "LIVE", minute: 10,
        home_team: `Decoy ${letters(i)}`, away_team: `Other ${letters(i)}`, home_score: 0, away_score: 0,
      });
    }
    for (let i = 0; i < 18; i += 2) {
      fixtures.push({
        id: `real${i}`, league_id: "fra_ligue_1", kickoff_utc: kickoff, status: "LIVE", minute: 30,
        home_team: words[i], away_team: words[i + 1], home_score: 1, away_score: 0,
      });
    }
    const f = (async () => Response.json({ success: true, data: fixtures })) as unknown as Fetch;
    const inRange = 250 + 9;
    const poolNames = 18 * 2 + 5 * 3; // nom + nom court des 18 clubs, nom + court + sigle des 5 clubs de seedTeams
    normalizeStats.calls = 0;
    expect(await syncLive(env, now, f)).toEqual({ called: true, updated: 9 });
    expect(normalizeStats.calls).toBeLessThanOrEqual(2 * inRange + poolNames);
    for (const id of ids) expect(await matchRow(id)).toMatchObject({ status: "LIVE", live_minute: "30", home_score: 1, away_score: 0 });
  });

  it("20 matchs modifiés + 10 non trouvés : nombre de requêtes D1 borné", async () => {
    const now = new Date();
    const kickoff = minus(now, 63);
    const s = await createSession(admin, 1, 10, "Autre");
    const alice = await addMember(admin, s.id, "0611111111", "alice");
    const bob = await addMember(admin, s.id, "0622222222", "bob");
    const words = ["Alpha", "Bravo", "Charlie", "Delta", "Echo", "Foxtrot", "Golf", "Hotel", "India", "Juliett", "Kilo"];
    await env.DB.batch(words.map((w, i) => env.DB.prepare("INSERT INTO teams (id, name, short_name) VALUES (?, ?, ?)").bind(200 + i, `${w} FC`, w)));
    const fixtures: Fixture[] = [];
    const found: number[] = [];
    let n = 0;
    for (let h = 0; h < 6; h++) {
      for (let a = 6; a < 11; a++) {
        const id = await seed(season, 200 + h, 200 + a, kickoff);
        if (n++ >= 20) continue; // 10 matchs sans fixture
        found.push(id);
        await pred(alice.id, id, 1, 0);
        await pred(bob.id, id, 2, 2);
        fixtures.push({
          id: `real${id}`, league_id: "fra_ligue_1", kickoff_utc: kickoff, status: "LIVE", minute: 30,
          home_team: words[h], away_team: words[a], home_score: 1, away_score: 0,
        });
      }
    }
    const f = (async () => Response.json({ success: true, data: fixtures })) as unknown as Fetch;
    const { db, calls } = countingDb(env.DB);
    expect(await syncLive({ ...env, DB: db }, now, f)).toEqual({ called: true, updated: 20 });
    expect(calls.n).toBeLessThanOrEqual(15);
    for (const id of found) expect((await pointsOf(id)).map((p) => p.exact_ok)).toEqual([1, 0]);
    expect((await logs()).filter((l) => l.job === "live" && l.ok === 0 && l.detail?.startsWith("match non trouvé"))).toHaveLength(10);
  });

  it("erreur HTTP ou réseau → journalisée, pas d'exception", async () => {
    const now = new Date();
    const kickoff = minus(now, 63);
    const id = await seed(season, PSG, OM, kickoff);
    expect(await syncLive(env, now, fakeFetch({ status: 429 }))).toEqual({ called: true, updated: 0 });
    const failing = (async () => { throw new Error("boom réseau"); }) as Fetch;
    expect(await syncLive(env, now, failing)).toEqual({ called: true, updated: 0 });
    expect((await matchRow(id))!.status).toBe("SCHEDULED");
    const errs = (await logs()).filter((l) => l.job === "live" && l.ok === 0);
    expect(errs).toHaveLength(2);
    expect(errs[0].detail).toContain("429");
    expect(errs[1].detail).toContain("boom réseau");
  });
});

describe("admin : correspondance des clubs", () => {
  let admin: string;

  beforeEach(async () => {
    await resetDb();
    admin = await createAdmin();
    await seedTeams();
  });

  it("GET /admin/teams/mapping → clubs et noms non rattachés", async () => {
    await env.DB.prepare("UPDATE teams SET sportapi_name = 'Paris Saint Germain', odds_name = 'Paris Saint Germain' WHERE id = 524").run();
    await env.DB.prepare(
      `INSERT INTO sync_log (job, started_at, ok, detail) VALUES
         ('live', '2026-11-22T20:00:00Z', 0, 'match non trouvé: A - B'),
         ('live', '2026-11-22T20:05:00Z', 0, 'match non trouvé: A - B'),
         ('odds', '2026-11-22T20:06:00Z', 0, 'club inconnu: Foo'),
         ('live', '2026-11-22T20:07:00Z', 0, 'HTTP 429'),
         ('live', '2026-11-22T20:08:00Z', 1, NULL)`,
    ).run();
    const r = await send("GET", "/admin/teams/mapping", undefined, admin);
    expect(r.status).toBe(200);
    const body = await json(r);
    expect(body.teams).toHaveLength(5);
    expect(body.teams.find((t: { id: number }) => t.id === 524)).toMatchObject({
      id: 524, name: "Paris Saint-Germain FC", sportapiName: "Paris Saint Germain", oddsName: "Paris Saint Germain",
    });
    expect(body.teams.find((t: { id: number }) => t.id === 516)).toMatchObject({ id: 516, name: "Olympique de Marseille", displayName: null, sportapiName: null, oddsName: null });
    expect([...body.unmatched].sort()).toEqual(["club inconnu: Foo", "match non trouvé: A - B"]);
  });

  it("mapping : un échec répété (60 lignes) ne masque pas un autre nom non rattaché", async () => {
    await env.DB.prepare("INSERT INTO sync_log (job, started_at, ok, detail) VALUES ('live', '2026-11-22T19:00:00Z', 0, 'match non trouvé: C - D')").run();
    const stmt = env.DB.prepare("INSERT INTO sync_log (job, started_at, ok, detail) VALUES ('live', '2026-11-22T20:00:00Z', 0, 'match non trouvé: A - B')");
    await env.DB.batch(Array.from({ length: 60 }, () => stmt));
    const body = await json(await send("GET", "/admin/teams/mapping", undefined, admin));
    expect(body.unmatched).toEqual(["match non trouvé: A - B", "match non trouvé: C - D"]);
  });

  it("PATCH /admin/teams/:id → noms corrigés (vide → null), 404 si inconnu", async () => {
    const r = await send("PATCH", "/admin/teams/524", { sportapi_name: "  PSG  ", odds_name: "Paris SG" }, admin);
    expect(r.status).toBe(200);
    expect(await json(r)).toMatchObject({ id: 524, name: "Paris Saint-Germain FC", sportapiName: "PSG", oddsName: "Paris SG" });
    const r2 = await send("PATCH", "/admin/teams/524", { sportapi_name: "" }, admin);
    expect(await json(r2)).toMatchObject({ id: 524, name: "Paris Saint-Germain FC", sportapiName: null, oddsName: "Paris SG" });
    expect((await send("PATCH", "/admin/teams/1", { sportapi_name: "x" }, admin)).status).toBe(404);
    expect((await send("PATCH", "/admin/teams/524", { sportapi_name: 12 }, admin)).status).toBe(400);
  });

  it("PATCH display_name : nom d'affichage prioritaire sur le nom court, vide → retour au nom court", async () => {
    const r = await send("PATCH", "/admin/teams/524", { display_name: "  Paris  " }, admin);
    expect(r.status).toBe(200);
    expect(await json(r)).toMatchObject({ id: 524, displayName: "Paris" });
    const team = await json(await send("GET", "/teams/524", undefined, admin));
    expect(team.team.shortName).toBe("Paris");
    await send("PATCH", "/admin/teams/524", { display_name: "" }, admin);
    const row = await env.DB.prepare("SELECT display_name, short_name FROM teams WHERE id = 524").first<{ display_name: string | null; short_name: string | null }>();
    expect(row!.display_name).toBeNull();
    expect((await json(await send("GET", "/teams/524", undefined, admin))).team.shortName).toBe(row!.short_name);
    expect((await send("PATCH", "/admin/teams/524", { display_name: "x".repeat(31) }, admin)).status).toBe(400);
    expect((await send("PATCH", "/admin/teams/524", { display_name: 3 }, admin)).status).toBe(400);
  });

  it("DELETE /admin/teams/unmatched efface seulement les alertes de correspondance", async () => {
    await env.DB.prepare(
      `INSERT INTO sync_log (job, started_at, ok, detail) VALUES
         ('live', 't1', 0, 'match non trouvé: A - B'),
         ('odds', 't2', 0, 'club inconnu: Foo'),
         ('live', 't3', 0, 'HTTP 429'),
         ('odds', 't4', 1, NULL)`,
    ).run();
    const r = await send("DELETE", "/admin/teams/unmatched", undefined, admin);
    expect(await json(r)).toEqual({ deleted: 2 });
    expect((await json(await send("GET", "/admin/teams/mapping", undefined, admin))).unmatched).toEqual([]);
    const left = await env.DB.prepare("SELECT COUNT(*) AS n FROM sync_log").first<{ n: number }>();
    expect(left!.n).toBe(2);
  });

  it("réservé aux admins", async () => {
    expect((await send("DELETE", "/admin/teams/unmatched", undefined)).status).toBe(401);
    expect((await send("GET", "/admin/teams/mapping", undefined)).status).toBe(401);
  });
});
