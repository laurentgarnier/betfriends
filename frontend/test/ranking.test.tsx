import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/preact";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { App } from "../src/app";
import { setToken } from "../src/lib/api";
import type { Me, MeSession, Ranking, RankingRow, SessionInfo } from "../src/lib/types";

const S1: MeSession = { id: 1, name: "Les potes", competitionCode: "FL1", season: 2026, startMatchday: 1, endMatchday: 20, stake: "", left: false };
const ME: Me = { id: 5, phone: "+33612345678", pseudo: "Zizou", role: "player", mustChangePassword: false, sessions: [S1], favorites: [] };
const INFO: SessionInfo = {
  id: 1, name: "Les potes", competitionCode: "FL1", season: 2026, startMatchday: 1, endMatchday: 20,
  stake: "<b>apéro</b>", x2PerPlayer: 3, status: "running", x2Left: 2, nextMatchday: 14,
};
const row = (rank: number, userId: number, pseudo: string | null, total: number, over: Partial<RankingRow> = {}): RankingRow => ({
  rank, userId, pseudo, total, exacts: 1, outcomes: 4, left: false, evolution: 0, ...over,
});
const RANKING: Ranking = {
  provisional: false,
  lanterne: { userId: 9, pseudo: "Fred", total: 288, gapToNext: 13 },
  rows: [
    row(1, 1, "Toto", 612, { evolution: 2 }),
    row(2, 2, "La Pioche", 598, { evolution: -1 }),
    row(3, 3, "Juju", 587),
    row(4, 4, "Max", 571),
    row(5, 5, "Zizou", 563),
    row(6, 8, "Nico", 301),
    row(7, 9, "Fred", 288),
    row(8, 7, "Parti", 100, { left: true }),
  ],
};

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
let handlers: Record<string, () => Response>;
let fetchMock: ReturnType<typeof vi.fn>;
const urls = () => fetchMock.mock.calls.map(([u]) => (u as string).replace("https://api.test", ""));

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  setToken("tok");
  vi.stubEnv("VITE_API_URL", "https://api.test");
  handlers = {
    "/me": () => json(200, ME),
    "/sessions/1": () => json(200, INFO),
    "/sessions/1/ranking": () => json(200, RANKING),
  };
  fetchMock = vi.fn(async (url: string) => {
    const h = handlers[url.replace("https://api.test", "")];
    return h ? h() : json(404, { error: { code: "not_found", message: "x" } });
  });
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  location.hash = "";
});

function open(hash = "#/ranking") {
  location.hash = hash;
  return render(<App />);
}

it("le bandeau lanterne affiche l'enjeu en texte brut", async () => {
  open();
  const banner = await screen.findByRole("region", { name: "Lanterne rouge" });
  expect(banner.textContent).toContain("<b>apéro</b>");
  expect(banner.querySelector("b")).toBeNull();
  expect(banner.textContent).toContain("Fred");
  expect(banner.textContent).toContain("288 pts");
  expect(banner.textContent).toContain("à 13 pts de Nico");
  expect(banner.textContent).toContain("7 j. à jouer");
});

it("pas de bandeau sans lanterne", async () => {
  handlers["/sessions/1/ranking"] = () => json(200, { ...RANKING, lanterne: null });
  open();
  await screen.findByText("Toto");
  expect(screen.queryByRole("region", { name: "Lanterne rouge" })).toBeNull();
});

it("tableau : tous les joueurs dans l'ordre, avec points, exacts, 1N2 et écart au 1er", async () => {
  open();
  await screen.findByText("Toto");
  expect(screen.queryByRole("list", { name: "Podium" })).toBeNull();
  const table = screen.getByRole("table", { name: "Classement" });
  const names = Array.from(table.querySelectorAll(".rank-name")).map((e) => e.textContent);
  expect(names).toEqual(["Toto", "La Pioche", "Juju", "Max", "Zizou", "Nico", "Fred", "Parti"]);
  const head = Array.from(table.querySelectorAll("th")).map((e) => e.textContent);
  expect(head).toEqual(["#", "Évolution", "Joueur", "Pts", "Exacts", "1N2", "Écart"]);
  const cells = (n: string) => Array.from(screen.getByText(n, { selector: ".rank-name" }).closest("tr")!.querySelectorAll("td")).map((td) => td.textContent);
  expect(cells("Toto")).toEqual(["1", "▲2", "Toto", "612", "1", "4", "—"]);
  expect(cells("Max")).toEqual(["4", "=", "Max", "571", "1", "4", "-41"]);
  expect(table.querySelector(".rank-badge.first")!.textContent).toBe("1"); // pastille or du 1er
});

it("ma ligne : cadre et « toi » ; le dernier non parti : lanterne rouge ; le parti grisé", async () => {
  open();
  await screen.findByText("Zizou");
  const mine = screen.getByText("Zizou", { selector: ".rank-name" }).closest("tr")!;
  expect(mine.className).toContain("me");
  expect(mine.className).not.toContain("lantern");
  expect(mine.textContent).toContain("toi");
  const fred = screen.getByText("Fred", { selector: ".rank-name" }).closest("tr")!;
  expect(fred.className).toContain("lantern");
  expect(fred.className).not.toContain("me");
  expect(fred.querySelector('[aria-label="lanterne rouge"]')).toBeTruthy();
  const left = screen.getByText("Parti", { selector: ".rank-name" }).closest("tr")!;
  expect(left.className).toContain("left");
  expect(left.textContent).toContain("parti");
  // l'encart rouge reste en haut
  expect(screen.getByRole("region", { name: "Lanterne rouge" }).textContent).toContain("Fred");
});

