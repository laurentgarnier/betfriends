import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/preact";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { App } from "../src/app";
import { setToken } from "../src/lib/api";
import { ZONES } from "../src/lib/leagues";
import type { CompetitionMatches, Fixture, Me, MeSession, Standings, StandingRow, Team } from "../src/lib/types";

const S1: MeSession = { id: 1, name: "Les potes", competitionCode: "FL1", season: 2026, startMatchday: 1, endMatchday: 34, stake: "", left: false };
const ME: Me = {
  id: 5, phone: "+33612345678", pseudo: "Zizou", role: "player", mustChangePassword: false, sessions: [S1],
  favorites: [{ competitionCode: "FL1", teamId: 2 }],
};
const team = (id: number, name: string): Team => ({ id, name, shortName: name, crest: null });
const fx = (id: number, h: number, a: number, over: Partial<Fixture> = {}): Fixture => ({
  id, matchday: 13, kickoffUtc: "2026-11-29T20:00:00Z", status: "SCHEDULED", liveMinute: null,
  home: team(h, `Club${h}`), away: team(a, `Club${a}`), homeScore: null, awayScore: null, ...over,
});
const MATCHES: CompetitionMatches = {
  matchday: 13,
  matches: [
    fx(1, 1, 2, { status: "FINISHED", homeScore: 3, awayScore: 1 }),
    fx(2, 3, 4, { status: "LIVE", liveMinute: "71'", homeScore: 2, awayScore: 2 }),
    fx(3, 5, 6),
    fx(4, 7, 8, { status: "POSTPONED" }),
  ],
};
const rowOf = (p: number): StandingRow => ({
  position: p, team: team(p, `Club${p}`), points: 40 - p, playedGames: 12, goalDifference: 10 - p, won: 5, draw: 2, lost: 1,
  form: ["V", "N", "D", "V", "V"],
});
const STANDINGS: Standings = { updatedAt: null, table: Array.from({ length: 18 }, (_, i) => rowOf(i + 1)) };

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
    "/competitions/FL1/matches": () => json(200, MATCHES),
    "/competitions/FL1/matches?matchday=14": () => json(200, { matchday: 14, matches: [] }),
    "/competitions/FL1/standings": () => json(200, STANDINGS),
  };
  fetchMock = vi.fn(async (url: string) => {
    const h = handlers[url.replace("https://api.test", "")];
    return h ? h() : json(404, { error: { code: "not_found", message: "x" } });
  });
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  location.hash = "";
});

function open(hash: string) {
  location.hash = hash;
  return render(<App />);
}

it("journées : un match à venir affiche date et heure au centre", async () => {
  open("#/competition");
  const row = (await screen.findByText("Club5")).closest("li")!;
  expect(row.textContent).toContain("dim. 29/11");
  expect(row.textContent).toContain("21:00");
  expect(await screen.findByText("Journée 13")).toBeTruthy();
});

it("journées : le vainqueur est en gras, le perdant grisé", async () => {
  open("#/competition");
  const row = (await screen.findByText("Club1")).closest("li")!;
  expect(within(row).getByText("Club1").closest(".fx-team")!.classList.contains("winner")).toBe(true);
  expect(within(row).getByText("Club2").closest(".fx-team")!.classList.contains("loser")).toBe(true);
});

it("journées : reporté et direct", async () => {
  open("#/competition");
  const postponed = (await screen.findByText("Club7")).closest("li")!;
  expect(postponed.textContent).toContain("REPORTÉ");
  const live = screen.getByText("Club3").closest("li")!;
  expect(live.classList.contains("live")).toBe(true);
  expect(live.textContent).toContain("71'");
});

it("journées : club suivi mis en avant, toucher un club ouvre sa fiche, ‹ › change de journée", async () => {
  open("#/competition");
  const row = (await screen.findByText("Club2")).closest("li")!;
  expect(row.classList.contains("fav")).toBe(true);
  expect(row.textContent).toContain("⭐");
  fireEvent.click(screen.getByText("Club3"));
  expect(location.hash).toBe("#/club/3");
  location.hash = "#/competition";
  await waitFor(() => screen.getByLabelText("Journée suivante"));
  fireEvent.click(screen.getByLabelText("Journée suivante"));
  expect(location.hash).toBe("#/competition?tab=matchdays&matchday=14");
  await waitFor(() => expect(urls()).toContain("/competitions/FL1/matches?matchday=14"));
});

