import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { api, createAdmin, loginAs, nowPlus, seedMatch } from "./helpers";
import { createSession, json, pred, resetDb, score, send } from "./game";

describe("comptes des parieurs et sessions", () => {
  let admin: string;

  beforeEach(async () => {
    await resetDb();
    admin = await createAdmin();
  });

  const createUser = async (phone: string) => json(await send("POST", "/admin/users", { phone }, admin));

  it("invitation : le même mot de passe provisoire tant qu'il n'est pas changé, de nouveau après réinitialisation", async () => {
    const s = await createSession(admin, 1, 10, "Les potes");
    const u = await createUser("0611111111");
    expect(await json(await send("POST", `/admin/sessions/${s.id}/members`, { user_id: u.user.id }, admin))).toMatchObject({
      userId: u.user.id,
      created: false,
    });

    const inv = await json(await api(`/admin/users/${u.user.id}/invite`, {}, admin));
    expect(inv).toEqual({ phone: "+33611111111", password: u.password, sessions: [{ name: "Les potes", competitionCode: "FL1" }] });
    // pas stocké en clair
    const row = await env.DB.prepare("SELECT temp_password_enc FROM users WHERE id = ?").bind(u.user.id).first<{ temp_password_enc: string }>();
    expect(row!.temp_password_enc).not.toContain(u.password);
    expect((await json(await api("/admin/users", {}, admin))).find((x: { id: number }) => x.id === u.user.id).canInvite).toBe(true);

    // le joueur choisit son mot de passe : plus d'invitation possible
    const tok = await loginAs("+33611111111", u.password);
    expect((await send("PATCH", "/me", { password: "monMotDePasse1", current_password: u.password, pseudo: "alice" }, tok)).status).toBe(200);
    const r = await api(`/admin/users/${u.user.id}/invite`, {}, admin);
    expect(r.status).toBe(409);
    expect((await json(r)).error.code).toBe("password_changed");
    expect((await json(await api("/admin/users", {}, admin))).find((x: { id: number }) => x.id === u.user.id).canInvite).toBe(false);

    // réinitialisation : l'invitation redevient possible avec le nouveau mot de passe provisoire
    const reset = await json(await send("POST", `/admin/users/${u.user.id}/reset-password`, undefined, admin));
    expect((await json(await api(`/admin/users/${u.user.id}/invite`, {}, admin))).password).toBe(reset.password);
  });

  it("compte créé avant la conservation du mot de passe : invitation refusée tant qu'il n'est pas réinitialisé", async () => {
    const u = await createUser("0622222222");
    await env.DB.prepare("UPDATE users SET temp_password_enc = NULL WHERE id = ?").bind(u.user.id).run();
    const r = await api(`/admin/users/${u.user.id}/invite`, {}, admin);
    expect(r.status).toBe(409);
    expect((await json(r)).error.code).toBe("no_temp_password");
    expect((await api("/admin/users/99999/invite", {}, admin)).status).toBe(404);
  });

  it("ajout à une session par compte, avec points de départ ; compte désactivé refusé", async () => {
    const s = await createSession(admin);
    const u = await createUser("0611111111");
    expect((await send("POST", `/admin/sessions/${s.id}/members`, { user_id: u.user.id, initial_points: 152.456 }, admin)).status).toBe(200);
    const members = await json(await api(`/admin/sessions/${s.id}/members`, {}, admin));
    expect(members[0]).toMatchObject({ userId: u.user.id, initialPoints: 152.46 });
    expect((await send("POST", `/admin/sessions/${s.id}/members`, { user_id: u.user.id, initial_points: "x" }, admin)).status).toBe(400);
    expect((await send("POST", `/admin/sessions/${s.id}/members`, { user_id: 99999 }, admin)).status).toBe(404);
    expect((await send("POST", `/admin/sessions/${s.id}/members`, { user_id: "1" }, admin)).status).toBe(400);
    const v = await createUser("0633333333");
    await send("PATCH", `/admin/users/${v.user.id}`, { active: false }, admin);
    const r = await send("POST", `/admin/sessions/${s.id}/members`, { user_id: v.user.id }, admin);
    expect(r.status).toBe(409);
    expect((await json(r)).error.code).toBe("user_inactive");
  });

  it("effacer une session : membres, points et X2 partent ; comptes et pronos restent", async () => {
    const s = await createSession(admin);
    const other = await createSession(admin, 1, 10, "Les collègues");
    const u = await createUser("0611111111");
    await send("POST", `/admin/sessions/${s.id}/members`, { user_id: u.user.id }, admin);
    await send("POST", `/admin/sessions/${other.id}/members`, { user_id: u.user.id }, admin);
    const m = await seedMatch({ competition: "FL1", season: s.season, matchday: 1, kickoffUtc: nowPlus(-300), home: 1, away: 2 });
    await pred(u.user.id, m, 1, 0);
    await env.DB.prepare("UPDATE session_members SET joined_at = ? WHERE user_id = ?").bind(nowPlus(-100000), u.user.id).run();
    await score(admin, m, 1, 0);
    expect((await env.DB.prepare("SELECT COUNT(*) AS n FROM match_points WHERE session_id = ?").bind(s.id).first<{ n: number }>())!.n).toBe(1);

    expect((await send("DELETE", `/admin/sessions/${s.id}`, undefined, admin)).status).toBe(204);
    for (const [sql, n] of [
      ["SELECT COUNT(*) AS n FROM sessions WHERE id = ?", 0],
      ["SELECT COUNT(*) AS n FROM session_members WHERE session_id = ?", 0],
      ["SELECT COUNT(*) AS n FROM match_points WHERE session_id = ?", 0],
    ] as const) {
      expect((await env.DB.prepare(sql).bind(s.id).first<{ n: number }>())!.n).toBe(n);
    }
    // l'autre session, le compte et le prono restent
    expect((await env.DB.prepare("SELECT COUNT(*) AS n FROM match_points WHERE session_id = ?").bind(other.id).first<{ n: number }>())!.n).toBe(1);
    expect((await env.DB.prepare("SELECT COUNT(*) AS n FROM predictions WHERE user_id = ?").bind(u.user.id).first<{ n: number }>())!.n).toBe(1);
    expect((await env.DB.prepare("SELECT COUNT(*) AS n FROM users WHERE id = ?").bind(u.user.id).first<{ n: number }>())!.n).toBe(1);
    expect((await send("DELETE", `/admin/sessions/${s.id}`, undefined, admin)).status).toBe(404);
  });

  it("nom provisoire à la création, modifiable ; visible dans les listes admin", async () => {
    const s = await createSession(admin);
    const r = await send("POST", "/admin/users", { phone: "0644444444", label: "  Jean du foot  " }, admin);
    expect(r.status).toBe(201);
    const u = await json(r);
    expect(u.user.label).toBe("Jean du foot");
    await send("POST", `/admin/sessions/${s.id}/members`, { user_id: u.user.id }, admin);
    const list = await json(await api("/admin/users", {}, admin));
    expect(list.find((x: { id: number }) => x.id === u.user.id)).toMatchObject({ pseudo: null, label: "Jean du foot" });
    expect((await json(await api(`/admin/sessions/${s.id}/members`, {}, admin)))[0].label).toBe("Jean du foot");
    expect((await send("PATCH", `/admin/users/${u.user.id}`, { label: "Jean" }, admin)).status).toBe(200);
    expect((await json(await api("/admin/users", {}, admin))).find((x: { id: number }) => x.id === u.user.id).label).toBe("Jean");
    expect((await send("POST", "/admin/users", { phone: "0655555555", label: "x".repeat(31) }, admin)).status).toBe(400);
    // le joueur choisit toujours son pseudo à la première connexion
    const tok = await loginAs("+33644444444", u.password);
    expect((await json(await api("/me", {}, tok))).pseudo).toBeNull();
  });

  it("invitation envoyée : notée, puis effacée par une réinitialisation ; sans objet une fois connecté", async () => {
    const u = await createUser("0611111111");
    const find = async () => (await json(await api("/admin/users", {}, admin))).find((x: { id: number }) => x.id === u.user.id);
    expect((await find()).inviteSentAt).toBeNull();
    expect((await send("POST", `/admin/users/${u.user.id}/invite-sent`, undefined, admin)).status).toBe(204);
    expect(typeof (await find()).inviteSentAt).toBe("string");
    const reset = await json(await send("POST", `/admin/users/${u.user.id}/reset-password`, undefined, admin));
    expect((await find()).inviteSentAt).toBeNull();
    await send("POST", `/admin/users/${u.user.id}/invite-sent`, undefined, admin);
    const tok = await loginAs("+33611111111", reset.password);
    await send("PATCH", "/me", { password: "monMotDePasse1", current_password: reset.password, pseudo: "alice" }, tok);
    expect((await find()).inviteSentAt).toBeNull();
    expect((await send("POST", "/admin/users/99999/invite-sent", undefined, admin)).status).toBe(404);
  });
});