it("évolution et pseudo null", async () => {
  handlers["/sessions/1/ranking"] = () =>
    json(200, {
      ...RANKING,
      rows: [...RANKING.rows.slice(0, 3), row(4, 4, null, 571, { evolution: 3 }), row(5, 5, "Zizou", 563, { evolution: -2 })],
    });
  open();
  await screen.findByText("Toto");
  const table = screen.getByRole("table", { name: "Classement" });
  expect(table.textContent).toContain("▲2");
  expect(table.textContent).toContain("▼1");
  expect(table.textContent).toContain("▲3");
  expect(table.textContent).toContain("▼2");
  expect(Array.from(table.querySelectorAll(".rank-name")).map((e) => e.textContent)).toContain("—");
});

it("onglet Journée : ni évolution ni écart", async () => {
  handlers["/sessions/1/ranking?matchday=14"] = () => json(200, RANKING);
  open("#/ranking?tab=matchday&matchday=14");
  const table = await screen.findByRole("table", { name: "Classement" });
  expect(Array.from(table.querySelectorAll("th")).map((e) => e.textContent)).toEqual(["#", "Joueur", "Pts", "Exacts", "1N2"]);
});

it("à l'ouverture, le haut de l'écran reste visible (pas de défilement vers ma ligne)", async () => {
  const spy = vi.fn();
  Element.prototype.scrollIntoView = spy;
  try {
    open();
    await screen.findByText("Zizou");
    await new Promise((r) => setTimeout(r, 20));
    expect(spy).not.toHaveBeenCalled();
  } finally {
    delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
  }
});

it("onglet Journée : glisser change de journée ; onglet Général : non", async () => {
  handlers["/sessions/1/ranking?matchday=14"] = () => json(200, RANKING);
  open("#/ranking?tab=matchday&matchday=14");
  await screen.findByRole("table", { name: "Classement" });
  const nav = document.querySelector(".swipe-nav")!;
  fireEvent.touchStart(nav, { touches: [{ clientX: 300, clientY: 300 }] });
  fireEvent.touchMove(nav, { touches: [{ clientX: 200, clientY: 302 }] });
  fireEvent.touchEnd(nav, { changedTouches: [{ clientX: 120, clientY: 305 }] });
  expect(location.hash).toBe("#/ranking?tab=matchday&matchday=15");
});

it("toucher un pseudo ouvre ses stats", async () => {
  open();
  fireEvent.click(await screen.findByText("Max"));
  expect(location.hash).toBe("#/stats/4");
});

it("l'onglet Journée utilise la journée à venir", async () => {
  handlers["/sessions/1/ranking?matchday=14"] = () => json(200, RANKING);
  open();
  await screen.findByText("Toto");
  fireEvent.click(await screen.findByRole("tab", { name: "Journée 14" }));
  await waitFor(() => expect(urls()).toContain("/sessions/1/ranking?matchday=14"));
  expect(location.hash).toContain("tab=matchday");
});

it("l'onglet Live appelle live=1, affiche « provisoire » et recharge toutes les 60 s", async () => {
  handlers["/sessions/1/ranking?live=1"] = () => json(200, { ...RANKING, provisional: true });
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  open("#/ranking?tab=live");
  await screen.findByText("Toto");
  expect(screen.getByText(/provisoire/)).toBeTruthy();
  const count = () => urls().filter((u) => u === "/sessions/1/ranking?live=1").length;
  expect(count()).toBe(1);
  await act(async () => {
    vi.advanceTimersByTime(60_000);
  });
  await waitFor(() => expect(count()).toBe(2));
});

it("onglet Journée : si la session ne charge pas, affiche l'erreur et réessaie", async () => {
  handlers["/sessions/1"] = () => json(500, { error: { code: "boom", message: "Panne serveur" } });
  open("#/ranking?tab=matchday");
  expect(await screen.findByText("Panne serveur")).toBeTruthy();
  handlers["/sessions/1"] = () => json(200, INFO);
  handlers["/sessions/1/ranking?matchday=14"] = () => json(200, RANKING);
  fireEvent.click(screen.getByRole("button", { name: "Réessayer" }));
  expect(await screen.findByText("Toto")).toBeTruthy();
});

it("pseudo très long ou HTML rendu comme texte", async () => {
  const long = "X".repeat(80);
  handlers["/sessions/1/ranking"] = () =>
    json(200, {
      ...RANKING,
      rows: [row(1, 1, "<i>a</i>", 10), row(2, 2, long, 9), row(3, 3, "C", 8), row(4, 4, "D", 7), row(5, 9, "Fred", 1)],
      lanterne: { userId: 9, pseudo: "Fred", total: 1, gapToNext: 6 },
    });
  open();
  const banner = await screen.findByRole("region", { name: "Lanterne rouge" });
  expect(banner.textContent).toContain("à 6 pts de D");
  expect(screen.getByText("<i>a</i>")).toBeTruthy();
  expect(document.querySelector(".ranking i")).toBeNull();
  expect(screen.getByText(long)).toBeTruthy();
});
