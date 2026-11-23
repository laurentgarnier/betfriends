import { env, SELF } from "cloudflare:test";
import { it, expect } from "vitest";
import { api } from "./helpers";

it("GET /health répond ok", async () => {
  const r = await api("/health");
  expect(r.status).toBe(200);
  expect(await r.json()).toEqual({ ok: true });
});
it("CORS autorise l'origine configurée", async () => {
  const r = await SELF.fetch("https://api.test/health", { method: "OPTIONS", headers: { Origin: "https://example.github.io", "Access-Control-Request-Method": "PUT" } });
  expect(r.headers.get("access-control-allow-origin")).toBe("https://example.github.io");
});
it("route inconnue → 404 au format d'erreur", async () => {
  const r = await api("/nope");
  expect(r.status).toBe(404);
  expect(((await r.json()) as any).error.code).toBe("not_found");
});
it("le schéma est appliqué", async () => {
  const t = await env.DB.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='match_points'").first();
  expect(t).not.toBeNull();
});
