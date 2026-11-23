import { cleanup, render, screen, waitFor } from "@testing-library/preact";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { App } from "../src/app";
import { setToken } from "../src/lib/api";
import { chartPoints } from "../src/components/RankChart";
import type { Me, MeSession, MeStats, Ranking, SessionInfo, SessionStats } from "../src/lib/types";

const S1: MeSession = { id: 1, name: "Les potes", competitionCode: "FL1", season: 2026, startMatchday: 1, endMatchday: 20, stake: "", left: false };
const ME: Me = { id: 5, phone: "+33612345678", pseudo: "Zizou", role: "player", mustChangePassword: false, sessions: [S1], favorites: [] };
const INFO: SessionInfo = {
  id: 1, name: "Les potes", competitionCode: "FL1", season: 2026, startMatchday: 1, endMatchday: 20,
  stake: "", x2PerPlayer: 3, status: "running", x2Left: 2, nextMatchday: 14,
};
const STATS: SessionStats = {
  total: 563,
  rank: 5,
  participation: { predicted: 120, offered: 130 },
  outcomeRate: 0.54,
  exacts: { exact: 8, rare: 3, tres_rare: 1, unique: 0 },
  x2: { used: 2, left: 1, points: 90 },
  bestMatchday: { matchday: 9, points: 140 },
  bestPerf: { matchId: 77, points: 95 },
  byTeam: [
    { teamId: 1, name: "Lens", outcomeRate: 0.8, count: 10 },
    { teamId: 2, name: "Lyon", outcomeRate: 0.25, count: 8 },
  ],
  rankHistory: [
    { matchday: 1, rank: 5 },
    { matchday: 2, rank: 3 },
  ],
  tendency: { mine: { "1": 0.5, N: 0.2, "2": 0.3 }, real: { "1": 0.45, N: 0.25, "2": 0.3 } },
};
const r = (rank: number, userId: number, pseudo: string, total: number) => ({ rank, userId, pseudo, total, exacts: 1, outcomes: 1, left: false, evolution: 0 });
const RANKING: Ranking = {
  provisional: false,
  lanterne: null,
  rows: [r(1, 1, "A", 900), r(2, 2, "B", 800), r(3, 3, "C", 700), r(4, 4, "Max", 571), r(5, 5, "Zizou", 563), r(6, 6, "F", 500)],
};
const MESTATS: MeStats = { predicted: 300, finished: 280, outcomeRate: 0.61, exacts: 21 };

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
let handlers: Record<string, () => Response>;

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  setToken("tok");
  vi.stubEnv("VITE_API_URL", "https://api.test");
  handlers = {
    "/me": () => json(200, ME),
    "/sessions/1": () => json(200, INFO),
    "/sessions/1/ranking": () => json(200, RANKING),
    "/sessions/1/stats/5": () => json(200, STATS),
    "/sessions/1/stats/4": () => json(200, { ...STATS, rank: 4, total: 571 }),
    "/me/stats": () => json(200, MESTATS),
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      const h = handlers[url.replace("https://api.test", "")];
      return h ? h() : json(404, { error: { code: "not_found", message: "x" } });
    }),
  );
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

it("chartPoints : rang 1 en haut, x espacés", () => {
  expect(chartPoints([{ matchday: 1, rank: 5 }, { matchday: 2, rank: 3 }], 5, 300, 120, 10)).toBe("10,110 290,60");
  expect(chartPoints([{ matchday: 1, rank: 1 }], 1)).toBe("150,10");
  expect(chartPoints([], 5)).toBe("");
});

it("mes stats : cartes, graphe, clubs, tendance et section tous pronos", async () => {
  open("#/stats");
  expect(await screen.findByText("5e / 6")).toBeTruthy();
  expect(screen.getByText("563")).toBeTruthy();
  expect(screen.getByText("54 %")).toBeTruthy();
  expect(screen.getByText("120/130")).toBeTruthy();
  expect(screen.getByText(/Journée 9/)).toBeTruthy();
  expect(document.querySelector("polyline")!.getAttribute("points")).toBe("10,90 290,50");
  expect(screen.getByText("Lens")).toBeTruthy();
  expect(screen.getByText("Tous pronos confondus")).toBeTruthy();
  expect(screen.getByText("61 %")).toBeTruthy();
});

it("rang 1 : « 1er »", async () => {
  handlers["/sessions/1/stats/5"] = () => json(200, { ...STATS, rank: 1 });
  open("#/stats");
  expect(await screen.findByText("1er / 6")).toBeTruthy();
});

it("stats d'un autre membre via #/stats/:userId, sans « tous pronos confondus »", async () => {
  open("#/stats/4");
  expect(await screen.findByText("571")).toBeTruthy();
  expect(screen.getByText("Max")).toBeTruthy();
  await waitFor(() => expect(screen.queryByText("Tous pronos confondus")).toBeNull());
});
