import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { homeOdds } from "../src/domain/homeOdds";
import type { Fetch } from "../src/sync/footballData";
import { syncOdds } from "../src/sync/odds";
import oddsFixture from "./fixtures/odds-ligue1.json";
import { countingDb, createAdmin } from "./helpers";
import { createSession, resetDb } from "./game";

type Event = (typeof oddsFixture)[number];
type FakeOptions = { status?: number; commence?: string; mutate?: (events: Event[]) => void };

function fakeFetch(opts: FakeOptions = {}) {
  const calls: URL[] = [];
  const f = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(new Request(input, init).url);
    calls.push(url);
    if (opts.status) return new Response("{}", { status: opts.status, statusText: "Unauthorized" });
    const data = structuredClone(oddsFixture) as Event[];
    if (opts.commence) for (const e of data) e.commence_time = opts.commence;
    opts.mutate?.(data);
    return Response.json(data);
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

let nextId = 9000;
async function seed(season: number, home: number, away: number, kickoff: string, extra: { status?: string; adminOdds?: boolean; adminScore?: boolean; hs?: number; as?: number } = {}) {
  const id = ++nextId;
  await env.DB.prepare(
    `INSERT INTO matches (id, competition_code, season, matchday, kickoff_utc, home_team_id, away_team_id, status, home_score, away_score,
                          score_source, odds_home, odds_draw, odds_away, odds_source, updated_at)
     VALUES (?, 'FL1', ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(id, season, kickoff, home, away, extra.status ?? "SCHEDULED", extra.hs ?? null, extra.as ?? null,
      extra.adminScore ? "admin" : null,
      extra.adminOdds ? 1.9 : null, extra.adminOdds ? 3.1 : null, extra.adminOdds ? 4 : null, extra.adminOdds ? "admin" : null, kickoff)
    .run();
  return id;
}

const oddsOf = (id: number) =>
  env.DB.prepare("SELECT odds_home, odds_draw, odds_away, odds_source, odds_updated_at FROM matches WHERE id = ?").bind(id).first<Record<string, unknown>>();
const logs = async () =>
  (await env.DB.prepare("SELECT job, ok, detail FROM sync_log ORDER BY id").all<{ job: string; ok: number; detail: string | null }>()).results;
const plus = (d: Date, hours: number) => new Date(d.getTime() + hours * 3600000).toISOString();

describe("cotes", () => {
  let season: number;
  beforeEach(async () => {
    await resetDb();
    season = (await createSession(await createAdmin())).season;
    await seedTeams();
  });

  it("moyenne de deux bookmakers, arrondie, nom mémorisé, bon appel", async () => {
    const now = new Date();
    const ko = plus(now, 100);
    const id = await seed(season, PSG, OM, ko);
    const fake = fakeFetch({ commence: ko });
    expect(await syncOdds(env, "FL1", now, fake)).toEqual({ updated: 1, fallback: 0 });
    expect(await oddsOf(id)).toMatchObject({ odds_home: 2.1, odds_draw: 3.15, odds_away: 3.6, odds_source: "api" });
    const u = fake.calls[0];
    expect(u.origin + u.pathname).toBe("https://api.the-odds-api.com/v4/sports/soccer_france_ligue_one/odds");
    expect(u.searchParams.get("apiKey")).toBe("test-odds");
    expect(u.searchParams.get("regions")).toBe("eu");
    expect(u.searchParams.get("markets")).toBe("h2h");
    expect(u.searchParams.get("oddsFormat")).toBe("decimal");
    const names = await env.DB.prepare("SELECT id, odds_name FROM teams WHERE id IN (524, 516) ORDER BY id").all();
    expect(names.results).toEqual([{ id: OM, odds_name: "Marseille" }, { id: PSG, odds_name: "Paris Saint Germain" }]);
  });

  it("bookmaker incomplet ignoré ; aucun complet → pas de mise à jour", async () => {
    const now = new Date();
    const ko = plus(now, 100);
    const id = await seed(season, PSG, OM, ko);
    const f1 = fakeFetch({ commence: ko, mutate: (e) => { e[0].bookmakers[1].markets[0].outcomes.pop(); } });
    expect((await syncOdds(env, "FL1", now, f1)).updated).toBe(1);
    expect(await oddsOf(id)).toMatchObject({ odds_home: 2.0, odds_draw: 3.0, odds_away: 3.5 });
    const f2 = fakeFetch({ commence: ko, mutate: (e) => { e[0].bookmakers.forEach((b) => b.markets[0].outcomes.pop()); } });
    await env.DB.prepare("UPDATE matches SET odds_home = NULL, odds_draw = NULL, odds_away = NULL, odds_source = NULL WHERE id = ?").bind(id).run();
    expect((await syncOdds(env, "FL1", now, f2)).updated).toBe(0);
    expect((await oddsOf(id))!.odds_home).toBeNull();
  });

  it("match déjà commencé ou cotes corrigées par l'admin : cote inchangée", async () => {
    const now = new Date();
    const past = plus(now, -1);
    const started = await seed(season, PSG, OM, past);
    await env.DB.prepare("UPDATE matches SET odds_home = 1.5, odds_draw = 4, odds_away = 6, odds_source = 'api' WHERE id = ?").bind(started).run();
    const ko = plus(now, 100);
    const locked = await seed(season, OL, ASM, ko, { adminOdds: true });
    const fake = fakeFetch({
      mutate: (e) => {
        e[0].commence_time = past;
        e.push({ ...structuredClone(e[0]), id: "evt2", commence_time: ko, home_team: "Lyon", away_team: "Monaco" });
      },
    });
    expect(await syncOdds(env, "FL1", now, fake)).toEqual({ updated: 0, fallback: 0 });
    expect(await oddsOf(started)).toMatchObject({ odds_home: 1.5, odds_draw: 4, odds_away: 6 });
    expect(await oddsOf(locked)).toMatchObject({ odds_home: 1.9, odds_draw: 3.1, odds_away: 4, odds_source: "admin" });
  });

  it("score corrigé par l'admin : les cotes API sont toujours importées", async () => {
    const now = new Date();
    const ko = plus(now, 100);
    const id = await seed(season, PSG, OM, ko, { adminScore: true });
    expect(await syncOdds(env, "FL1", now, fakeFetch({ commence: ko }))).toEqual({ updated: 1, fallback: 0 });
    expect(await oddsOf(id)).toMatchObject({ odds_home: 2.1, odds_source: "api" });
  });

  it("match à 30 h sans cote API → cote maison ; à 72 h → rien", async () => {
    const now = new Date();
    const near = await seed(season, OL, ASM, plus(now, 30));
    const far = await seed(season, OM, OL, plus(now, 72));
    expect(await syncOdds(env, "FL1", now, fakeFetch({ mutate: (e) => { e.length = 0; } }))).toEqual({ updated: 0, fallback: 1 });
    expect(await oddsOf(near)).toMatchObject({ odds_home: 2.4, odds_draw: 3.2, odds_away: 2.9, odds_source: "maison" });
    expect((await oddsOf(far))!.odds_home).toBeNull();
  });

  it("cote maison calculée depuis le classement et les 5 derniers matchs", async () => {
    const now = new Date();
    const standings = [
      { position: 1, teamId: PSG, playedGames: 10, won: 8, draw: 1, lost: 1, points: 25, goalsFor: 20, goalsAgainst: 5, goalDifference: 15 },
      { position: 2, teamId: OM, playedGames: 10, won: 2, draw: 2, lost: 6, points: 8, goalsFor: 8, goalsAgainst: 18, goalDifference: -10 },
    ];
    await env.DB.prepare("UPDATE competitions SET standings_json = ? WHERE code = 'FL1' AND season = ?").bind(JSON.stringify(standings), season).run();
    for (let i = 1; i <= 6; i++) await seed(season, PSG, OL, plus(now, -24 * i), { status: "FINISHED", hs: 2, as: 0 }); // 6 victoires : 5 comptées
    for (let i = 1; i <= 5; i++) await seed(season, OM, OL, plus(now, -24 * i), { status: "FINISHED", hs: 0, as: 1 }); // 5 défaites
    const id = await seed(season, PSG, OM, plus(now, 10));
    expect((await syncOdds(env, "FL1", now, fakeFetch({ mutate: (e) => { e.length = 0; } }))).fallback).toBe(1);
    const exp = homeOdds({ playedGames: 10, points: 25, last5Points: 15, last5Games: 5 }, { playedGames: 10, points: 8, last5Points: 0, last5Games: 5 });
    expect(exp).not.toEqual({ home: 2.4, draw: 3.2, away: 2.9 });
    expect(await oddsOf(id)).toMatchObject({ odds_home: exp.home, odds_draw: exp.draw, odds_away: exp.away, odds_source: "maison" });
  });

  it("l'API écrase une cote maison avant le coup d'envoi", async () => {
    const now = new Date();
    const ko = plus(now, 30);
    const id = await seed(season, PSG, OM, ko);
    await syncOdds(env, "FL1", now, fakeFetch({ mutate: (e) => { e.length = 0; } }));
    expect((await oddsOf(id))!.odds_source).toBe("maison");
    expect((await syncOdds(env, "FL1", now, fakeFetch({ commence: ko }))).updated).toBe(1);
    expect(await oddsOf(id)).toMatchObject({ odds_home: 2.1, odds_source: "api" });
  });

  it("club inconnu ou ambigu → sync_log.ok = 0, pas d'exception", async () => {
    const now = new Date();
    const ko = plus(now, 100);
    const id = await seed(season, OTHER, OM, ko);
    expect(await syncOdds(env, "FL1", now, fakeFetch({ commence: ko }))).toEqual({ updated: 0, fallback: 0 });
    expect((await oddsOf(id))!.odds_home).toBeNull();
    const errs = (await logs()).filter((l) => l.job === "odds:FL1" && l.ok === 0);
    expect(errs).toHaveLength(1);
    expect(errs[0].detail).toBe("club inconnu: Paris Saint Germain - Marseille");

    const id2 = await seed(season, PSG, OM, ko);
    const id3 = await seed(season, PSG, OM, plus(new Date(ko), 5)); // deux matchs candidats à ±12 h
    expect((await syncOdds(env, "FL1", now, fakeFetch({ commence: ko }))).updated).toBe(0);
    expect((await oddsOf(id2))!.odds_home).toBeNull();
    expect((await oddsOf(id3))!.odds_home).toBeNull();
    expect((await logs()).some((l) => l.ok === 0 && l.detail?.startsWith("ambigu"))).toBe(true);
  });

  it("erreur HTTP ou réseau → journalisée, fallback tout de même, pas d'exception", async () => {
    const now = new Date();
    const id = await seed(season, OL, ASM, plus(now, 10));
    expect(await syncOdds(env, "FL1", now, fakeFetch({ status: 401 }))).toEqual({ updated: 0, fallback: 1 });
    const failing = (async () => { throw new Error("boom réseau"); }) as Fetch;
    await env.DB.prepare("UPDATE matches SET odds_home = NULL WHERE id = ?").bind(id).run();
    expect(await syncOdds(env, "FL1", now, failing)).toEqual({ updated: 0, fallback: 1 });
    const errs = (await logs()).filter((l) => l.job === "odds:FL1" && l.ok === 0);
    expect(errs).toHaveLength(2);
    expect(errs[0].detail).toContain("401");
    expect(errs[1].detail).toContain("boom réseau");
  });

  /** env dont DB.batch exécute d'abord `before` (simule une écriture concurrente entre lecture et écriture). */
  const racing = (before: () => Promise<unknown>) =>
    ({
      ...env,
      DB: new Proxy(env.DB, {
        get(t, p) {
          if (p === "batch") return async (s: D1PreparedStatement[]) => (await before(), t.batch(s));
          const v = (t as any)[p];
          return typeof v === "function" ? v.bind(t) : v;
        },
      }),
    }) as typeof env;

  it("match qui commence entre la lecture et l'écriture : API et maison n'écrasent pas", async () => {
    const now = new Date();
    const ko = plus(now, 30);
    const a = await seed(season, PSG, OM, ko);
    const b = await seed(season, OL, ASM, plus(now, 20));
    const start = () => env.DB.prepare("UPDATE matches SET kickoff_utc = ? WHERE id IN (?, ?)").bind(plus(now, -1), a, b).run();
    const r = await syncOdds(racing(start), "FL1", now, fakeFetch({ commence: ko }));
    expect(r).toEqual({ updated: 0, fallback: 0 });
    expect((await oddsOf(a))!.odds_home).toBeNull();
    expect((await oddsOf(b))!.odds_home).toBeNull();
  });

  it("coup d'envoi exactement égal à maintenant : cote non écrite ; format avec millisecondes géré", async () => {
    const now = new Date("2026-12-01T12:00:00.000Z");
    const a = await seed(season, PSG, OM, "2026-12-01T12:00:00Z");
    const b = await seed(season, OL, ASM, "2026-12-01T12:00:00.000Z");
    const fake = fakeFetch({ mutate: (e) => { e[0].commence_time = "2026-12-01T12:00:00Z"; } });
    expect(await syncOdds(env, "FL1", now, fake)).toEqual({ updated: 0, fallback: 0 });
    expect((await oddsOf(a))!.odds_home).toBeNull();
    expect((await oddsOf(b))!.odds_home).toBeNull();
  });

  it("10 événements inconnus + 20 cotes maison : nombre de requêtes D1 borné", async () => {
    const now = new Date();
    const teams = [PSG, OM, OL, ASM, OTHER];
    let h = 1;
    for (const a of teams) for (const b of teams) if (a !== b) await seed(season, a, b, plus(now, h++));
    for (let i = 1; i <= 6; i++) await seed(season, PSG, OL, plus(now, -24 * i), { status: "FINISHED", hs: 2, as: 0 });
    const fake = fakeFetch({
      mutate: (e) => {
        const model = e[0];
        e.length = 0;
        for (let i = 0; i < 10; i++) e.push({ ...structuredClone(model), id: `x${i}`, home_team: `Inconnu ${String.fromCharCode(97 + i)}`, away_team: "Nulle Part" });
      },
    });
    const { db, calls } = countingDb(env.DB);
    expect(await syncOdds({ ...env, DB: db }, "FL1", now, fake)).toEqual({ updated: 0, fallback: 20 });
    expect(calls.n).toBeLessThanOrEqual(15);
    expect((await logs()).filter((l) => l.job === "odds:FL1" && l.detail?.startsWith("club inconnu"))).toHaveLength(10);
  });

  it("ODDS_API_KEY absente : aucun appel, journalisé, fallback exécuté", async () => {
    const now = new Date();
    const id = await seed(season, OL, ASM, plus(now, 10));
    const fake = fakeFetch();
    expect(await syncOdds({ ...env, ODDS_API_KEY: "" } as typeof env, "FL1", now, fake)).toEqual({ updated: 0, fallback: 1 });
    expect(fake.calls).toHaveLength(0);
    expect((await logs()).some((l) => l.ok === 0 && l.detail?.includes("clé absente"))).toBe(true);
    expect((await oddsOf(id))!.odds_source).toBe("maison");
  });
});
