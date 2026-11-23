import { fireEvent, render, screen, waitFor, within } from "@testing-library/preact";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { App } from "../src/app";
import { setToken } from "../src/lib/api";
import type { Me, MeSession } from "../src/lib/types";

const S1: MeSession = { id: 1, name: "Les potes", competitionCode: "FL1", season: 2026, startMatchday: 1, endMatchday: 10, stake: "", left: false };
const baseMe = (over: Partial<Me> = {}): Me => ({
  id: 1,
  phone: "+33612345678",
  pseudo: "Zizou",
  role: "player",
  mustChangePassword: false,
  sessions: [S1],
  favorites: [],
  ...over,
});
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

type Handler = (body: any) => Response;
let handlers: Record<string, Handler>;
let calls: { key: string; body: any }[];
beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  calls = [];
  handlers = {};
  setToken("tok");
  vi.stubEnv("VITE_API_URL", "https://api.test");
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      const key = `${init.method} ${url.replace("https://api.test", "")}`;
      const body = init.body ? JSON.parse(init.body as string) : undefined;
      calls.push({ key, body });
      const h = handlers[key];
      return h ? h(body) : json(404, { error: { code: "not_found", message: "x" } });
    }),
  );
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  location.hash = "";
});

function open(me: Me) {
  handlers["GET /me"] = () => json(200, me);
  handlers["GET /sessions/1/ranking"] = () =>
    json(200, { rows: [{ rank: 3, userId: 1, pseudo: "Zizou", total: 10, exacts: 1, outcomes: 2, left: false, evolution: 0 }], provisional: false, lanterne: null });
  location.hash = "#/profile";
  return render(<App />);
}

it("affiche les sessions avec le rang", async () => {
  open(baseMe());
  await screen.findByText("Les potes", { selector: ".row-title" }); // l'en-tête affiche aussi le nom
  await screen.findByText("3e");
  expect(screen.getByText(/J1 → J10/)).toBeTruthy();
});

it("modifier le pseudo appelle PATCH /me", async () => {
  handlers["PATCH /me"] = (b) => json(200, baseMe({ pseudo: b.pseudo }));
  open(baseMe());
  const input = (await screen.findByLabelText("Pseudo")) as HTMLInputElement;
  fireEvent.input(input, { target: { value: "Zidane" } });
  fireEvent.click(screen.getByRole("button", { name: "Enregistrer le pseudo" }));
  await waitFor(() => expect(calls.find((c) => c.key === "PATCH /me")?.body).toEqual({ pseudo: "Zidane" }));
});

it("changer le mot de passe : mauvais ancien mot de passe", async () => {
  handlers["PATCH /me"] = () => json(403, { error: { code: "forbidden", message: "x" } });
  open(baseMe());
  fireEvent.input(await screen.findByLabelText("Mot de passe actuel"), { target: { value: "old" } });
  fireEvent.input(screen.getByLabelText("Nouveau mot de passe"), { target: { value: "newpass123" } });
  fireEvent.click(screen.getByRole("button", { name: "Changer le mot de passe" }));
  await screen.findByText("Mot de passe actuel incorrect");
  expect(calls.find((c) => c.key === "PATCH /me")?.body).toEqual({ password: "newpass123", current_password: "old" });
});

it("choisir un club suivi appelle PUT /me/favorites", async () => {
  handlers["GET /competitions/FL1/standings"] = () =>
    json(200, { updatedAt: null, table: [{ position: 1, team: { id: 9, name: "PSG", shortName: "PSG", crest: null }, points: 1, playedGames: 1, goalDifference: 0, won: 0, draw: 0, lost: 0, form: [] }] });
  handlers["PUT /me/favorites/FL1"] = () => json(200, baseMe({ favorites: [{ competitionCode: "FL1", teamId: 9 }] }));
  open(baseMe());
  fireEvent.click(await screen.findByRole("button", { name: /Ligue 1.*Choisir/ }));
  fireEvent.click(await screen.findByRole("button", { name: "PSG" }));
  await waitFor(() => expect(calls.find((c) => c.key === "PUT /me/favorites/FL1")?.body).toEqual({ team_id: 9 }));
});

it("ne plus suivre de club envoie { team_id: null }", async () => {
  handlers["GET /competitions/FL1/standings"] = () =>
    json(200, { updatedAt: null, table: [{ position: 1, team: { id: 9, name: "PSG", shortName: "PSG", crest: null }, points: 1, playedGames: 1, goalDifference: 0, won: 0, draw: 0, lost: 0, form: [] }] });
  handlers["PUT /me/favorites/FL1"] = () => json(200, baseMe());
  open(baseMe({ favorites: [{ competitionCode: "FL1", teamId: 9 }] }));
  fireEvent.click(await screen.findByRole("button", { name: /Ligue 1.*PSG/ }));
  fireEvent.click(await screen.findByRole("button", { name: "Ne plus suivre de club" }));
  await waitFor(() => expect(calls.find((c) => c.key === "PUT /me/favorites/FL1")?.body).toEqual({ team_id: null }));
});

it("pas d'onglet Admin pour un joueur", async () => {
  open(baseMe());
  await screen.findByText("Les potes", { selector: ".row-title" }); // l'en-tête affiche aussi le nom
  expect(screen.queryByRole("link", { name: /Admin/ })).toBeNull();
});

it("onglet Admin en fin de barre, avec pastille, pour l'admin", async () => {
  handlers["GET /admin/reset-requests"] = () => json(200, { requests: [{ id: 1 }, { id: 2 }] });
  open(baseMe({ role: "admin" }));
  const nav = await screen.findByRole("navigation", { name: "Navigation principale" });
  const links = within(nav).getAllByRole("link");
  expect(links[links.length - 1].getAttribute("href")).toBe("#/admin");
  await within(nav).findByLabelText("2 demandes");
  expect(screen.queryByText("Espace admin")).toBeNull();
});

it("se déconnecter ramène à la connexion", async () => {
  handlers["POST /auth/logout"] = () => json(204, undefined) as Response;
  open(baseMe());
  fireEvent.click(await screen.findByRole("button", { name: "Se déconnecter" }));
  await waitFor(() => expect(location.hash).toBe("#/login"));
});

it("rubrique Appli : ouvre l'aide à l'installation ; masquée quand l'appli est installée", async () => {
  const { unmount } = open(baseMe());
  fireEvent.click(await screen.findByRole("button", { name: /Installer l'appli sur ce téléphone/ }));
  expect(await screen.findByText("L'appli s'installe sur ton téléphone")).toBeTruthy(); // ordinateur (jsdom)
  unmount();
  vi.stubGlobal("matchMedia", (q: string) => ({ matches: q.includes("standalone"), media: q, addEventListener() {}, removeEventListener() {} }));
  open(baseMe());
  await screen.findByText("Mes sessions");
  expect(screen.queryByRole("button", { name: /Installer l'appli/ })).toBeNull();
});
