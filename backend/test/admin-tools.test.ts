import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { api, createAdmin } from "./helpers";
import { createSession, json, resetDb, send } from "./game";

describe("outils admin", () => {
  let admin: string;
  beforeEach(async () => {
    await resetDb();
    admin = await createAdmin();
  });

  it("exige un admin", async () => {
    expect((await api("/admin/sync-log")).status).toBe(401);
    expect((await api("/admin/export/users.csv")).status).toBe(401);
  });

  it("export users.csv sans hash ni sel", async () => {
    const r = await api("/admin/export/users.csv", {}, admin);
    expect(r.status).toBe(200);
    expect(r.headers.get("Content-Type")).toBe("text/csv; charset=utf-8");
    const text = await r.text();
    expect(text.split("\r\n")[0]!.split(",")).toContain("phone");
    expect(text).not.toContain("password_hash");
    expect(text).not.toContain("password_salt");
    expect(text).toContain("+33600000001");
  });

  it("export : échappement RFC 4180, null vide, table inconnue 404", async () => {
    await createSession(admin, 1, 10, 'Les "potes", ok\nligne 2');
    const text = await (await api("/admin/export/sessions.csv", {}, admin)).text();
    expect(text).toContain('"Les ""potes"", ok\nligne 2"');
    expect(text.split("\r\n")[0]).toContain("closed_at");
    expect((await api("/admin/export/auth_tokens.csv", {}, admin)).status).toBe(404);
    // propriétés héritées d'Object.prototype : inconnues aussi
    for (const f of ["constructor.csv", "__proto__.csv", "__define_getter__.csv", "valueOf.csv"]) {
      expect((await api(`/admin/export/${f}`, {}, admin)).status).toBe(404);
    }
    expect((await api("/admin/export/predictions.csv", {}, admin)).status).toBe(200);
  });

  it("export : injection de formule neutralisée, nombres négatifs inchangés", async () => {
    const s = await createSession(admin, 1, 10, "=1+1");
    await env.DB.prepare("UPDATE users SET pseudo = ? WHERE role = 'admin'").bind('=HYPERLINK("x")').run();
    await env.DB.prepare("UPDATE users SET failed_logins = -3 WHERE role = 'admin'").run();
    const users = await (await api("/admin/export/users.csv", {}, admin)).text();
    expect(users).toContain(`"'=HYPERLINK(""x"")"`);
    expect(users).toContain(",-3,");
    const sessions = await (await api("/admin/export/sessions.csv", {}, admin)).text();
    expect(sessions).toContain("'=1+1");
    expect(s.id).toBeGreaterThan(0);
  });

  it("sync-log : plus récent d'abord, limite validée", async () => {
    await env.DB.prepare("INSERT INTO sync_log (job, started_at, ok, detail) VALUES ('a', 't1', 1, NULL), ('b', 't2', 0, 'oups')").run();
    const body = await json(await api("/admin/sync-log", {}, admin));
    expect(body.entries[0]).toMatchObject({ job: "b", startedAt: "t2", ok: false, detail: "oups" });
    expect(body.entries[1]).toMatchObject({ job: "a", ok: true, detail: null });
    expect((await json(await api("/admin/sync-log?limit=1", {}, admin))).entries).toHaveLength(1);
    for (const bad of ["0", "abc", "-1", "1.5"]) expect((await api(`/admin/sync-log?limit=${bad}`, {}, admin)).status).toBe(400);
    expect((await api("/admin/sync-log?limit=9999", {}, admin)).status).toBe(200);
  });

  it("DELETE /admin/sync-log vide le journal", async () => {
    await env.DB.prepare("INSERT INTO sync_log (job, started_at, ok, detail) VALUES ('a', 't1', 1, NULL), ('odds', 't2', 0, 'club inconnu: Foo')").run();
    expect((await send("DELETE", "/admin/sync-log", undefined)).status).toBe(401);
    expect(await json(await send("DELETE", "/admin/sync-log", undefined, admin))).toEqual({ deleted: 2 });
    expect((await json(await api("/admin/sync-log", {}, admin))).entries).toEqual([]);
  });

  it("POST /admin/sync/:job : job inconnu 400, live 200", async () => {
    expect((await send("POST", "/admin/sync/nope", undefined, admin)).status).toBe(400);
    const r = await send("POST", "/admin/sync/live", undefined, admin);
    expect(r.status).toBe(200);
    expect(await json(r)).toMatchObject({ job: "live", results: { called: false } });
  });

  it("POST /admin/sync/referentiel importe la saison entière (sans fenêtre de dates)", async () => {
    await createSession(admin, 1, 17);
    const urls: string[] = [];
    const previous = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      urls.push(url);
      return Response.json(url.includes("/standings") ? { standings: [] } : { matches: [] });
    }) as typeof fetch;
    try {
      const r = await send("POST", "/admin/sync/referentiel", undefined, admin);
      expect(r.status).toBe(200);
    } finally {
      globalThis.fetch = previous;
    }
    const matchesCall = urls.find((u) => u.includes("/competitions/FL1/matches"));
    expect(matchesCall).toBeDefined();
    expect(matchesCall).not.toContain("dateFrom");
    expect(matchesCall).not.toContain("dateTo");
  });

  it("POST /admin/sync/standings sans compétition active : résultats vides", async () => {
    const r = await send("POST", "/admin/sync/standings", undefined, admin);
    expect(await json(r)).toEqual({ job: "standings", results: [] });
  });
});
