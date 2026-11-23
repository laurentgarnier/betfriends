import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/preact";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { App } from "../src/app";
import { setToken } from "../src/lib/api";
import type { Fixture, MatchdayView, Me, MeSession, Team, TeamPage } from "../src/lib/types";

const S1: MeSession = { id: 1, name: "Les potes", competitionCode: "FL1", season: 2026, startMatchday: 10, endMatchday: 20, stake: "", left: false };
const ME: Me = {
  id: 5, phone: "+33612345678", pseudo: "Zizou", role: "player", mustChangePassword: false, sessions: [S1],
  favorites: [{ competitionCode: "FL1", teamId: 2 }],
};
const team = (id: number, name: string): Team => ({ id, name, shortName: name, crest: null });
const fx = (id: number, matchday: number, h: number, a: number, over: Partial<Fixture> = {}): Fixture => ({
  id, matchday, kickoffUtc: "2026-11-29T20:00:00Z", status: "SCHEDULED", liveMinute: null,
  home: team(h, `Club${h}`), away: team(a, `Club${a}`), homeScore: null, awayScore: null, ...over,
});
const PAGE: TeamPage = {
  team: team(2, "Marseille"), competitionCode: "FL1", position: 3, points: 25, form: ["D", "V", "V", "N", "D"],
  next: [fx(50, 14, 2, 7), fx(51, 15, 8, 2, { kickoffUtc: "2026-12-06T00:00:00Z" })],
  last: [fx(40, 13, 9, 2, { status: "FINISHED", homeScore: 2, awayScore: 0 }), fx(39, 12, 2, 4, { status: "FINISHED", homeScore: 1, awayScore: 1 })],
};
const VIEW: MatchdayView = {
  matchday: 14, predictedCount: 1, x2Left: 2,
  matches: [{
    id: 50, kickoffUtc: "2026-11-29T20:00:00Z", status: "SCHEDULED", liveMinute: null, home: team(2, "Marseille"), away: team(7, "Club7"),
    homeScore: null, awayScore: null, odds: null, potential: null, myPrediction: { home: 2, away: 1 }, myX2: true, locked: false,
  }],
};

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
let handlers: Record<string, () => Response>;
let me: Me;

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  setToken("tok");
  me = ME;
  vi.stubEnv("VITE_API_URL", "https://api.test");
  handlers = {
    "/me": () => json(200, me),
    "/teams/2": () => json(200, PAGE),
    "/sessions/1/matchdays/14": () => json(200, VIEW),
  };
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    const h = handlers[url.replace("https://api.test", "")];
    return h ? h() : json(404, { error: { code: "not_found", message: "x" } });
  }));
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

it("fiche club : en-tête, résultat D pour une défaite à l'extérieur, vs / à", async () => {
  open("#/club");
  await screen.findByRole("heading", { name: "Marseille" });
  expect(screen.getByText(/3e/)).toBeTruthy();
  expect(screen.getByText(/25 pts/)).toBeTruthy();
  const lost = screen.getByText("Club9").closest("li")!;
  expect(lost.querySelector(".res")!.textContent).toBe("D");
  expect(lost.textContent).toContain("à");
  expect(lost.textContent).toContain("2 - 0");
  const draw = screen.getByText("Club4").closest("li")!;
  expect(draw.querySelector(".res")!.textContent).toBe("N");
  expect(draw.textContent).toContain("vs");
});

it("fiche club : prochain match avec mon prono, X2 et bouton vers la bonne journée", async () => {
  open("#/club");
  const card = (await screen.findByText("Prochain match")).closest("section")!;
  await waitFor(() => expect(card.textContent).toContain("2 - 1"));
  expect(card.textContent).toContain("X2");
  fireEvent.click(screen.getByRole("button", { name: "Modifier mon prono" }));
  expect(location.hash).toBe("#/pronos?matchday=14");
});

it("fiche club : horaire à venir quand l'heure est 00:00 UTC", async () => {
  open("#/club");
  await screen.findByText("Prochain match");
  expect(screen.getByText(/horaire à venir/)).toBeTruthy();
});

it("fiche club d'un autre club : ni prono ni bouton si hors compétition de la session", async () => {
  handlers["/teams/9"] = () => json(200, { ...PAGE, team: team(9, "Lens"), competitionCode: "PL" });
  open("#/club/9");
  await screen.findByRole("heading", { name: "Lens" });
  expect(screen.queryByRole("button", { name: "Modifier mon prono" })).toBeNull();
});

it("sans club suivi : invitation vers le profil", async () => {
  me = { ...ME, favorites: [] };
  open("#/club");
  const link = await screen.findByRole("link", { name: /Choisis ton club dans ton profil/ });
  expect(link.getAttribute("href")).toBe("#/profile");
});
