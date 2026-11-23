import { act, render, screen, waitFor } from "@testing-library/preact";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { AuthProvider, useAuth } from "../src/lib/auth";
import { getToken, setToken } from "../src/lib/api";
import type { Me } from "../src/lib/types";

const ME: Me = {
  id: 1,
  phone: "+33612345678",
  pseudo: "Zizou",
  role: "player",
  mustChangePassword: false,
  sessions: [],
  favorites: [],
};
const json = (status: number, body: unknown) =>
  new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

let ctx: ReturnType<typeof useAuth>;
function Probe() {
  ctx = useAuth();
  return <div>{ctx.loading ? "chargement" : ctx.me ? `connecté ${ctx.me.pseudo}` : "déconnecté"}</div>;
}

beforeEach(() => {
  localStorage.clear();
  vi.stubEnv("VITE_API_URL", "https://api.test");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it("login stocke le jeton et charge le profil", async () => {
  const fetchMock = vi.fn().mockResolvedValue(json(200, { token: "tok", user: ME }));
  vi.stubGlobal("fetch", fetchMock);
  render(<AuthProvider><Probe /></AuthProvider>);
  await screen.findByText("déconnecté");
  await act(async () => {
    await ctx.login("0612345678", "secret123");
  });
  expect(getToken()).toBe("tok");
  expect(screen.getByText("connecté Zizou")).toBeTruthy();
  expect(JSON.parse(fetchMock.mock.calls[0]![1].body)).toEqual({ phone: "0612345678", password: "secret123" });
});

it("au démarrage avec un jeton, charge GET /me", async () => {
  setToken("t");
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(json(200, ME)));
  render(<AuthProvider><Probe /></AuthProvider>);
  expect(screen.getByText("chargement")).toBeTruthy();
  await screen.findByText("connecté Zizou");
});

it("un 401 déconnecte", async () => {
  setToken("t");
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(json(401, { error: { code: "unauthorized", message: "x" } })));
  render(<AuthProvider><Probe /></AuthProvider>);
  await screen.findByText("déconnecté");
  expect(getToken()).toBeNull();
});

it("le cache API est vidé à la connexion", async () => {
  const del = vi.fn(async () => true);
  vi.stubGlobal("caches", { delete: del });
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(json(200, { token: "tok", user: ME })));
  render(<AuthProvider><Probe /></AuthProvider>);
  await screen.findByText("déconnecté");
  await act(async () => {
    await ctx.login("0612345678", "secret123");
  });
  expect(del).toHaveBeenCalledWith("api");
});

it("le cache API est vidé sur un 401", async () => {
  const del = vi.fn(async () => true);
  vi.stubGlobal("caches", { delete: del });
  setToken("t");
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(json(401, { error: { code: "unauthorized", message: "x" } })));
  render(<AuthProvider><Probe /></AuthProvider>);
  await screen.findByText("déconnecté");
  await waitFor(() => expect(del).toHaveBeenCalledWith("api"));
});

it("le cache API est vidé à la déconnexion", async () => {
  const del = vi.fn(async () => true);
  vi.stubGlobal("caches", { delete: del });
  setToken("t");
  const fetchMock = vi.fn().mockResolvedValueOnce(json(200, ME)).mockResolvedValueOnce(new Response(null, { status: 204 }));
  vi.stubGlobal("fetch", fetchMock);
  render(<AuthProvider><Probe /></AuthProvider>);
  await screen.findByText("connecté Zizou");
  await act(async () => {
    await ctx.logout();
  });
  expect(del).toHaveBeenCalledWith("api");
});

it("logout efface le jeton et le profil", async () => {
  setToken("t");
  const fetchMock = vi.fn().mockResolvedValueOnce(json(200, ME)).mockResolvedValueOnce(new Response(null, { status: 204 }));
  vi.stubGlobal("fetch", fetchMock);
  render(<AuthProvider><Probe /></AuthProvider>);
  await screen.findByText("connecté Zizou");
  await act(async () => {
    await ctx.logout();
  });
  await waitFor(() => expect(screen.getByText("déconnecté")).toBeTruthy());
  expect(getToken()).toBeNull();
});
