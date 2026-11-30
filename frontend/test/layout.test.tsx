import { fireEvent, render, screen, waitFor } from "@testing-library/preact";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { App } from "../src/app";
import { setToken } from "../src/lib/api";
import type { Me, MeSession } from "../src/lib/types";

const S1: MeSession = { id: 1, name: "Les potes", competitionCode: "FL1", season: 2026, startMatchday: 1, endMatchday: 10, stake: "", left: false };
const S2: MeSession = { id: 2, name: "Bureau", competitionCode: "PL", season: 2026, startMatchday: 3, endMatchday: 8, stake: "", left: false };
const S3: MeSession = { ...S2, id: 3, name: "Ancienne", left: true };
const meWith = (sessions: MeSession[]): Me => ({
  id: 1,
  phone: "+33612345678",
  pseudo: "Zizou",
  role: "player",
  mustChangePassword: false,
  sessions,
  favorites: [],
});
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

let handlers: Record<string, () => Response>;
beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  handlers = {};
  setToken("tok");
  vi.stubEnv("VITE_API_URL", "https://api.test");
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      const h = handlers[`${init.method} ${url.replace("https://api.test", "")}`];
      return h ? h() : json(404, { error: { code: "not_found", message: "x" } });
    }),
  );
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  location.hash = "";
});

function open(sessions: MeSession[], hash = "#/pronos") {
  handlers["GET /me"] = () => json(200, meWith(sessions));
  location.hash = hash;
  return render(<App />);
}

it("sélecteur masqué avec une seule session", async () => {
  open([S1]);
  await screen.findByText("Les potes", { selector: ".session-label" });
  expect(screen.getByText("Ligue 1", { selector: ".session-comp" })).toBeTruthy();
  expect(screen.queryByText("▾", { exact: false })).toBeNull();
  expect(screen.getByRole("button", { name: "Profil" }).textContent).toBe("ZI"); // initiales du pseudo
});

it("sélecteur visible avec deux sessions ; le choix est persisté", async () => {
  localStorage.setItem("bf.session", "1");
  open([S1, S2, S3]);
  fireEvent.click(await screen.findByText("Les potes", { selector: ".session-label" }));
  expect(screen.getByText("▾")).toBeTruthy();
  expect(screen.queryByText("PL · Ancienne")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "PL · Bureau" }));
  await screen.findByText("Bureau", { selector: ".session-label" });
  expect(localStorage.getItem("bf.session")).toBe("2");
  expect(screen.getByText("PL")).toBeTruthy(); // onglet « Ligue » = nom court
});

const DONE: MeSession = { ...S1, id: 4, name: "Saison passée", closed: true };

it("Pronos : seules les sessions en cours sont proposées ; le volet s'ouvre au-dessus de la barre d'onglets", async () => {
  localStorage.setItem("bf.session", "1");
  open([S1, S2, S3, DONE]);
  fireEvent.click(await screen.findByText("Les potes", { selector: ".session-label" }));
  const sheet = await screen.findByRole("dialog");
  expect(sheet.closest(".app-header")).toBeNull(); // rendu dans <body>, hors de l'en-tête
  expect(screen.getByRole("button", { name: "PL · Bureau" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: /Saison passée/ })).toBeNull();
  expect(screen.queryByRole("button", { name: /Ancienne/ })).toBeNull();
});

it("Classement et Stats : les sessions terminées sont aussi proposées, marquées « terminée »", async () => {
  localStorage.setItem("bf.session", "1");
  open([S1, S2, S3, DONE], "#/ranking");
  fireEvent.click(await screen.findByText("Les potes", { selector: ".session-label" }));
  fireEvent.click(await screen.findByRole("button", { name: /Saison passée/ }));
  await screen.findByText("Saison passée", { selector: ".session-label" });
  expect(screen.getByText(/terminée/, { selector: ".session-comp" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: /Ancienne/ })).toBeNull(); // quittée : jamais proposée
});

it("session terminée choisie au Classement : les Pronos repassent sur la plus récente en cours", async () => {
  localStorage.setItem("bf.session", "4");
  open([S1, S2, DONE], "#/pronos");
  await screen.findByText("Bureau", { selector: ".session-label" });
});

it("sans choix persisté : la session la plus récente (id le plus grand)", async () => {
  open([S1, S2]);
  await screen.findByText("Bureau", { selector: ".session-label" });
});

it("reprend la session persistée", async () => {
  localStorage.setItem("bf.session", "1");
  open([S1, S2]);
  await screen.findByText("Les potes", { selector: ".session-label" });
});

it("utilise le code d'invitation mémorisé", async () => {
  localStorage.setItem("bf.session", "2");
  sessionStorage.setItem("bf.join", "ABC");
  handlers["GET /join/ABC"] = () => json(200, { id: 1, name: "Les potes", competitionCode: "FL1", stake: "" });
  open([S1, S2]);
  await screen.findByText("Les potes", { selector: ".session-label" });
  expect(sessionStorage.getItem("bf.join")).toBeNull();
});

