import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { createAdmin, nowPlus, seedMatch } from "./helpers";
import { json, resetDb, send } from "./game";

async function setScore(id: number, h: number, a: number, status = "FINISHED") {
  await env.DB.prepare("UPDATE matches SET home_score = ?, away_score = ?, status = ? WHERE id = ?").bind(h, a, status, id).run();
}

let token: string;
beforeEach(async () => {
  await resetDb();
  token = await createAdmin();
});

const get = (path: string) => send("GET", path, undefined, token);

describe("GET /competitions/:code/matches", () => {
  it("renvoie la journée en cours par défaut (plus petite journée non terminée)", async () => {
    const a = await seedMatch({ competition: "FL1", season: 2026, matchday: 1, kickoffUtc: nowPlus(-5000), home: 1, away: 2, status: "FINISHED" });
    await seedMatch({ competition: "FL1", season: 2026, matchday: 2, kickoffUtc: nowPlus(1000), home: 1, away: 3 });
    await seedMatch({ competition: "FL1", season: 2026, matchday: 3, kickoffUtc: nowPlus(5000), home: 2, away: 3 });
    await setScore(a, 2, 1);
    const r = await get("/competitions/FL1/matches");
    expect(r.status).toBe(200);
    const body = await json(r);
    expect(body.matchday).toBe(2);
    expect(body.matches).toHaveLength(1);
    expect(body.matches[0]).toMatchObject({ matchday: 2, status: "SCHEDULED", liveMinute: null, homeScore: null, awayScore: null });
    expect(body.matches[0].home).toEqual({ id: 1, name: "Equipe 1", shortName: "E1", crest: null });
    expect(body.matches[0].away.id).toBe(3);
    const r3 = await json(await get("/competitions/FL1/matches?matchday=1"));
    expect(r3.matchday).toBe(1);
    expect(r3.matches[0].homeScore).toBe(2);
  });

  it("prend la dernière journée si tout est terminé, et utilise la saison courante", async () => {
    const a = await seedMatch({ competition: "FL1", season: 2026, matchday: 1, kickoffUtc: nowPlus(-5000), home: 1, away: 2 });
    const b = await seedMatch({ competition: "FL1", season: 2026, matchday: 2, kickoffUtc: nowPlus(-4000), home: 1, away: 3 });
    await seedMatch({ competition: "FL1", season: 2025, matchday: 1, kickoffUtc: nowPlus(-90000), home: 1, away: 2 });
    await setScore(a, 1, 0);
    await setScore(b, 1, 0, "AWARDED");
    expect((await json(await get("/competitions/FL1/matches"))).matchday).toBe(2);
  });

  it("un match reporté d'une ancienne journée ne bloque pas la journée par défaut", async () => {
    await seedMatch({ competition: "FL1", season: 2026, matchday: 1, kickoffUtc: nowPlus(-9000), home: 1, away: 2, status: "POSTPONED" });
    const b = await seedMatch({ competition: "FL1", season: 2026, matchday: 2, kickoffUtc: nowPlus(-5000), home: 1, away: 3 });
    await setScore(b, 1, 0);
    await seedMatch({ competition: "FL1", season: 2026, matchday: 4, kickoffUtc: nowPlus(3000), home: 2, away: 3 });
    // journée 3 : premier coup d'envoi (kickoff_utc, id) parmi les SCHEDULED / LIVE, même si sa journée est plus grande
    await seedMatch({ competition: "FL1", season: 2026, matchday: 3, kickoffUtc: nowPlus(1000), home: 1, away: 2 });
    expect((await json(await get("/competitions/FL1/matches"))).matchday).toBe(3);
    // plus aucun SCHEDULED / LIVE : dernière journée
    await env.DB.prepare("UPDATE matches SET status = 'FINISHED' WHERE status = 'SCHEDULED'").run();
    expect((await json(await get("/competitions/FL1/matches"))).matchday).toBe(4);
  });

  it("aucun match -> matchday null; code inconnu -> 404; matchday invalide -> 400", async () => {
    await env.DB.prepare("INSERT INTO competitions (code, season, name) VALUES ('PL', 2026, 'PL')").run();
    expect(await json(await get("/competitions/PL/matches"))).toEqual({ matchday: null, matches: [] });
    const r = await get("/competitions/XXX/matches");
    expect(r.status).toBe(404);
    expect((await json(r)).error.code).toBe("not_found");
    for (const bad of ["0", "abc", "1.5", "-2"]) expect((await get(`/competitions/PL/matches?matchday=${bad}`)).status).toBe(400);
  });

  it("exige une connexion", async () => {
    expect((await send("GET", "/competitions/FL1/matches", undefined)).status).toBe(401);
  });
});

