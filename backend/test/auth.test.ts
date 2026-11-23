import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { hashPassword } from "../src/lib/crypto";
import { api, createAdmin, loginAs } from "./helpers";

const post = (path: string, body: unknown, token?: string) =>
  api(path, { method: "POST", body: JSON.stringify(body) }, token);
const patch = (path: string, body: unknown, token?: string) =>
  api(path, { method: "PATCH", body: JSON.stringify(body) }, token);

async function mkUser(phone: string, password: string, mustChange = 1) {
  const h = await hashPassword(password);
  await env.DB.prepare(
    "INSERT INTO users (phone, password_hash, password_salt, must_change_password, role, created_at) VALUES (?, ?, ?, ?, 'player', ?)",
  )
    .bind(phone, h, h.split("$")[2], mustChange, new Date().toISOString())
    .run();
}

describe("auth", () => {
  beforeEach(async () => {
    for (const t of ["favorite_teams", "reset_requests", "auth_tokens", "teams", "users"]) {
      await env.DB.prepare(`DELETE FROM ${t}`).run();
    }
  });

  it("bootstrap crée le premier admin une seule fois", async () => {
    const body = JSON.stringify({ phone: "06 11 22 33 44", password: "adminpass" });
    expect((await api("/admin/bootstrap", { method: "POST", body, headers: { "X-Bootstrap-Secret": "nope" } })).status).toBe(403);
    expect((await api("/admin/bootstrap", { method: "POST", body, headers: { "X-Bootstrap-Secret": "boot" } })).status).toBe(201);
    expect((await api("/admin/bootstrap", { method: "POST", body, headers: { "X-Bootstrap-Secret": "boot" } })).status).toBe(409);
  });

  it("connexion avec un format de numéro différent de la création", async () => {
    await api("/admin/bootstrap", {
      method: "POST",
      body: JSON.stringify({ phone: "06 11 22 33 44", password: "adminpass" }),
      headers: { "X-Bootstrap-Secret": "boot" },
    });
    const res = await post("/auth/login", { phone: "+33611223344", password: "adminpass" });
    expect(res.status).toBe(200);
    const j = (await res.json()) as any;
    expect(j.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(j.user.role).toBe("admin");
    expect(j.user.sessions).toEqual([]);
    expect(JSON.stringify(j)).not.toContain("pbkdf2");
  });

  it("identifiants inconnus ou numéro invalide → 401", async () => {
    expect((await post("/auth/login", { phone: "+33699999999", password: "xxxxxxxx" })).status).toBe(401);
    expect((await post("/auth/login", { phone: "abc", password: "xxxxxxxx" })).status).toBe(401);
  });

  it("5 échecs → 423, même avec le bon mot de passe", async () => {
    await createAdmin();
    for (let i = 0; i < 5; i++) {
      expect((await post("/auth/login", { phone: "+33600000001", password: "mauvais" + i })).status).toBe(401);
    }
    const res = await post("/auth/login", { phone: "+33600000001", password: "adminpass" });
    expect(res.status).toBe(423);
    expect(((await res.json()) as any).error.code).toBe("locked");
  });

  it("verrou expiré : le bon mot de passe passe et le compteur repart de zéro", async () => {
    await createAdmin();
    for (let i = 0; i < 5; i++) await post("/auth/login", { phone: "+33600000001", password: "mauvais" });
    await env.DB.prepare("UPDATE users SET locked_until = ?").bind(new Date(Date.now() - 1000).toISOString()).run();
    expect((await post("/auth/login", { phone: "+33600000001", password: "adminpass" })).status).toBe(200);
    const u = await env.DB.prepare("SELECT failed_logins FROM users").first<{ failed_logins: number }>();
    expect(u!.failed_logins).toBe(0);
    // le compteur repart bien de zéro : 4 échecs ne verrouillent pas
    for (let i = 0; i < 4; i++) await post("/auth/login", { phone: "+33600000001", password: "mauvais" });
    expect((await post("/auth/login", { phone: "+33600000001", password: "adminpass" })).status).toBe(200);
  });

  it("échecs parallèles : le verrouillage tient", async () => {
    await createAdmin();
    await Promise.all(
      Array.from({ length: 6 }, () => post("/auth/login", { phone: "+33600000001", password: "mauvais" })),
    );
    expect((await post("/auth/login", { phone: "+33600000001", password: "adminpass" })).status).toBe(423);
  });

  it("jeton invalide → 401 ; logout révoque le jeton", async () => {
    const t = await createAdmin();
    expect((await api("/me", {}, "bogus")).status).toBe(401);
    expect((await api("/me")).status).toBe(401);
    expect((await api("/me", {}, t)).status).toBe(200);
    expect((await api("/auth/logout", { method: "POST" }, t)).status).toBe(204);
    expect((await api("/me", {}, t)).status).toBe(401);
  });

  it("compte désactivé → 401", async () => {
    const t = await createAdmin();
    await env.DB.prepare("UPDATE users SET active = 0").run();
    expect((await api("/me", {}, t)).status).toBe(401);
  });

  it("prolongation glissante du jeton", async () => {
    const t = await createAdmin();
    const old = new Date(Date.now() - 2 * 86400000).toISOString();
    await env.DB.prepare("UPDATE auth_tokens SET last_used_at = ?, expires_at = ?")
      .bind(old, new Date(Date.now() + 86400000).toISOString())
      .run();
    await api("/me", {}, t);
    const row = await env.DB.prepare("SELECT last_used_at, expires_at FROM auth_tokens").first<{
      last_used_at: string;
      expires_at: string;
    }>();
    expect(row!.last_used_at > old).toBe(true);
    expect(Date.parse(row!.expires_at) - Date.now()).toBeGreaterThan(179 * 86400000);
  });

  it("premier changement de mot de passe sans l'ancien, ensuite l'ancien est exigé", async () => {
    await mkUser("+33612345678", "provisoire");
    const t = await loginAs("+33612345678", "provisoire");
    expect(((await (await api("/me", {}, t)).json()) as any).mustChangePassword).toBe(true);
    const r1 = await patch("/me", { password: "nouveaupass" }, t);
    expect(r1.status).toBe(200);
    expect(((await r1.json()) as any).mustChangePassword).toBe(false);
    expect((await patch("/me", { password: "autrepass" }, t)).status).toBe(400);
    expect((await patch("/me", { password: "autrepass", current_password: "faux" }, t)).status).toBe(403);
    expect((await patch("/me", { password: "autrepass", current_password: "nouveaupass" }, t)).status).toBe(200);
    await loginAs("+33612345678", "autrepass");
  });

  it("mot de passe provisoire : seuls GET /me, PATCH /me et la déconnexion sont permis", async () => {
    await mkUser("+33612345678", "provisoire");
    const t = await loginAs("+33612345678", "provisoire");
    for (const [method, path] of [["GET", "/me/stats"], ["GET", "/live"], ["GET", "/sessions/1"], ["PUT", "/me/favorites/FL1"], ["GET", "/competitions/FL1/matches"]]) {
      const r = await api(path, { method, ...(method === "PUT" ? { body: JSON.stringify({ team_id: null }) } : {}) }, t);
      expect(r.status).toBe(403);
      expect(((await r.json()) as any).error.code).toBe("must_change_password");
    }
    expect((await api("/me", {}, t)).status).toBe(200);
    expect((await patch("/me", { password: "nouveaupass" }, t)).status).toBe(200);
    expect((await api("/me/stats", {}, t)).status).toBe(200);
    // déconnexion permise avec un mot de passe provisoire
    await env.DB.prepare("UPDATE users SET must_change_password = 1").run();
    expect((await post("/auth/logout", {}, t)).status).toBe(204);
    expect((await api("/me", {}, t)).status).toBe(401);
  });

  it("mot de passe < 8 caractères → 400 ; pseudo déjà pris → 409 ; pseudo invalide → 400", async () => {
    await mkUser("+33612345678", "provisoire");
    await mkUser("+33612345679", "provisoire");
    const a = await loginAs("+33612345678", "provisoire");
    const b = await loginAs("+33612345679", "provisoire");
    expect((await patch("/me", { password: "court" }, a)).status).toBe(400);
    expect((await patch("/me", { pseudo: "x" }, a)).status).toBe(400);
    const ok = await patch("/me", { pseudo: "  Zizou " }, a);
    expect(ok.status).toBe(200);
    expect(((await ok.json()) as any).pseudo).toBe("Zizou");
    const dup = await patch("/me", { pseudo: "Zizou" }, b);
    expect(dup.status).toBe(409);
    expect(((await dup.json()) as any).error.code).toBe("pseudo_taken");
  });

  it("reset-request répond 204 même pour un numéro inconnu, et 4e demande en 24 h non enregistrée", async () => {
    await mkUser("+33612345678", "provisoire");
    expect((await post("/auth/reset-request", { phone: "+33699999999" })).status).toBe(204);
    for (let i = 0; i < 4; i++) {
      expect((await post("/auth/reset-request", { phone: "06 12 34 56 78" })).status).toBe(204);
    }
    const r = await env.DB.prepare("SELECT COUNT(*) AS n FROM reset_requests").first<{ n: number }>();
    expect(r!.n).toBe(3);
  });

  it("club suivi : un par compétition", async () => {
    await env.DB.prepare("INSERT INTO teams (id, name) VALUES (1, 'PSG'), (2, 'OM')").run();
    const t = await createAdmin();
    const put = (b: unknown) => api("/me/favorites/FL1", { method: "PUT", body: JSON.stringify(b) }, t);
    expect((await put({ team_id: 999 })).status).toBe(400);
    await put({ team_id: 1 });
    const r = await put({ team_id: 2 });
    expect(((await r.json()) as any).favorites).toEqual([{ competitionCode: "FL1", teamId: 2 }]);
    const r2 = await put({ team_id: null });
    expect(((await r2.json()) as any).favorites).toEqual([]);
  });
});