it("journées : › désactivé à la dernière journée du championnat (34 en Ligue 1)", async () => {
  handlers["/competitions/FL1/matches?matchday=34"] = () => json(200, { matchday: 34, matches: [] });
  open("#/competition?tab=matchdays&matchday=34");
  await screen.findByText("Journée 34");
  expect((screen.getByLabelText("Journée suivante") as HTMLButtonElement).disabled).toBe(true);
});

const swipe = (el: Element, fromX: number, toX: number) => {
  fireEvent.touchStart(el, { touches: [{ clientX: fromX, clientY: 300 }] });
  fireEvent.touchMove(el, { touches: [{ clientX: (fromX + toX) / 2, clientY: 302 }] });
  fireEvent.touchEnd(el, { changedTouches: [{ clientX: toX, clientY: 304 }] });
};

it("journées : glisser à gauche → journée suivante, à droite → précédente ; rien au-delà de la 34e", async () => {
  open("#/competition");
  await screen.findByText("Club2");
  swipe(document.querySelector(".swipe-nav")!, 300, 120);
  expect(location.hash).toBe("#/competition?tab=matchdays&matchday=14");
  await screen.findByText("Journée 14");
  swipe(document.querySelector(".swipe-nav")!, 100, 280);
  expect(location.hash).toBe("#/competition?tab=matchdays&matchday=13");
  handlers["/competitions/FL1/matches?matchday=34"] = () => json(200, { matchday: 34, matches: [] });
  location.hash = "#/competition?tab=matchdays&matchday=34";
  await screen.findByText("Journée 34");
  swipe(document.querySelector(".swipe-nav")!, 300, 120);
  expect(location.hash).toBe("#/competition?tab=matchdays&matchday=34");
});

it("journées : une journée au-delà du championnat est ignorée", async () => {
  open("#/competition?tab=matchdays&matchday=35");
  await screen.findByText("Journée 13");
  expect(urls()).not.toContain("/competitions/FL1/matches?matchday=35");
});

it("classement : 18 lignes, colonnes # Club Pts J Diff Forme", async () => {
  open("#/competition?tab=standings");
  await screen.findByText("Club18");
  const heads = screen.getAllByRole("columnheader").map((h) => h.textContent);
  expect(heads).toEqual(["#", "Club", "Pts", "J", "Diff", "Forme"]);
  const rows = screen.getAllByRole("row").slice(1);
  expect(rows).toHaveLength(18);
  const cells = within(rows[0]).getAllByRole("cell").map((c) => c.textContent);
  expect(cells.slice(0, 5)).toEqual(["1", "Club1", "39", "12", "+9"]);
  expect(within(rows[0]).getAllByRole("cell")[5].querySelectorAll(".form-dot")).toHaveLength(5);
});

it("classement : zones colorées selon ZONES.FL1 et club suivi surligné", async () => {
  expect(ZONES.FL1).toEqual({ cl: [1, 4], europe: [5, 6], relegation: [16, 18] });
  open("#/competition?tab=standings");
  await screen.findByText("Club18");
  const rows = screen.getAllByRole("row").slice(1);
  expect(rows[0].getAttribute("data-zone")).toBe("cl");
  expect(rows[3].getAttribute("data-zone")).toBe("cl");
  expect(rows[4].getAttribute("data-zone")).toBe("europe");
  expect(rows[5].getAttribute("data-zone")).toBe("europe");
  expect(rows[6].getAttribute("data-zone")).toBeNull();
  expect(rows[14].getAttribute("data-zone")).toBeNull();
  expect(rows[15].getAttribute("data-zone")).toBe("relegation");
  expect(rows[17].getAttribute("data-zone")).toBe("relegation");
  expect(rows[1].classList.contains("fav")).toBe(true);
  expect(screen.getByText("Relégation")).toBeTruthy();
  fireEvent.click(screen.getByText("Club9"));
  expect(location.hash).toBe("#/club/9");
});
