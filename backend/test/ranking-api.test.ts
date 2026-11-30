import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { api, createAdmin, loginPlayer, nowPlus, seedMatch } from "./helpers";
import { addMember, createSession, json, pred, resetDb, score, send, x2 } from "./game";

describe("classements, stats et direct", () => {
  let admin: string;
  let sid: number;
  let season: number;
  let alice: { id: number; token: string };
  let bob: { id: number; token: string };
  let carol: { id: number; token: string };

  const match = (matchday: number, kickoffUtc: string, home = 1, away = 2, status?: string) =>
    seedMatch({ competition: "FL1", season, matchday, kickoffUtc, home, away, status });
  const ranking = async (query = "", token = alice.token) => json(await api(`/sessions/${sid}/ranking${query}`, {}, token));
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const brief = (rows: any[]) => rows.map((r) => [r.pseudo, r.rank, r.total]);

  beforeEach(async () => {
    await resetDb();
    admin = await createAdmin();
    ({ id: sid, season } = await createSession(admin));
    alice = await addMember(admin, sid, "0611111111", "alice");
    bob = await addMember(admin, sid, "0622222222", "bob");
    carol = await addMember(admin, sid, "0633333333", "carol");
  });

  it("classement : live inclut le provisoire, sinon non ; parti marqué left et exclu de la lanterne", async () => {
    const dave = await addMember(admin, sid, "0644444444", "dave");
    const a = await match(1, nowPlus(-3000));
    await pred(alice.id, a, 1, 0);
    await pred(bob.id, a, 2, 0);
    await pred(carol.id, a, 0, 1);
    await score(admin, a, 1, 0); // alice 24+70 = 94, bob 24, carol 0
    const b = await match(2, nowPlus(-30));
    await pred(bob.id, b, 0, 1);
    await pred(carol.id, b, 0, 2);
    await score(admin, b, 0, 1, "LIVE"); // bob 29+70 = 99, carol 29 (provisoires)
    expect((await send("DELETE", `/admin/sessions/${sid}/members/${dave.id}`, undefined, admin)).status).toBe(204);

    const r = await ranking();
    expect(r.provisional).toBe(false);
    expect(brief(r.rows)).toEqual([["alice", 1, 94], ["bob", 2, 24], ["carol", 3, 0], ["dave", 3, 0]]);
    expect(r.rows[0]).toEqual({ rank: 1, userId: alice.id, pseudo: "alice", total: 94, exacts: 1, outcomes: 1, left: false, evolution: 0 });
    expect(r.rows[3]).toMatchObject({ userId: dave.id, left: true });
    expect(r.lanterne).toEqual({ userId: carol.id, pseudo: "carol", total: 0, gapToNext: 24 });

    const live = await ranking("?live=1");
    expect(live.provisional).toBe(true);
    expect(brief(live.rows)).toEqual([["bob", 1, 123], ["alice", 2, 94], ["carol", 3, 29], ["dave", 4, 0]]);
    expect(live.lanterne).toEqual({ userId: carol.id, pseudo: "carol", total: 29, gapToNext: 65 });

    expect(brief((await ranking("?matchday=1")).rows)).toEqual(brief(r.rows));
    const md2 = await ranking("?matchday=2");
    expect(md2.provisional).toBe(false);
    expect(md2.rows.every((x: { total: number }) => x.total === 0)).toBe(true);
    const md2live = await ranking("?matchday=2&live=1");
    expect(md2live.provisional).toBe(true);
    expect(brief(md2live.rows).slice(0, 2)).toEqual([["bob", 1, 99], ["carol", 2, 29]]);

    expect((await api(`/sessions/${sid}/ranking?matchday=11`, {}, alice.token)).status).toBe(400);
    expect((await api(`/sessions/${sid}/ranking`, {}, dave.token)).status).toBe(403);
    expect((await api(`/sessions/999999/ranking`, {}, admin)).status).toBe(404);
  });

  it("classement : évolution depuis la dernière journée complète, lanterne", async () => {
    const a = await match(1, nowPlus(-5000));
    const b = await match(2, nowPlus(-3000));
    await match(2, nowPlus(-2900), 3, 4, "POSTPONED"); // ignoré pour « journée complète »
    await match(3, nowPlus(3000)); // journée 3 pas commencée
    await pred(alice.id, a, 1, 0);
    await pred(bob.id, a, 0, 1);
    await pred(alice.id, b, 1, 1);
    await pred(bob.id, b, 0, 1);
    await score(admin, a, 1, 0); // alice 94, bob 0
    await score(admin, b, 0, 1); // bob 99, alice 0

    const r = await ranking();
    expect(r.rows.map((x: { pseudo: string; rank: number; evolution: number }) => [x.pseudo, x.rank, x.evolution])).toEqual([
      ["bob", 1, 1],
      ["alice", 2, -1],
      ["carol", 3, -1],
    ]);
    expect(r.lanterne).toEqual({ userId: carol.id, pseudo: "carol", total: 0, gapToNext: 94 });
    const md2 = await ranking("?matchday=2");
    expect(md2.rows.every((x: { evolution: number }) => x.evolution === 0)).toBe(true);
    // une seule personne non partie → pas de lanterne
    for (const u of [alice, carol]) await send("DELETE", `/admin/sessions/${sid}/members/${u.id}`, undefined, admin);
    expect((await ranking("", bob.token)).lanterne).toBeNull();
  });

  it("score de départ : ajouté au classement général et aux stats, pas au classement d'une journée", async () => {
    const a = await match(1, nowPlus(-3000));
    await pred(alice.id, a, 1, 0);
    await score(admin, a, 1, 0); // alice 94
    const r = await send("PATCH", `/admin/sessions/${sid}/members/${carol.id}`, { initial_points: 120.456 }, admin);
    expect(r.status).toBe(200);
    expect(await json(r)).toEqual({ userId: carol.id, initialPoints: 120.46 });
    expect(brief((await ranking()).rows)).toEqual([["carol", 1, 120.46], ["alice", 2, 94], ["bob", 3, 0]]);
    expect(brief((await ranking("?live=1")).rows)[0]).toEqual(["carol", 1, 120.46]);
    expect(brief((await ranking("?matchday=1")).rows)[0]).toEqual(["alice", 1, 94]);
    const members = await json(await send("GET", `/admin/sessions/${sid}/members`, undefined, admin));
    expect(members.find((m: { userId: number }) => m.userId === carol.id).initialPoints).toBe(120.46);
    const stats = await json(await api(`/sessions/${sid}/stats/${carol.id}`, {}, carol.token));
    expect(stats).toMatchObject({ total: 120.46, rank: 1 });

    for (const bad of ["12", null, Infinity, 1e6]) {
      expect((await send("PATCH", `/admin/sessions/${sid}/members/${carol.id}`, { initial_points: bad }, admin)).status).toBe(400);
    }
    expect((await send("PATCH", `/admin/sessions/${sid}/members/999999`, { initial_points: 1 }, admin)).status).toBe(404);
    expect((await send("PATCH", `/admin/sessions/${sid}/members/${carol.id}`, { initial_points: 1 }, alice.token)).status).toBe(403);
  });

  it("classement : sans pseudo, le nom provisoire donné par l'admin remplace « — »", async () => {
    await env.DB.prepare("UPDATE users SET pseudo = NULL, label = 'Jean du foot' WHERE id = ?").bind(carol.id).run();
    await env.DB.prepare("UPDATE users SET pseudo = NULL, label = NULL WHERE id = ?").bind(bob.id).run();
    await send("PATCH", `/admin/sessions/${sid}/members/${carol.id}`, { initial_points: 50 }, admin);
    const r = await ranking();
    expect(r.rows.find((x: { userId: number }) => x.userId === carol.id).pseudo).toBe("Jean du foot");
    expect(r.rows.find((x: { userId: number }) => x.userId === bob.id).pseudo).toBeNull(); // ni pseudo ni nom : « — » à l'écran
    expect(r.lanterne.pseudo === null || typeof r.lanterne.pseudo === "string").toBe(true);
  });

  it("pronos des autres pendant le match : points provisoires selon le score actuel, X2 révélé, membres sans prono", async () => {
    const m = await match(1, nowPlus(-30));
    await pred(alice.id, m, 1, 0);
    await pred(bob.id, m, 2, 0);
    await x2(sid, bob.id, m);
    await score(admin, m, 1, 0, "LIVE"); // alice et bob ont la bonne issue ; carol n'a pas pronostiqué
    const view = await json(await api(`/sessions/${sid}/matchdays/1`, {}, alice.token));
    const others = view.matches[0].others as { pseudo: string; home: number | null; points: { total: number; provisional: boolean } | null; x2: boolean }[];
    const bobRow = others.find((o) => o.pseudo === "bob")!;
    const carolRow = others.find((o) => o.pseudo === "carol")!;
    expect(bobRow).toMatchObject({ home: 2, away: 0, x2: true });
    expect(bobRow.points!.provisional).toBe(true);
    expect(bobRow.points!.total).toBeGreaterThan(0);
    expect(carolRow).toMatchObject({ home: null, away: null, x2: false });
    expect(others.some((o) => o.pseudo === "alice")).toBe(false); // pas moi
  });

  it("stats : participation, exacts par rareté, X2 utilisés", async () => {
    const A = await match(1, nowPlus(-5000), 1, 2);
    const B = await match(2, nowPlus(-3000), 3, 1);
    const C = await match(2, nowPlus(-2900), 2, 3);
    const F = await match(2, nowPlus(-2800), 4, 5);
    await match(2, nowPlus(-2700), 4, 5, "CANCELLED");
    const future = await match(3, nowPlus(3000), 1, 2);
    await pred(alice.id, A, 2, 1);
    await pred(bob.id, A, 1, 0);
    await x2(sid, alice.id, A);
    await pred(alice.id, future, 1, 0);
    await x2(sid, alice.id, future); // X2 sur un match à venir : invisible pour les autres membres
    await pred(alice.id, B, 1, 1);
    await pred(bob.id, B, 0, 0);
    await pred(alice.id, C, 1, 0);
    await pred(bob.id, C, 0, 1);
    await score(admin, A, 2, 1); // alice (24+70)×2 = 188, bob 24
    await score(admin, B, 0, 0); // alice 32, bob 102
    await score(admin, C, 0, 2); // alice 0, bob 29
    await score(admin, F, 1, 0);

    const r = await api(`/sessions/${sid}/stats/${alice.id}`, {}, bob.token);
    expect(r.status).toBe(200);
    const s = await json(r);
    expect(s).toEqual({
      total: 220,
      rank: 1,
      participation: { predicted: 3, offered: 4 },
      outcomeRate: 0.667,
      exacts: { exact: 0, rare: 0, tres_rare: 0, unique: 1 },
      x2: { used: 1, left: 2, points: 94 },
      bestMatchday: { matchday: 1, points: 188 },
      bestPerf: { matchId: A, points: 188 },
      byTeam: [
        { teamId: 1, name: "Equipe 1", outcomeRate: 1, count: 2 },
        { teamId: 2, name: "Equipe 2", outcomeRate: 0.5, count: 2 },
        { teamId: 3, name: "Equipe 3", outcomeRate: 0.5, count: 2 },
      ],
      rankHistory: [{ matchday: 1, rank: 1 }, { matchday: 2, rank: 1 }],
      tendency: { mine: { "1": 2, N: 1, "2": 0 }, real: { "1": 1, N: 1, "2": 1 } },
    });

    // ses propres stats : tous ses X2, y compris sur le match à venir
    expect((await json(await api(`/sessions/${sid}/stats/${alice.id}`, {}, alice.token))).x2).toEqual({ used: 2, left: 1, points: 94 });

    const b = await json(await api(`/sessions/${sid}/stats/${bob.id}`, {}, alice.token));
    expect(b).toMatchObject({ total: 155, rank: 2, rankHistory: [{ matchday: 1, rank: 2 }, { matchday: 2, rank: 2 }] });
    expect(b.exacts).toEqual({ exact: 0, rare: 0, tres_rare: 0, unique: 1 });

    const c = await json(await api(`/sessions/${sid}/stats/${carol.id}`, {}, alice.token));
    expect(c).toMatchObject({
      total: 0, rank: 3, participation: { predicted: 0, offered: 4 }, outcomeRate: 0,
      bestMatchday: null, bestPerf: null, byTeam: [], x2: { used: 0, left: 3, points: 0 },
    });

    const outsider = await json(await send("POST", "/admin/users", { phone: "0655555555" }, admin));
    expect((await api(`/sessions/${sid}/stats/${outsider.user.id}`, {}, alice.token)).status).toBe(404);
    const tok = await loginPlayer("+33655555555", outsider.password);
    expect((await api(`/sessions/${sid}/stats/${alice.id}`, {}, tok)).status).toBe(403);
  });

  it("GET /me/stats : tous pronos confondus, toutes sessions, matchs FINISHED seulement", async () => {
    const A = await match(1, nowPlus(-3000));
    const B = await match(1, nowPlus(-2900), 3, 4);
    const C = await match(2, nowPlus(-2000), 5, 6);
    const D = await match(3, nowPlus(3000));
    const live = await match(2, nowPlus(-30), 7, 8, "LIVE");
    const other = await seedMatch({ competition: "PL", season, matchday: 1, kickoffUtc: nowPlus(-4000), home: 9, away: 10, status: "FINISHED" });
    await env.DB.prepare("UPDATE matches SET home_score = 1, away_score = 1 WHERE id = ?").bind(other).run();
    await env.DB.prepare("UPDATE matches SET home_score = 1, away_score = 0 WHERE id = ?").bind(live).run();
    await pred(alice.id, A, 2, 1); // exact
    await pred(alice.id, B, 1, 1); // bonne issue
    await pred(alice.id, C, 1, 0); // perdu
    await pred(alice.id, D, 1, 0); // à venir
    await pred(alice.id, live, 1, 0); // en cours : ignoré
    await pred(alice.id, other, 1, 1); // hors session : exact
    await pred(bob.id, A, 2, 1);
    await score(admin, A, 2, 1);
    await score(admin, B, 0, 0);
    await score(admin, C, 0, 2);
    expect(await json(await api("/me/stats", {}, alice.token))).toEqual({ predicted: 6, finished: 4, outcomeRate: 0.75, exacts: 2 });
    expect(await json(await api("/me/stats", {}, carol.token))).toEqual({ predicted: 0, finished: 0, outcomeRate: 0, exacts: 0 });
    expect((await api("/me/stats")).status).toBe(401);
  });

  it("direct : matchs en cours ou du jour de mes sessions, avec mes points provisoires", async () => {
    const today = new Date().toISOString().slice(0, 10);
    const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
    const live = await match(1, nowPlus(-30));
    const later = await match(1, `${today}T23:59:59.000Z`, 3, 4);
    await match(1, `${yesterday}T12:00:00.000Z`, 5, 6, "FINISHED");
    await match(11, nowPlus(-20), 7, 8, "LIVE"); // hors plage de la session
    await pred(alice.id, live, 1, 0);
    await score(admin, live, 1, 0, "LIVE");
    await env.DB.prepare("UPDATE matches SET live_minute = '37' WHERE id = ?").bind(live).run();

    const r = await api("/live", {}, alice.token);
    expect(r.status).toBe(200);
    const { matches } = await json(r);
    expect(matches.map((m: { id: number }) => m.id).sort()).toEqual([live, later].sort());
    const l = matches.find((m: { id: number }) => m.id === live);
    expect(l).toEqual({
      id: live,
      competitionCode: "FL1",
      matchday: 1,
      kickoffUtc: expect.any(String),
      status: "LIVE",
      liveMinute: "37",
      home: { id: 1, name: "Equipe 1", shortName: "E1", crest: null },
      away: { id: 2, name: "Equipe 2", shortName: "E2", crest: null },
      homeScore: 1,
      awayScore: 0,
      myPrediction: { home: 1, away: 0 },
      myPoints: [{ sessionId: sid, total: 94, provisional: true }],
    });
    const lt = matches.find((m: { id: number }) => m.id === later);
    expect(lt).toMatchObject({ myPrediction: null, myPoints: [] });

    await send("DELETE", `/admin/sessions/${sid}/members/${bob.id}`, undefined, admin);
    expect((await json(await api("/live", {}, bob.token))).matches).toEqual([]);
    expect((await api("/live")).status).toBe(401);
  });
});
