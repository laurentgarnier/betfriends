import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { createAdmin, nowPlus, seedMatch } from "./helpers";
import { addMember, createSession, json, pointsOf, pred, resetDb, score, send, setOdds, x2 } from "./game";

describe("calcul des points", () => {
  let admin: string;
  let sid: number;
  let season: number;
  let members: { id: number; token: string }[];

  const match = (matchday: number, kickoffUtc: string, status?: string) =>
    seedMatch({ competition: "FL1", season, matchday, kickoffUtc, home: 1, away: 2, status });

  beforeEach(async () => {
    await resetDb();
    admin = await createAdmin();
    ({ id: sid, season } = await createSession(admin));
    members = [];
    for (const [i, p] of ["alice", "bob", "carol", "dave"].entries()) {
      members.push(await addMember(admin, sid, `06${i + 1}0000000`, p));
    }
  });

  async function exampleMatch() {
    const m = await match(1, nowPlus(-120));
    await setOdds(m, 2.1, 3.3, 4.5);
    const scores: [number, number][] = [[2, 1], [2, 1], [1, 0], [0, 0]];
    for (const [i, [h, a]] of scores.entries()) await pred(members[i].id, m, h, a);
    await x2(sid, members[0].id, m);
    return m;
  }

  it("calcule base, rareté et X2 par session", async () => {
    const m = await exampleMatch();
    const r = await score(admin, m, 2, 1);
    expect(r.status).toBe(200);
    const body = await json(r);
    expect(body).toMatchObject({ id: m, homeScore: 2, awayScore: 1, status: "FINISHED", scoreSource: "admin" });
    const rows = await pointsOf(m);
    expect(rows.map((x) => x.total)).toEqual([82, 41, 21, 0]);
    expect(rows[0]).toMatchObject({
      session_id: sid, matchday: 1, outcome_ok: 1, exact_ok: 1, rarity: "exact",
      base_points: 21, bonus_points: 20, x2: 1, provisional: 0,
    });
    expect(rows[2]).toMatchObject({ outcome_ok: 1, exact_ok: 0, rarity: null, base_points: 21, bonus_points: 0, x2: 0 });
    expect(rows[3]).toMatchObject({ outcome_ok: 0, exact_ok: 0, total: 0 });
  });

  it("match en cours : lignes provisoires, cotes absentes → cotes par défaut", async () => {
    const m = await match(1, nowPlus(-30));
    await pred(members[0].id, m, 1, 0);
    await score(admin, m, 1, 0, "LIVE");
    const rows = await pointsOf(m);
    // DEFAULT_ODDS.home = 2.4 → 24, seul exact → unique +70
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ total: 94, rarity: "unique", provisional: 1 });
    await score(admin, m, 1, 0, "FINISHED");
    expect((await pointsOf(m))[0].provisional).toBe(0);
  });

  it("même match, deux sessions : rareté calculée dans chaque session", async () => {
    const other = await createSession(admin, 1, 5, "Autre");
    // alice et carol seulement dans la seconde session (mêmes numéros → mêmes comptes)
    await addMember(admin, other.id, "0610000000", "alice");
    await addMember(admin, other.id, "0630000000", "carol");
    const m = await exampleMatch();
    await score(admin, m, 2, 1);
    const rows = await pointsOf(m);
    const second = rows.filter((x) => x.session_id === other.id);
    // n_outcome = 2, n_exact = 1 → unique +70, sans X2 dans cette session
    expect(second.map((x) => [x.user_id, x.total, x.rarity])).toEqual([
      [members[0].id, 91, "unique"],
      [members[2].id, 21, null],
    ]);
    expect(rows.filter((x) => x.session_id === sid).map((x) => x.total)).toEqual([82, 41, 21, 0]);
  });

  it("membres retenus : présents au coup d'envoi seulement", async () => {
    const m = await exampleMatch();
    // dave arrivé après le coup d'envoi : ignoré (et ne compte pas dans la rareté)
    await env.DB.prepare("UPDATE session_members SET joined_at = ? WHERE user_id = ?").bind(nowPlus(-60), members[3].id).run();
    // carol partie avant le coup d'envoi : ignorée
    await env.DB.prepare("UPDATE session_members SET left_at = ? WHERE user_id = ?").bind(nowPlus(-500), members[2].id).run();
    await score(admin, m, 2, 1);
    const rows = await pointsOf(m);
    // n_outcome = 2, n_exact = 2 → 100 % → exact +20
    expect(rows.map((x) => [x.user_id, x.total])).toEqual([
      [members[0].id, 82],
      [members[1].id, 41],
    ]);
  });

  it("recalcul identique après retrait d'un membre", async () => {
    const m = await exampleMatch();
    await score(admin, m, 2, 1);
    const before = await pointsOf(m);
    expect(before).toHaveLength(4);
    expect((await send("DELETE", `/admin/sessions/${sid}/members/${members[0].id}`, undefined, admin)).status).toBe(204);
    expect((await score(admin, m, 2, 1)).status).toBe(200);
    expect(await pointsOf(m)).toEqual(before);
  });

  it("réintégration : la période d'absence ne compte pas, les points des autres sont inchangés au recalcul", async () => {
    const m = await exampleMatch();
    const alice = members[0];
    // alice retirée avant le coup d'envoi du match
    expect((await send("DELETE", `/admin/sessions/${sid}/members/${alice.id}`, undefined, admin)).status).toBe(204);
    await env.DB.prepare("UPDATE session_members SET left_at = ? WHERE user_id = ? AND session_id = ?").bind(nowPlus(-200), alice.id, sid).run();
    await score(admin, m, 2, 1);
    const before = await pointsOf(m);
    expect(before.map((x) => [x.user_id, x.total])).toEqual([
      [members[1].id, 91],
      [members[2].id, 21],
      [members[3].id, 0],
    ]);
    // réintégrée : joined_at = maintenant, left_at = NULL
    const t0 = Date.now();
    expect((await send("POST", `/admin/sessions/${sid}/members`, { phone: "0610000000" }, admin)).status).toBe(200);
    const sm = await env.DB.prepare("SELECT joined_at, left_at FROM session_members WHERE user_id = ? AND session_id = ?")
      .bind(alice.id, sid)
      .first<{ joined_at: string; left_at: string | null }>();
    expect(sm!.left_at).toBeNull();
    expect(Date.parse(sm!.joined_at)).toBeGreaterThanOrEqual(t0 - 1000);
    // recalcul admin du match joué pendant son absence : rien ne change
    expect((await score(admin, m, 2, 1)).status).toBe(200);
    expect(await pointsOf(m)).toEqual(before);
  });

  it("correction du score : lignes remplacées", async () => {
    const m = await exampleMatch();
    await score(admin, m, 2, 1);
    await score(admin, m, 0, 0);
    const rows = await pointsOf(m);
    // seul dave (0-0) a la bonne issue, exact unique : 33 + 70
    expect(rows.map((x) => x.total)).toEqual([0, 0, 0, 103]);
  });

  it("match annulé : aucun point et X2 rendu", async () => {
    const m = await exampleMatch();
    await score(admin, m, 2, 1);
    const r = await send("PATCH", `/admin/matches/${m}`, { status: "CANCELLED" }, admin);
    expect(r.status).toBe(200);
    expect(await pointsOf(m)).toEqual([]);
    const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM x2_uses WHERE match_id = ?").bind(m).first<{ n: number }>();
    expect(n?.n).toBe(0);
    expect((await json(await send("GET", `/sessions/${sid}`, undefined, members[0].token))).x2Left).toBe(3);
  });

  it("PATCH /admin/matches : validation, 404, cotes admin", async () => {
    const m = await match(1, nowPlus(-120));
    for (const body of [
      { homeScore: -1 }, { homeScore: 21 }, { awayScore: 1.5 }, { status: "OVER" },
      { odds: { home: 1, draw: 3, away: 4 } }, { odds: { home: 2, draw: 3 } }, { odds: "x" },
    ]) {
      expect((await send("PATCH", `/admin/matches/${m}`, body, admin)).status).toBe(400);
    }
    for (const body of [{}, { foo: 1 }, { admin_locked: 1 }]) {
      const empty = await send("PATCH", `/admin/matches/${m}`, body, admin);
      expect(empty.status).toBe(400);
      expect((await json(empty)).error.code).toBe("empty_patch");
    }
    expect((await send("PATCH", "/admin/matches/999999", { homeScore: 1 }, admin)).status).toBe(404);
    expect((await send("PATCH", `/admin/matches/${m}`, { homeScore: 1 }, members[0].token)).status).toBe(403);
    const r = await json(await send("PATCH", `/admin/matches/${m}`, { odds: { home: 1.5, draw: 3.5, away: 6 } }, admin));
    expect(r).toMatchObject({ oddsHome: 1.5, oddsDraw: 3.5, oddsAway: 6, oddsSource: "admin", scoreSource: null, adminLocked: 0 });
  });

  it("clôture manuelle : match reporté non joué ignoré pour la session", async () => {
    const played = await match(1, nowPlus(-300));
    const postponed = await match(2, nowPlus(-200), "POSTPONED");
    const live = await match(2, nowPlus(-30));
    for (const m of [played, postponed, live]) await pred(members[0].id, m, 1, 0);
    await x2(sid, members[0].id, postponed);
    await score(admin, played, 1, 0);
    await score(admin, live, 1, 0, "LIVE");
    expect(await pointsOf(live)).toHaveLength(1);

    // un match en cours bloque la clôture
    const blocked = await send("POST", `/admin/sessions/${sid}/close`, undefined, admin);
    expect(blocked.status).toBe(409);
    expect((await json(blocked)).error.code).toBe("matches_live");
    expect((await env.DB.prepare("SELECT closed_at FROM sessions WHERE id = ?").bind(sid).first<{ closed_at: string | null }>())?.closed_at).toBeNull();
    // interrompu : ses lignes provisoires restent jusqu'à la clôture
    await env.DB.prepare("UPDATE matches SET status = 'SUSPENDED' WHERE id = ?").bind(live).run();

    const r = await send("POST", `/admin/sessions/${sid}/close`, undefined, admin);
    expect(r.status).toBe(200);
    expect((await json(r)).session).toMatchObject({ id: sid, status: "closed" });
    expect(await pointsOf(played)).toHaveLength(1);
    expect(await pointsOf(live)).toEqual([]);
    const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM x2_uses WHERE session_id = ?").bind(sid).first<{ n: number }>();
    expect(n?.n).toBe(0);

    // le match reporté est joué après la clôture : rien pour cette session
    await env.DB.prepare("UPDATE matches SET kickoff_utc = ? WHERE id = ?").bind(nowPlus(1), postponed).run();
    await score(admin, postponed, 1, 0);
    expect(await pointsOf(postponed)).toEqual([]);

    const again = await send("POST", `/admin/sessions/${sid}/close`, undefined, admin);
    expect(again.status).toBe(409);
    expect((await json(again)).error.code).toBe("session_closed");
    expect((await send("POST", "/admin/sessions/999999/close", undefined, admin)).status).toBe(404);
  });

  it("clôture définitive : match reporté rejoué sans changer de coup d'envoi, X2 non restauré", async () => {
    const other = await createSession(admin, 1, 5, "Autre");
    await addMember(admin, other.id, "0610000000", "alice");
    const played = await match(1, nowPlus(-300));
    const postponed = await match(2, nowPlus(-200), "POSTPONED");
    const suspended = await match(2, nowPlus(-100), "SUSPENDED");
    for (const m of [played, postponed, suspended]) await pred(members[0].id, m, 1, 0);
    await x2(sid, members[0].id, postponed);
    await x2(other.id, members[0].id, postponed);
    await score(admin, played, 1, 0);
    expect((await send("POST", `/admin/sessions/${sid}/close`, undefined, admin)).status).toBe(200);

    // rejoués plus tard avec leur coup d'envoi d'origine (antérieur à la clôture)
    await score(admin, postponed, 1, 0);
    await score(admin, suspended, 1, 0);
    const rowsP = await pointsOf(postponed);
    expect(rowsP.filter((x) => x.session_id === sid)).toEqual([]);
    // la session restée ouverte compte le match, avec son X2
    expect(rowsP.filter((x) => x.session_id === other.id).map((x) => [x.user_id, x.total, x.x2])).toEqual([[members[0].id, 188, 1]]);
    expect((await pointsOf(suspended)).filter((x) => x.session_id === sid)).toEqual([]);
    // le match joué avant la clôture reste compté et recalculable
    await score(admin, played, 1, 0);
    expect((await pointsOf(played)).filter((x) => x.session_id === sid)).toHaveLength(1);
    const x2Closed = await env.DB.prepare("SELECT COUNT(*) AS n FROM x2_uses WHERE session_id = ?").bind(sid).first<{ n: number }>();
    expect(x2Closed?.n).toBe(0);
  });
});