describe("GET /competitions/:code/standings", () => {
  it("joint les clubs et calcule la forme (5 derniers FINISHED, le plus récent en dernier)", async () => {
    // équipe 1 : V V N D V (+ un 6e plus ancien perdu, + un match programmé)
    const results: [number, number, number, number][] = [
      // [home, away, hs, as] du point de vue de l'équipe 1 ; ordre chronologique
      [1, 9, 0, 3], // D ancien (hors des 5 derniers)
      [1, 2, 2, 0], // V
      [3, 1, 0, 1], // V (extérieur)
      [1, 4, 1, 1], // N
      [5, 1, 2, 0], // D (extérieur)
      [1, 6, 3, 2], // V
    ];
    let i = 0;
    for (const [h, a, hs, as] of results) {
      const id = await seedMatch({ competition: "FL1", season: 2026, matchday: ++i, kickoffUtc: nowPlus(-10000 + i * 100), home: h, away: a });
      await setScore(id, hs, as);
    }
    await seedMatch({ competition: "FL1", season: 2026, matchday: 7, kickoffUtc: nowPlus(500), home: 1, away: 7 });
    const table = [
      { position: 1, teamId: 1, playedGames: 6, won: 3, draw: 1, lost: 2, points: 10, goalsFor: 7, goalsAgainst: 8, goalDifference: -1 },
      { position: 2, teamId: 2, playedGames: 1, won: 0, draw: 0, lost: 1, points: 0, goalsFor: 0, goalsAgainst: 2, goalDifference: -2 },
    ];
    await env.DB.prepare("UPDATE competitions SET standings_json = ?, standings_updated_at = ? WHERE code = 'FL1' AND season = 2026")
      .bind(JSON.stringify(table), "2026-11-20T10:00:00Z")
      .run();
    const r = await get("/competitions/FL1/standings");
    expect(r.status).toBe(200);
    const body = await json(r);
    expect(body.updatedAt).toBe("2026-11-20T10:00:00Z");
    expect(body.table).toHaveLength(2);
    expect(body.table[0]).toEqual({
      position: 1,
      team: { id: 1, name: "Equipe 1", shortName: "E1", crest: null },
      points: 10,
      playedGames: 6,
      goalDifference: -1,
      won: 3,
      draw: 1,
      lost: 2,
      form: ["V", "V", "N", "D", "V"],
    });
    expect(body.table[1].form).toEqual(["D"]);
  });

  it("classement absent -> table vide; code inconnu -> 404", async () => {
    await env.DB.prepare("INSERT INTO competitions (code, season, name) VALUES ('PL', 2026, 'PL')").run();
    expect(await json(await get("/competitions/PL/standings"))).toEqual({ updatedAt: null, table: [] });
    expect((await get("/competitions/ZZ/standings")).status).toBe(404);
  });
});

describe("GET /teams/:id", () => {
  it("renvoie la fiche club : position, forme, derniers résultats et prochains matchs triés", async () => {
    const past: number[] = [];
    // 6 matchs terminés de l'équipe 1, du plus ancien au plus récent
    for (let i = 1; i <= 6; i++) {
      const id = await seedMatch({ competition: "FL1", season: 2026, matchday: i, kickoffUtc: nowPlus(-10000 + i * 100), home: 1, away: 10 + i });
      await setScore(id, 1, 0);
      past.push(id);
    }
    const f1 = await seedMatch({ competition: "FL1", season: 2026, matchday: 7, kickoffUtc: nowPlus(3000), home: 1, away: 30 });
    const f2 = await seedMatch({ competition: "FL1", season: 2026, matchday: 8, kickoffUtc: nowPlus(2000), home: 31, away: 1 });
    const f3 = await seedMatch({ competition: "FL1", season: 2026, matchday: 9, kickoffUtc: nowPlus(4000), home: 1, away: 32 });
    const live = await seedMatch({ competition: "FL1", season: 2026, matchday: 7, kickoffUtc: nowPlus(-60), home: 1, away: 33 });
    await setScore(live, 0, 0, "LIVE");
    const oldLive = await seedMatch({ competition: "FL1", season: 2026, matchday: 7, kickoffUtc: nowPlus(-600), home: 1, away: 34 });
    await setScore(oldLive, 0, 0, "LIVE"); // trop ancien (> 3 h)
    await env.DB.prepare("UPDATE competitions SET standings_json = ? WHERE code = 'FL1'")
      .bind(JSON.stringify([{ position: 4, teamId: 1, playedGames: 6, won: 6, draw: 0, lost: 0, points: 18, goalsFor: 6, goalsAgainst: 0, goalDifference: 6 }]))
      .run();
    const r = await get("/teams/1");
    expect(r.status).toBe(200);
    const body = await json(r);
    expect(body.team).toEqual({ id: 1, name: "Equipe 1", shortName: "E1", crest: null });
    expect(body.competitionCode).toBe("FL1");
    expect(body.position).toBe(4);
    expect(body.points).toBe(18);
    expect(body.form).toEqual(["V", "V", "V", "V", "V"]);
    expect(body.last.map((m: { id: number }) => m.id)).toEqual([past[5], past[4], past[3], past[2], past[1]]);
    expect(body.next.map((m: { id: number }) => m.id)).toEqual([live, f2, f1, f3]);
    expect(body.next[0].status).toBe("LIVE");
    expect(body.next[0].matchday).toBe(7);
    expect(body.last[0].matchday).toBe(6);
  });

  it("position/points nuls sans classement; équipe inconnue -> 404", async () => {
    await seedMatch({ competition: "FL1", season: 2026, matchday: 1, kickoffUtc: nowPlus(100), home: 1, away: 2 });
    const body = await json(await get("/teams/2"));
    expect(body).toMatchObject({ position: null, points: null, form: [], last: [] });
    expect(body.next).toHaveLength(1);
    expect((await get("/teams/999")).status).toBe(404);
    expect((await get("/teams/abc")).status).toBe(404);
  });
});