// même nom et même compétition qu'une session plus ancienne (saison suivante, par exemple)
const S4: MeSession = { ...S1, id: 4, season: 2027 };

it("invitation : la session est retrouvée par son id, pas par son nom", async () => {
  localStorage.setItem("bf.session", "2");
  sessionStorage.setItem("bf.join", "ABC");
  handlers["GET /join/ABC"] = () => json(200, { id: 1, name: "Les potes", competitionCode: "FL1", stake: "" });
  open([S1, S2, S4]);
  await waitFor(() => expect(localStorage.getItem("bf.session")).toBe("1"));
});

it("invitation sans id (ancienne API) : la plus récente des sessions de même nom", async () => {
  localStorage.setItem("bf.session", "2");
  sessionStorage.setItem("bf.join", "ABC");
  handlers["GET /join/ABC"] = () => json(200, { name: "Les potes", competitionCode: "FL1", stake: "" });
  open([S1, S2, S4]);
  await waitFor(() => expect(localStorage.getItem("bf.session")).toBe("4"));
});

it("sans session, affiche l'état vide", async () => {
  open([S3]);
  await screen.findByText("Tu ne fais partie d'aucune session en cours");
});

it("l'onglet actif est mis en évidence", async () => {
  open([S1], "#/ranking");
  const tab = await screen.findByRole("link", { name: /Classement/ });
  expect(tab.getAttribute("aria-current")).toBe("page");
  expect(tab.className).toContain("active");
  expect(screen.getByRole("link", { name: /Pronos/ }).className).not.toContain("active");
});

const label = (t: string) => screen.findByText(t, { selector: ".session-label" });

it("l'invitation l'emporte sur la session persistée et est persistée", async () => {
  localStorage.setItem("bf.session", "1");
  sessionStorage.setItem("bf.join", "ABC");
  handlers["GET /join/ABC"] = () => json(200, { id: 2, name: "Bureau", competitionCode: "PL", stake: "" });
  open([S1, S2]);
  await label("Bureau");
  expect(localStorage.getItem("bf.session")).toBe("2");
  expect(sessionStorage.getItem("bf.join")).toBeNull();
});

it("invitation en échec : la session persistée reste, le code est retiré", async () => {
  localStorage.setItem("bf.session", "2");
  sessionStorage.setItem("bf.join", "BAD");
  open([S1, S2]);
  await label("Bureau");
  await waitFor(() => expect(sessionStorage.getItem("bf.join")).toBeNull());
  expect(localStorage.getItem("bf.session")).toBe("2");
});

it("invitation sans session correspondante : retombe sur la plus récente", async () => {
  sessionStorage.setItem("bf.join", "ABC");
  handlers["GET /join/ABC"] = () => json(200, { id: 9, name: "Inconnue", competitionCode: "SA", stake: "" });
  open([S1, S2]);
  await label("Bureau");
  await waitFor(() => expect(sessionStorage.getItem("bf.join")).toBeNull());
});

it("session persistée quittée : la plus récente des sessions actives", async () => {
  localStorage.setItem("bf.session", "3");
  open([S1, S2, S3]);
  await label("Bureau");
});

it("localStorage indisponible : l'app s'affiche avec la session la plus récente", async () => {
  vi.spyOn(Storage.prototype, "getItem").mockImplementation((k: string) => {
    if (k === "bf.token") return "tok";
    throw new Error("denied");
  });
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new Error("denied");
  });
  open([S1, S2]);
  await label("Bureau");
  fireEvent.click(screen.getByText("Bureau", { selector: ".session-label" }));
  fireEvent.click(screen.getByRole("button", { name: "Ligue 1 · Les potes" }));
  await label("Les potes");
  vi.restoreAllMocks();
});

it("Continuer sur une invitation (connecté) sélectionne la session rejointe", async () => {
  localStorage.setItem("bf.session", "1");
  handlers["GET /join/ABC"] = () => json(200, { id: 2, name: "Bureau", competitionCode: "PL", stake: "x" });
  open([S1, S2], "#/join/ABC");
  fireEvent.click(await screen.findByRole("button", { name: "Continuer" }));
  await waitFor(() => expect(location.hash).toBe("#/pronos"));
  expect(localStorage.getItem("bf.session")).toBe("2");
  await label("Bureau");
});

it("changer d'écran ramène en haut de la page", async () => {
  open([S1], "#/pronos");
  await screen.findByText("Les potes", { selector: ".session-label" });
  const el = document.scrollingElement ?? document.documentElement;
  el.scrollTop = 500;
  location.hash = "#/ranking";
  await waitFor(() => expect(el.scrollTop).toBe(0));
});
