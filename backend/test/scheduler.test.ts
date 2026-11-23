import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import type { Fetch } from "../src/sync/footballData";
import { runCron } from "../src/sync/scheduler";
import { resetDb } from "./game";
import { nowPlus, seedMatch } from "./helpers";

function fakeFetch() {
  const calls: URL[] = [];
  const f = (async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push(new URL(new Request(input, init).url));
    return new Response("{}", { status: 500, statusText: "boom" });
  }) as Fetch;
  return Object.assign(f, { calls });
}

let inv = 0;
async function insertSession(code: string, season: number, start = 1, end = 2, closed = false) {
  await env.DB.prepare("INSERT OR IGNORE INTO competitions (code, season, name) VALUES (?, ?, ?)").bind(code, season, code).run();
  const r = await env.DB.prepare(
    `INSERT INTO sessions (name, competition_code, season, start_matchday, end_matchday, stake, x2_per_player, invite_code, created_at, closed_at)
     VALUES ('S', ?, ?, ?, ?, 'x', 3, ?, ?, ?)`,
  )
    .bind(code, season, start, end, `inv${++inv}`, nowPlus(-1000), closed ? nowPlus(-10) : null)
    .run();
  return r.meta.last_row_id as number;
}
const logs = async () =>
  (await env.DB.prepare("SELECT job, ok, detail FROM sync_log ORDER BY id").all<{ job: string; ok: number; detail: string | null }>()).results;
const codesOf = (f: { calls: URL[] }) => new Set(f.calls.map((u) => u.pathname.split("/")[3]));

const MONDAY = new Date("2026-11-23T04:00:00Z");
const SUNDAY = new Date("2026-11-22T04:00:00Z");

