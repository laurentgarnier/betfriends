import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { api, createAdmin, loginAs, loginPlayer, nowPlus, seedMatch } from "./helpers";

const post = (path: string, body: unknown, token?: string) =>
  api(path, { method: "POST", body: JSON.stringify(body) }, token);
const patch = (path: string, body: unknown, token?: string) =>
  api(path, { method: "PATCH", body: JSON.stringify(body) }, token);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const json = async (r: Response): Promise<any> => r.json();

const SESSION = { name: "Les potes", competition_code: "FL1", start_matchday: 1, end_matchday: 10, stake: "Un resto" };

describe("admin", () => {
  let admin: string;
  beforeEach(async () => {
    for (const t of [
      "x2_uses", "match_points", "predictions", "matches", "session_members", "sessions", "competitions",
      "favorite_teams", "reset_requests", "auth_tokens", "teams", "users",
    ]) {
      await env.DB.prepare(`DELETE FROM ${t}`).run();
    }
    admin = await createAdmin();
  });

  async function newSession(token = admin, extra: object = {}) {
    const r = await post("/admin/sessions", { ...SESSION, ...extra }, token);
    expect(r.status).toBe(201);
    return (await json(r)).session;
  }

  it("un joueur ne peut pas appeler /admin/*", async () => {
    const u = await json(await post("/admin/users", { phone: "0611111111" }, admin));
    const player = await loginPlayer("+33611111111", u.password);
    expect((await post("/admin/users", { phone: "0622222222" }, player)).status).toBe(403);
    expect((await api("/admin/reset-requests", {}, player)).status).toBe(403);
    expect((await post("/admin/users", { phone: "0622222222" })).status).toBe(401);
  });

  it("création de session refusée pour une coupe ou des journées incohérentes", async () => {
    expect((await post("/admin/sessions", { ...SESSION, competition_code: "CL" }, admin)).status).toBe(400);
    expect((await post("/admin/sessions", { ...SESSION, start_matchday: 20, end_matchday: 10 }, admin)).status).toBe(400);
    expect((await post("/admin/sessions", { ...SESSION, start_matchday: 0 }, admin)).status).toBe(400);
    expect((await post("/admin/sessions", { ...SESSION, name: "  " }, admin)).status).toBe(400);
    expect((await post("/admin/sessions", { ...SESSION, x2_per_player: 11 }, admin)).status).toBe(400);
    const s = await newSession();
    expect(s.x2PerPlayer).toBe(3);
    expect(s.inviteCode).toHaveLength(10);
    expect(s.status).toBe("upcoming");
  });

  it("création de compte : mot de passe généré, doublon refusé, téléphone invalide", async () => {
    const r = await post("/admin/users", { phone: "06 11 22 33 44" }, admin);
    expect(r.status).toBe(201);
    const b = await json(r);
    expect(b.user.phone).toBe("+33611223344");
    expect(b.password).toHaveLength(8);
    expect((await post("/admin/users", { phone: "+33611223344" }, admin)).status).toBe(409);
    expect((await post("/admin/users", { phone: "abc" }, admin)).status).toBe(400);
    const r2 = await json(await post("/admin/users", { phone: "0699999999", password: "motdepasse" }, admin));
    expect(r2.password).toBe("motdepasse");
  });

  it("ajout d'un membre : nouveau compte avec mot de passe, puis compte existant rattaché sans mot de passe", async () => {
    const s1 = await newSession();
    const s2 = await newSession(admin, { name: "Autre" });
    const r1 = await post(`/admin/sessions/${s1.id}/members`, { phone: "0633333333" }, admin);
    expect(r1.status).toBe(201);
    const b1 = await json(r1);
    expect(b1.created).toBe(true);
    expect(b1.password).toHaveLength(8);
    const r2 = await post(`/admin/sessions/${s2.id}/members`, { phone: "+33633333333" }, admin);
    expect(r2.status).toBe(200);
    const b2 = await json(r2);
    expect(b2.created).toBe(false);
    expect("password" in b2).toBe(false);
    // déjà membre actif : idempotent
    const r3 = await post(`/admin/sessions/${s2.id}/members`, { phone: "+33633333333" }, admin);
    expect(r3.status).toBe(200);
    expect((await json(r3)).created).toBe(false);
  });

  it("retrait puis réintégration d'un membre ; /me reflète left", async () => {
    const s = await newSession();
    const b = await json(await post(`/admin/sessions/${s.id}/members`, { phone: "0644444444" }, admin));
    const tok = await loginPlayer("+33644444444", b.password);
    expect((await api(`/admin/sessions/${s.id}/members/${b.userId}`, { method: "DELETE" }, admin)).status).toBe(204);
    expect((await json(await api("/me", {}, tok))).sessions[0].left).toBe(true);
    expect((await api(`/sessions/${s.id}`, {}, tok)).status).toBe(403);
    const again = await post(`/admin/sessions/${s.id}/members`, { phone: "0644444444" }, admin);
    expect(again.status).toBe(200);
    expect((await json(await api("/me", {}, tok))).sessions[0].left).toBe(false);
    expect((await api(`/sessions/${s.id}`, {}, tok)).status).toBe(200);
    // /me indique aussi si la session est terminée (clôturée)
    expect((await json(await api("/me", {}, tok))).sessions[0].closed).toBe(false);
    await env.DB.prepare("UPDATE sessions SET closed_at = ? WHERE id = ?").bind(new Date().toISOString(), s.id).run();
    expect((await json(await api("/me", {}, tok))).sessions[0].closed).toBe(true);
  });

  it("le lien d'invitation ne donne pas accès à une session dont on n'est pas membre", async () => {
    const s = await newSession();
    const j = await api(`/join/${s.inviteCode}`);
    expect(j.status).toBe(200);
    expect(await json(j)).toEqual({ id: s.id, name: "Les potes", competitionCode: "FL1", stake: "Un resto" });
    expect((await api("/join/inconnu")).status).toBe(404);
    const u = await json(await post("/admin/users", { phone: "0655555555" }, admin));
    const tok = await loginPlayer("+33655555555", u.password);
    expect((await api(`/sessions/${s.id}`, {}, tok)).status).toBe(403);
    expect((await api("/sessions/9999", {}, tok)).status).toBe(404);
  });

  it("GET /sessions/:id : membre (x2Left, pas d'inviteCode) et admin (inviteCode)", async () => {
    const s = await newSession();
    const b = await json(await post(`/admin/sessions/${s.id}/members`, { phone: "0666666666" }, admin));
    const tok = await loginPlayer("+33666666666", b.password);
    const g = await json(await api(`/sessions/${s.id}`, {}, tok));
    expect(g.x2Left).toBe(3);
    expect(g.status).toBe("upcoming");
    expect(g.inviteCode).toBeUndefined();
    expect(g.nextMatchday).toBe(10);
    const ga = await json(await api(`/sessions/${s.id}`, {}, admin));
    expect(ga.inviteCode).toBe(s.inviteCode);
  });

  it("GET /sessions/:id : prochaine journée = journée du 1er match SCHEDULED/LIVE de la session, reportés ignorés", async () => {
    const s = await newSession(admin, { start_matchday: 2, end_matchday: 6 });
    const seed = (matchday: number, minutes: number, status: string) =>
      seedMatch({ competition: "FL1", season: s.season, matchday, kickoffUtc: nowPlus(minutes), home: 1, away: 2, status });
    await seed(1, 1000, "SCHEDULED"); // hors session
    await seed(2, -9000, "POSTPONED");
    await seed(3, -5000, "FINISHED");
    await seed(5, 2000, "SCHEDULED");
    await seed(4, 3000, "SCHEDULED");
    expect((await json(await api(`/sessions/${s.id}`, {}, admin))).nextMatchday).toBe(5);
    await env.DB.prepare("UPDATE matches SET status = 'FINISHED' WHERE status = 'SCHEDULED' AND matchday > 1").run();
    expect((await json(await api(`/sessions/${s.id}`, {}, admin))).nextMatchday).toBe(6);
  });

  it("listes admin : sessions, membres d'une session, utilisateurs", async () => {
    const s1 = await newSession();
    const s2 = await newSession(admin, { name: "Autre", start_matchday: 5, end_matchday: 6, x2_per_player: 1 });
    await env.DB.prepare("UPDATE sessions SET closed_at = ? WHERE id = ?").bind(nowPlus(-5), s2.id).run();
    await seedMatch({ competition: "FL1", season: s1.season, matchday: 1, kickoffUtc: nowPlus(-60), home: 1, away: 2, status: "LIVE" });
    const a = await json(await post(`/admin/sessions/${s1.id}/members`, { phone: "0611111111" }, admin));
    const b = await json(await post(`/admin/sessions/${s1.id}/members`, { phone: "0622222222" }, admin));
    await post(`/admin/sessions/${s2.id}/members`, { phone: "0611111111" }, admin);
    // b a changé son mot de passe ; a ne s'est jamais connecté ; b retiré de s1
    await env.DB.prepare("UPDATE users SET must_change_password = 0, pseudo = 'bob' WHERE id = ?").bind(b.userId).run();
    expect((await api(`/admin/sessions/${s1.id}/members/${b.userId}`, { method: "DELETE" }, admin)).status).toBe(204);

    const sessions = await json(await api("/admin/sessions", {}, admin));
    expect(sessions).toEqual([
      {
        id: s1.id, name: "Les potes", competitionCode: "FL1", season: s1.season, startMatchday: 1, endMatchday: 10, stake: "Un resto",
        x2PerPlayer: 3, status: "running", memberCount: 1, inviteCode: s1.inviteCode,
      },
      {
        id: s2.id, name: "Autre", competitionCode: "FL1", season: s2.season, startMatchday: 5, endMatchday: 6, stake: "Un resto",
        x2PerPlayer: 1, status: "closed", memberCount: 1, inviteCode: s2.inviteCode,
      },
    ]);

    const members = await json(await api(`/admin/sessions/${s1.id}/members`, {}, admin));
    expect(members).toHaveLength(2);
    expect(members[0]).toMatchObject({ userId: a.userId, phone: "+33611111111", pseudo: null, leftAt: null, neverLoggedIn: true });
    expect(members[1]).toMatchObject({ userId: b.userId, phone: "+33622222222", pseudo: "bob", neverLoggedIn: false });
    expect(members[1].leftAt).not.toBeNull();
    expect(typeof members[0].joinedAt).toBe("string");
    expect((await api("/admin/sessions/99999/members", {}, admin)).status).toBe(404);

    const users = await json(await api("/admin/users", {}, admin));
    expect(users.map((u: { phone: string }) => u.phone)).toEqual(["+33600000001", "+33611111111", "+33622222222"]);
    expect(users[0]).toMatchObject({ role: "admin", active: true, mustChangePassword: false, sessionCount: 0 });
    expect(users[1]).toMatchObject({ id: a.userId, phone: "+33611111111", pseudo: null, role: "player", active: true, mustChangePassword: true, sessionCount: 2 });
    expect(users[1].canInvite).toBe(true);
    expect(users[1].sessions.length).toBeGreaterThan(0);
    expect(users[2]).toMatchObject({ id: b.userId, pseudo: "bob", mustChangePassword: false, sessionCount: 0 });

    const player = await loginAs("+33622222222", b.password);
    for (const path of ["/admin/sessions", `/admin/sessions/${s1.id}/members`, "/admin/users"]) {
      expect((await api(path, {}, player)).status).toBe(403);
    }
  });

  it("modification de session : enjeu figé une fois la session commencée", async () => {
    const s = await newSession();
    const ok = await patch(`/admin/sessions/${s.id}`, { stake: "Une bière", x2_per_player: 2 }, admin);
    expect(ok.status).toBe(200);
    expect((await json(ok)).session.stake).toBe("Une bière");
    await seedMatch({ competition: "FL1", season: s.season, matchday: 3, kickoffUtc: nowPlus(-60), home: 1, away: 2, status: "LIVE" });
    const ko = await patch(`/admin/sessions/${s.id}`, { stake: "Autre" }, admin);
    expect(ko.status).toBe(409);
    expect((await json(ko)).error.code).toBe("session_started");
    expect((await patch(`/admin/sessions/${s.id}`, { name: "Renommée" }, admin)).status).toBe(200);
    const g = await json(await api(`/sessions/${s.id}`, {}, admin));
    expect(g.status).toBe("running");
    expect(g.name).toBe("Renommée");
  });

  it("réinitialisation : nouveau mot de passe, jetons révoqués, demande clôturée", async () => {
    const u = await json(await post("/admin/users", { phone: "0677777777" }, admin));
    const tok = await loginAs("+33677777777", u.password);
    await env.DB.prepare("INSERT INTO reset_requests (user_id, requested_at) VALUES (?, ?)").bind(u.user.id, nowPlus(0)).run();
    const list = await json(await api("/admin/reset-requests", {}, admin));
    expect(list.requests.length).toBeGreaterThan(0);
    expect(list.requests[0].phone).toBe("+33677777777");
    const r = await post(`/admin/users/${u.user.id}/reset-password`, {}, admin);
    expect(r.status).toBe(200);
    const { password } = await json(r);
    expect(password).toHaveLength(8);
    expect((await api("/me", {}, tok)).status).toBe(401);
    const tok2 = await loginAs("+33677777777", password);
    expect((await json(await api("/me", {}, tok2))).mustChangePassword).toBe(true);
    expect((await json(await api("/admin/reset-requests", {}, admin))).requests).toHaveLength(0);
  });

  it("désactivation : left_at renseigné partout et connexion refusée ; réactivation du compte seul", async () => {
    const s = await newSession();
    const b = await json(await post(`/admin/sessions/${s.id}/members`, { phone: "0688888888" }, admin));
    const tok = await loginAs("+33688888888", b.password);
    const r = await patch(`/admin/users/${b.userId}`, { active: false }, admin);
    expect(r.status).toBe(200);
    const m = await env.DB.prepare("SELECT left_at FROM session_members WHERE user_id = ?").bind(b.userId).first<{ left_at: string | null }>();
    expect(m!.left_at).not.toBeNull();
    expect((await api("/me", {}, tok)).status).toBe(401);
    expect((await post("/auth/login", { phone: "+33688888888", password: b.password })).status).toBe(401);
    expect((await patch(`/admin/users/${b.userId}`, { active: true }, admin)).status).toBe(200);
    const tok2 = await loginAs("+33688888888", b.password);
    expect((await json(await api("/me", {}, tok2))).sessions[0].left).toBe(true);
  });

  it("l'admin ne peut pas se désactiver lui-même", async () => {
    const me = await json(await api("/me", {}, admin));
    const r = await patch(`/admin/users/${me.id}`, { active: false }, admin);
    expect(r.status).toBe(409);
    expect((await json(r)).error.code).toBe("self_deactivation");
    expect((await api("/me", {}, admin)).status).toBe(200);
    expect((await patch(`/admin/users/${me.id}`, { active: true }, admin)).status).toBe(200);
  });
});
