import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { api, createAdmin, loginAs, loginPlayer, nowPlus, seedMatch } from "./helpers";

const send = (method: string, path: string, body: unknown, token?: string) =>
  api(path, { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }, token);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const json = async (r: Response): Promise<any> => r.json();

describe("pronostics et X2", () => {
  let admin: string;
  let sid: number;
  let season: number;
  let alice: string;
  let bob: string;
  let bobId: number;

  async function addMember(sessionId: number, phone: string, pseudo: string) {
    const r = await json(await send("POST", `/admin/sessions/${sessionId}/members`, { phone }, admin));
    await env.DB.prepare("UPDATE users SET pseudo = ?, must_change_password = 0 WHERE id = ?").bind(pseudo, r.userId).run();
    await env.DB.prepare("UPDATE session_members SET joined_at = ? WHERE user_id = ?").bind(nowPlus(-100000), r.userId).run();
    return { id: r.userId as number, token: await loginAs(`+33${phone.slice(1)}`, r.password) };
  }
  const match = (matchday: number, kickoffUtc: string, status?: string) =>
    seedMatch({ competition: "FL1", season, matchday, kickoffUtc, home: 1, away: 2, status });

  beforeEach(async () => {
    for (const t of [
      "x2_uses", "match_points", "predictions", "matches", "session_members", "sessions", "competitions",
      "favorite_teams", "reset_requests", "auth_tokens", "teams", "users",
    ]) {
      await env.DB.prepare(`DELETE FROM ${t}`).run();
    }
    admin = await createAdmin();
    const r = await send(
      "POST",
      "/admin/sessions",
      { name: "Les potes", competition_code: "FL1", start_matchday: 1, end_matchday: 10, stake: "Un resto" },
      admin,
    );
    const s = (await json(r)).session;
    sid = s.id;
    season = s.season;
    alice = (await addMember(sid, "0611111111", "alice")).token;
    const b = await addMember(sid, "0622222222", "bob");
    bob = b.token;
    bobId = b.id;
  });

  it("enregistre puis modifie un prono avant le coup d'envoi", async () => {
    const m = await match(1, nowPlus(60));
    expect((await send("PUT", `/predictions/${m}`, { home: 2, away: 1 }, alice)).status).toBe(200);
    expect((await send("PUT", `/predictions/${m}`, { home: 3, away: 1 }, alice)).status).toBe(200);
    const rows = await env.DB.prepare("SELECT home, away FROM predictions WHERE match_id = ?").bind(m).all<{ home: number; away: number }>();
    expect(rows.results).toEqual([{ home: 3, away: 1 }]);
  });

  it("valide les scores (entiers 0..20)", async () => {
    const m = await match(1, nowPlus(60));
    for (const body of [{ home: -1, away: 0 }, { home: 21, away: 0 }, { home: 1.5, away: 0 }, { home: "1", away: 0 }, { home: 1 }]) {
      expect((await send("PUT", `/predictions/${m}`, body, alice)).status).toBe(400);
    }
    expect((await send("PUT", `/predictions/${m}`, { home: 20, away: 0 }, alice)).status).toBe(200);
    expect((await send("PUT", "/predictions/999999", { home: 1, away: 0 }, alice)).status).toBe(404);
  });

  it("refuse après le coup d'envoi (409)", async () => {
    const m = await match(1, nowPlus(-1));
    const r = await send("PUT", `/predictions/${m}`, { home: 1, away: 0 }, alice);
    expect(r.status).toBe(409);
    expect((await json(r)).error.code).toBe("locked");
    expect((await send("DELETE", `/predictions/${m}`, undefined, alice)).status).toBe(409);
  });

  it("refuse un prono si le coup d'envoi a été avancé dans le passé", async () => {
    const m = await match(1, nowPlus(60));
    expect((await send("PUT", `/predictions/${m}`, { home: 1, away: 0 }, alice)).status).toBe(200);
    await env.DB.prepare("UPDATE matches SET kickoff_utc = ? WHERE id = ?").bind(nowPlus(-5), m).run();
    expect((await send("PUT", `/predictions/${m}`, { home: 2, away: 0 }, alice)).status).toBe(409);
  });

  it("match reporté reste modifiable jusqu'au nouveau coup d'envoi", async () => {
    const m = await match(1, nowPlus(7 * 24 * 60), "POSTPONED");
    expect((await send("PUT", `/predictions/${m}`, { home: 1, away: 0 }, alice)).status).toBe(200);
    expect((await send("PUT", `/sessions/${sid}/x2/${m}`, undefined, alice)).status).toBe(200);
    expect((await send("PUT", `/predictions/${m}`, { home: 2, away: 2 }, alice)).status).toBe(200);
    const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM x2_uses WHERE match_id = ?").bind(m).first<{ n: number }>();
    expect(n?.n).toBe(1);
  });

  it("refuse un match hors des journées de mes sessions (403)", async () => {
    const out = await match(11, nowPlus(60));
    const r = await send("PUT", `/predictions/${out}`, { home: 1, away: 0 }, alice);
    expect(r.status).toBe(403);
    expect((await json(r)).error.code).toBe("not_member");
    await env.DB.prepare("UPDATE session_members SET left_at = ? WHERE user_id = ?").bind(nowPlus(-1), bobId).run();
    const m = await match(2, nowPlus(60));
    expect((await send("PUT", `/predictions/${m}`, { home: 1, away: 0 }, bob)).status).toBe(403);
    expect((await send("PUT", `/predictions/${m}`, { home: 1, away: 0 })).status).toBe(401);
  });

  it("X2 : prono requis, un seul par journée, compteur décrémenté", async () => {
    const m1 = await match(1, nowPlus(60));
    const m2 = await match(1, nowPlus(120));
    const x2 = (m: number) => send("PUT", `/sessions/${sid}/x2/${m}`, undefined, alice);
    const r0 = await x2(m1);
    expect(r0.status).toBe(409);
    expect((await json(r0)).error.code).toBe("no_prediction");
    await send("PUT", `/predictions/${m1}`, { home: 1, away: 0 }, alice);
    await send("PUT", `/predictions/${m2}`, { home: 0, away: 0 }, alice);
    expect((await x2(m1)).status).toBe(200);
    expect((await x2(m1)).status).toBe(200);
    const r2 = await x2(m2);
    expect(r2.status).toBe(409);
    expect((await json(r2)).error.code).toBe("x2_matchday_used");
    expect((await json(await api(`/sessions/${sid}`, {}, alice))).x2Left).toBe(2);
    expect((await send("DELETE", `/sessions/${sid}/x2/${m1}`, undefined, alice)).status).toBe(204);
    expect((await send("DELETE", `/sessions/${sid}/x2/${m1}`, undefined, alice)).status).toBe(204);
    expect((await json(await api(`/sessions/${sid}`, {}, alice))).x2Left).toBe(3);
  });

  it("X2 : plus de jokers restants, hors plage, verrouillé", async () => {
    await env.DB.prepare("UPDATE sessions SET x2_per_player = 1 WHERE id = ?").bind(sid).run();
    const a = await match(1, nowPlus(60));
    const b = await match(2, nowPlus(60));
    for (const m of [a, b]) await send("PUT", `/predictions/${m}`, { home: 1, away: 0 }, alice);
    expect((await send("PUT", `/sessions/${sid}/x2/${a}`, undefined, alice)).status).toBe(200);
    const r = await send("PUT", `/sessions/${sid}/x2/${b}`, undefined, alice);
    expect(r.status).toBe(409);
    expect((await json(r)).error.code).toBe("no_x2_left");
    const out = await match(11, nowPlus(60));
    expect((await send("PUT", `/sessions/${sid}/x2/${out}`, undefined, alice)).status).toBe(404);
    await env.DB.prepare("UPDATE matches SET kickoff_utc = ? WHERE id = ?").bind(nowPlus(-5), a).run();
    expect((await send("DELETE", `/sessions/${sid}/x2/${a}`, undefined, alice)).status).toBe(409);
    expect((await send("PUT", `/sessions/${sid}/x2/${a}`, undefined, alice)).status).toBe(409);
    const other = await json(
      await send("POST", "/admin/sessions", { name: "Autre", competition_code: "FL1", start_matchday: 1, end_matchday: 5, stake: "x" }, admin),
    );
    expect((await send("PUT", `/sessions/${other.session.id}/x2/${b}`, undefined, alice)).status).toBe(403);
  });

  it("effacer le prono retire le X2", async () => {
    const m = await match(1, nowPlus(60));
    await send("PUT", `/predictions/${m}`, { home: 1, away: 0 }, alice);
    await send("PUT", `/sessions/${sid}/x2/${m}`, undefined, alice);
    expect((await send("DELETE", `/predictions/${m}`, undefined, alice)).status).toBe(204);
    const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM x2_uses WHERE match_id = ?").bind(m).first<{ n: number }>();
    expect(n?.n).toBe(0);
    expect((await send("DELETE", `/predictions/${m}`, undefined, alice)).status).toBe(204);
  });

  it("pronos des autres visibles seulement après verrouillage", async () => {
    const m = await match(1, nowPlus(60));
    await send("PUT", `/predictions/${m}`, { home: 2, away: 2 }, bob);
    await send("PUT", `/predictions/${m}`, { home: 1, away: 0 }, alice);
    const before = await json(await api(`/sessions/${sid}/matchdays/1`, {}, alice));
    expect(before.matches[0].locked).toBe(false);
    expect(before.matches[0]).not.toHaveProperty("others");
    expect(before.matches[0].myPrediction).toEqual({ home: 1, away: 0 });
    expect(before.predictedCount).toBe(1);
    await env.DB.prepare("UPDATE matches SET kickoff_utc = ? WHERE id = ?").bind(nowPlus(-5), m).run();
    const after = await json(await api(`/sessions/${sid}/matchdays/1`, {}, alice));
    expect(after.matches[0].locked).toBe(true);
    expect(after.matches[0].others).toEqual([{ pseudo: "bob", home: 2, away: 2, points: null, x2: false }]);
  });

  it("vue journée : équipes, cotes, potentiel, X2, accès", async () => {
    const m = await match(2, nowPlus(60));
    await env.DB.prepare("UPDATE matches SET odds_home = 1.55, odds_draw = 3.4, odds_away = 5.25, odds_source = 'api' WHERE id = ?")
      .bind(m)
      .run();
    const late = await match(2, nowPlus(600));
    await send("PUT", `/predictions/${m}`, { home: 1, away: 0 }, alice);
    await send("PUT", `/sessions/${sid}/x2/${m}`, undefined, alice);
    const v = await json(await api(`/sessions/${sid}/matchdays/2`, {}, alice));
    expect(v.matchday).toBe(2);
    expect(v.matches.map((x: { id: number }) => x.id)).toEqual([m, late]);
    const f = v.matches[0];
    expect(f.home).toEqual({ id: 1, name: "Equipe 1", shortName: "E1", crest: null });
    expect(f.odds).toEqual({ home: 1.55, draw: 3.4, away: 5.25, source: "api" });
    expect(f.potential).toEqual({ home: 16, draw: 34, away: 53 });
    expect(f.myX2).toBe(true);
    expect(v.matches[1].odds).toBeNull();
    expect(v.matches[1].potential).toBeNull();
    expect(v.matches[1].myPrediction).toBeNull();
    expect(v.x2Left).toBe(2);
    expect(f).not.toHaveProperty("myPoints");
    expect((await api(`/sessions/${sid}/matchdays/11`, {}, alice)).status).toBe(404);
    const outsider = await json(await send("POST", "/admin/users", { phone: "0633333333" }, admin));
    const tok = await loginPlayer("+33633333333", outsider.password);
    expect((await api(`/sessions/${sid}/matchdays/2`, {}, tok)).status).toBe(403);
  });
});