describe("tâches planifiées", () => {
  beforeEach(resetDb);

  it("*/5 sans match en fenêtre n'appelle pas fetch", async () => {
    const f = fakeFetch();
    await runCron("*/5 * * * *", env, new Date(), f);
    expect(f.calls).toHaveLength(0);
  });

  it("cron inconnu : sync_log.ok = 0", async () => {
    await runCron("1 2 3 4 5", env, new Date(), fakeFetch());
    expect(await logs()).toEqual([{ job: "cron", ok: 0, detail: "cron inconnu: 1 2 3 4 5" }]);
  });

  it("0 4 : une seule compétition par exécution, en rotation", async () => {
    await insertSession("FL1", 2026);
    await insertSession("PL", 2026);
    const f = fakeFetch();
    await runCron("0 4 * * *", env, MONDAY, f);
    expect(codesOf(f)).toEqual(new Set(["FL1"]));
    const m = f.calls.find((u) => u.pathname.endsWith("/matches"))!;
    expect(m.searchParams.get("dateFrom")).toBe("2026-11-20");
    expect(m.searchParams.get("dateTo")).toBe("2026-12-07");
    const f2 = fakeFetch();
    await runCron("0 4 * * *", env, MONDAY, f2);
    expect(codesOf(f2)).toEqual(new Set(["PL"]));
    const f3 = fakeFetch();
    await runCron("0 4 * * *", env, MONDAY, f3);
    expect(codesOf(f3)).toEqual(new Set(["FL1"]));
  });

  it("0 4 : une compétition en échec n'est pas reprise deux nuits de suite, clôture auto maintenue", async () => {
    await insertSession("FL1", 2026);
    await insertSession("PL", 2026);
    const done = await insertSession("BL1", 2026, 1, 1, true);
    await env.DB.prepare("UPDATE sessions SET closed_at = NULL WHERE id = ?").bind(done).run();
    await seedMatch({ competition: "BL1", season: 2026, matchday: 1, kickoffUtc: nowPlus(-5000), home: 1, away: 2, status: "FINISHED" });
    const f1 = fakeFetch();
    await runCron("0 4 * * *", env, MONDAY, f1);
    const f2 = fakeFetch();
    await runCron("0 4 * * *", env, MONDAY, f2);
    expect(codesOf(f1)).toEqual(new Set(["BL1"]));
    expect(codesOf(f2)).toEqual(new Set(["FL1"]));
    const row = await env.DB.prepare("SELECT closed_at FROM sessions WHERE id = ?").bind(done).first<{ closed_at: string | null }>();
    expect(row!.closed_at).not.toBeNull();
    expect((await logs()).some((l) => l.job === "referentiel:BL1")).toBe(true);
  });

  it("0 4 : une vraie exception du sync est journalisée ok=0, la rotation avance, la clôture auto a lieu", async () => {
    await insertSession("FL1", 2026);
    const done = await insertSession("BL1", 2026, 1, 1);
    await insertSession("BL1", 2026, 30, 31); // reste ouverte : BL1 demeure active après la clôture de `done`
    await seedMatch({ competition: "BL1", season: 2026, matchday: 1, kickoffUtc: nowPlus(-5000), home: 1, away: 2, status: "FINISHED" });
    // le journal de la synchro football-data de BL1 lève : l'erreur s'échappe de syncMatches (guarded ne peut plus journaliser)
    const db = env.DB;
    const failingDb = new Proxy(db, {
      get(target, prop) {
        if (prop === "prepare") {
          return (sql: string) => {
            const stmt = target.prepare(sql);
            return new Proxy(stmt, {
              get(s, p) {
                if (p === "bind") {
                  return (...args: unknown[]) => {
                    if (typeof args[0] === "string" && args[0] === "football-data:matches:BL1") throw new Error("D1 indisponible");
                    return s.bind(...args);
                  };
                }
                const v = Reflect.get(s, p) as unknown;
                return typeof v === "function" ? v.bind(s) : v;
              },
            });
          };
        }
        const v = Reflect.get(target, prop) as unknown;
        return typeof v === "function" ? v.bind(target) : v;
      },
    });
    const f1 = fakeFetch();
    await runCron("0 4 * * *", { ...env, DB: failingDb }, MONDAY, f1);
    expect(codesOf(f1)).toEqual(new Set(["BL1"]));
    const row = (await env.DB.prepare("SELECT ok, detail FROM sync_log WHERE job = 'referentiel:BL1'").first<{ ok: number; detail: string | null }>())!;
    expect(row.ok).toBe(0);
    expect(row.detail).toContain("D1 indisponible");
    const closed = await env.DB.prepare("SELECT closed_at FROM sessions WHERE id = ?").bind(done).first<{ closed_at: string | null }>();
    expect(closed!.closed_at).not.toBeNull();
    const f2 = fakeFetch();
    await runCron("0 4 * * *", env, MONDAY, f2);
    expect(codesOf(f2)).toEqual(new Set(["FL1"]));
  });

  it("0 4 le dimanche : synchro complète sans dates", async () => {
    await insertSession("FL1", 2026);
    const f = fakeFetch();
    await runCron("0 4 * * *", env, SUNDAY, f);
    const m = f.calls.find((u) => u.pathname.endsWith("/matches"))!;
    expect(m.searchParams.has("dateFrom")).toBe(false);
    expect(m.searchParams.has("dateTo")).toBe(false);
  });

  it("0 4 : clôture automatique quand tous les matchs sont terminés", async () => {
    const done = await insertSession("FL1", 2026, 1, 2);
    const open = await insertSession("FL1", 2026, 3, 3);
    const empty = await insertSession("FL1", 2026, 20, 21);
    const partial = await insertSession("PL", 2026, 1, 3); // journées 1-2 terminées, journée 3 pas encore importée
    await seedMatch({ competition: "PL", season: 2026, matchday: 1, kickoffUtc: nowPlus(-5000), home: 5, away: 6, status: "FINISHED" });
    await seedMatch({ competition: "PL", season: 2026, matchday: 2, kickoffUtc: nowPlus(-4000), home: 5, away: 6, status: "FINISHED" });
    await seedMatch({ competition: "FL1", season: 2026, matchday: 1, kickoffUtc: nowPlus(-5000), home: 1, away: 2, status: "FINISHED" });
    await seedMatch({ competition: "FL1", season: 2026, matchday: 2, kickoffUtc: nowPlus(-4000), home: 3, away: 4, status: "CANCELLED" });
    await seedMatch({ competition: "FL1", season: 2026, matchday: 3, kickoffUtc: nowPlus(5000), home: 1, away: 2 });
    await runCron("0 4 * * *", env, MONDAY, fakeFetch());
    const closed = async (id: number) =>
      (await env.DB.prepare("SELECT closed_at FROM sessions WHERE id = ?").bind(id).first<{ closed_at: string | null }>())!.closed_at;
    expect(await closed(done)).not.toBeNull();
    expect(await closed(open)).toBeNull();
    expect(await closed(empty)).toBeNull();
    expect(await closed(partial)).toBeNull();
  });

  it("30 4 : cotes pour les compétitions actives seulement", async () => {
    await insertSession("FL1", 2026);
    await insertSession("PL", 2026, 1, 2, true);
    const f = fakeFetch();
    await runCron("30 4 * * *", env, MONDAY, f);
    expect(f.calls.length).toBeGreaterThan(0);
    expect(f.calls.every((u) => u.hostname === "api.the-odds-api.com")).toBe(true);
    expect(new Set(f.calls.map((u) => u.pathname)).size).toBe(1);
  });

  it("0 * : cotes si un match commence dans l'heure sans cotes récentes", async () => {
    await insertSession("FL1", 2026);
    const f0 = fakeFetch();
    await runCron("0 * * * *", env, new Date(), f0);
    expect(f0.calls).toHaveLength(0);
    await seedMatch({ competition: "FL1", season: 2026, matchday: 1, kickoffUtc: nowPlus(30), home: 1, away: 2 });
    const f = fakeFetch();
    await runCron("0 * * * *", env, new Date(), f);
    expect(f.calls.some((u) => u.hostname === "api.the-odds-api.com")).toBe(true);
  });

  it("0 * : classement si un match est passé à FINISHED dans l'heure", async () => {
    await insertSession("FL1", 2026);
    const id = await seedMatch({ competition: "FL1", season: 2026, matchday: 1, kickoffUtc: nowPlus(-120), home: 1, away: 2, status: "FINISHED" });
    await env.DB.prepare("UPDATE matches SET updated_at = ? WHERE id = ?").bind(nowPlus(-10), id).run();
    const f = fakeFetch();
    await runCron("0 * * * *", env, new Date(), f);
    expect(f.calls.some((u) => u.pathname.endsWith("/standings"))).toBe(true);
  });
});
