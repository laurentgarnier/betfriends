import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ApiError, api, getToken, setToken } from "../src/lib/api";

const json = (status: number, body: unknown) =>
  new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

beforeEach(() => {
  localStorage.clear();
  vi.stubEnv("VITE_API_URL", "https://api.test");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it("ajoute le jeton et décode le JSON", async () => {
  setToken("t");
  const fetchMock = vi.fn().mockResolvedValue(json(200, { a: 1 }));
  vi.stubGlobal("fetch", fetchMock);
  await expect(api("GET", "/me")).resolves.toEqual({ a: 1 });
  const [url, init] = fetchMock.mock.calls[0]!;
  expect(url).toBe("https://api.test/me");
  expect(new Headers(init.headers).get("Authorization")).toBe("Bearer t");
});

it("envoie le corps en JSON", async () => {
  const fetchMock = vi.fn().mockResolvedValue(json(200, { ok: true }));
  vi.stubGlobal("fetch", fetchMock);
  await api("PUT", "/predictions/3", { home: 1, away: 2 });
  const [, init] = fetchMock.mock.calls[0]!;
  expect(init.method).toBe("PUT");
  expect(init.body).toBe('{"home":1,"away":2}');
  expect(new Headers(init.headers).get("Content-Type")).toBe("application/json");
});

it("keepalive est transmis à fetch seulement sur demande", async () => {
  const fetchMock = vi.fn().mockImplementation(async () => json(200, {}));
  vi.stubGlobal("fetch", fetchMock);
  await api("PUT", "/predictions/3", { home: 1, away: 2 }, { keepalive: true });
  await api("GET", "/me");
  expect(fetchMock.mock.calls[0]![1].keepalive).toBe(true);
  expect(fetchMock.mock.calls[1]![1].keepalive).toBeUndefined();
});

it("204 renvoie undefined", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status: 204 })));
  await expect(api("POST", "/auth/logout")).resolves.toBeUndefined();
});

it("transforme une erreur API en ApiError", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(json(409, { error: { code: "locked", message: "Le match a commencé" } })));
  const err = (await api("PUT", "/predictions/1", { home: 1, away: 1 }).catch((e: unknown) => e)) as ApiError;
  expect(err).toBeInstanceOf(ApiError);
  expect(err.status).toBe(409);
  expect(err.code).toBe("locked");
  expect(err.message).toBe("Le match a commencé");
});

it("401 vide le jeton et notifie la déconnexion", async () => {
  setToken("t");
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(json(401, { error: { code: "unauthorized", message: "Authentification requise" } })));
  const onLogout = vi.fn();
  window.addEventListener("bf:logout", onLogout);
  await expect(api("GET", "/me")).rejects.toMatchObject({ status: 401 });
  window.removeEventListener("bf:logout", onLogout);
  expect(getToken()).toBeNull();
  expect(onLogout).toHaveBeenCalledTimes(1);
});

it("erreur réseau → code network", async () => {
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));
  await expect(api("GET", "/me")).rejects.toMatchObject({ code: "network", status: 0 });
});

it("VITE_API_URL vide → ApiError config", async () => {
  vi.stubEnv("VITE_API_URL", "");
  const fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
  await expect(api("GET", "/me")).rejects.toMatchObject({ code: "config" });
  expect(fetchMock).not.toHaveBeenCalled();
});
