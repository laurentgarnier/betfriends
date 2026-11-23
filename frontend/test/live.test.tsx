import { act, render, screen, waitFor } from "@testing-library/preact";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { App } from "../src/app";
import { setToken } from "../src/lib/api";
import type { MatchdayMatch, MatchdayView, Me, MeSession, SessionInfo } from "../src/lib/types";

const S1: MeSession = { id: 1, name: "Les potes", competitionCode: "FL1", season: 2026, startMatchday: 1, endMatchday: 20, stake: "", left: false };
const ME: Me = { id: 1, phone: "+33612345678", pseudo: "Zizou", role: "player", mustChangePassword: false, sessions: [S1], favorites: [] };
const INFO: SessionInfo = {
  id: 1, name: "Les potes", competitionCode: "FL1", season: 2026, startMatchday: 1, endMatchday: 20,
  stake: "", x2PerPlayer: 3, status: "running", x2Left: 2, nextMatchday: 14,
};
const team = (id: number, name: string) => ({ id, name, shortName: name, crest: null });
const base: MatchdayMatch = {
  id: 10, kickoffUtc: "2026-11-27T19:45:00Z", status: "SCHEDULED", liveMinute: null,
  home: team(100, "Lens"), away: team(101, "Lyon"), homeScore: null, awayScore: null,
  odds: { home: 2.1, draw: 3.3, away: 3.4, source: "x" }, potential: { home: 21, draw: 33, away: 34 },
  myPrediction: null, myX2: false, locked: false,
};
const LIVE: MatchdayMatch = { ...base, id: 11, status: "LIVE", liveMinute: "63'", homeScore: 1, awayScore: 0, locked: true, odds: null };
const view = (matches: MatchdayMatch[]): MatchdayView => ({ matchday: 14, matches, predictedCount: 0, x2Left: 2 });
const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });

let matches: MatchdayMatch[];
let fetchMock: ReturnType<typeof vi.fn>;
const dayCalls = () => fetchMock.mock.calls.filter(([url]) => (url as string).endsWith("/sessions/1/matchdays/14")).length;

function setVisibility(state: "visible" | "hidden") {
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => state });
  act(() => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
}
function setOnline(online: boolean) {
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(online);
  act(() => {
    window.dispatchEvent(new Event(online ? "online" : "offline"));
  });
}

beforeEach(() => {
  localStorage.clear();
  setToken("tok");
  vi.stubEnv("VITE_API_URL", "https://api.test");
  matches = [base];
  fetchMock = vi.fn(async (url: string) => {
    const u = (url as string).replace("https://api.test", "");
    if (u === "/me") return json(ME);
    if (u === "/sessions/1") return json(INFO);
    if (u === "/sessions/1/matchdays/14") return json(view(matches));
    return new Response("{}", { status: 404 });
  });
  vi.stubGlobal("fetch", fetchMock);
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
  setVisibility("visible");
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  location.hash = "";
});

async function open() {
  location.hash = "#/pronos";
  const r = render(<App />);
  await screen.findByText("Lens");
  await act(async () => {
    await new Promise((r) => setTimeout(r, 150));
  });
  return r;
}

it("recharge la journée toutes les 60 s quand un match est en direct", async () => {
  matches = [LIVE];
  await open();
  const before = dayCalls();
  await act(async () => {
    vi.advanceTimersByTime(60_000);
  });
  await vi.waitFor(() => expect(dayCalls()).toBe(before + 1));
  await act(async () => {
    vi.advanceTimersByTime(60_000);
  });
  await vi.waitFor(() => expect(dayCalls()).toBe(before + 2));
});

it("ne recharge pas sans match en direct", async () => {
  await open();
  const before = dayCalls();
  await act(async () => {
    vi.advanceTimersByTime(180_000);
  });
  expect(dayCalls()).toBe(before);
});

it("s'arrête quand la page devient cachée", async () => {
  matches = [LIVE];
  await open();
  setVisibility("hidden");
  const before = dayCalls();
  await act(async () => {
    vi.advanceTimersByTime(180_000);
  });
  expect(dayCalls()).toBe(before);
});

it("la bannière hors ligne apparaît puis disparaît", async () => {
  await open();
  expect(screen.queryByText(/Hors ligne/)).toBeNull();
  setOnline(false);
  expect(screen.getByText("Hors ligne — les données affichées peuvent ne pas être à jour")).toBeTruthy();
  setOnline(true);
  expect(screen.queryByText(/Hors ligne/)).toBeNull();
});

it("retour en ligne recharge l'écran", async () => {
  await open();
  setOnline(false);
  const before = dayCalls();
  setOnline(true);
  await vi.waitFor(() => expect(dayCalls()).toBe(before + 1));
});

it("tirer vers le bas en haut de page recharge", async () => {
  const { container } = await open();
  const before = dayCalls();
  const target = container.querySelector(".ptr") as HTMLElement;
  const touch = (type: string, y: number) => {
    const ev = new Event(type, { bubbles: true });
    Object.assign(ev, { touches: type === "touchend" ? [] : [{ clientY: y }], changedTouches: [{ clientY: y }] });
    act(() => {
      target.dispatchEvent(ev);
    });
  };
  touch("touchstart", 100);
  touch("touchmove", 140);
  touch("touchend", 140);
  expect(dayCalls()).toBe(before);
  touch("touchstart", 100);
  touch("touchmove", 180);
  expect(screen.getByText("Relâcher pour actualiser")).toBeTruthy();
  touch("touchend", 180);
  await vi.waitFor(() => expect(dayCalls()).toBe(before + 1));
});

it("un match qui commence dans 10 minutes déclenche le rechargement après le coup d'envoi", async () => {
  vi.setSystemTime(new Date("2026-11-27T19:35:00Z"));
  await open();
  const before = dayCalls();
  await act(async () => {
    vi.advanceTimersByTime(60_000);
  });
  expect(dayCalls()).toBe(before); // coup d'envoi pas encore passé
  await act(async () => {
    vi.advanceTimersByTime(10 * 60_000);
  });
  await vi.waitFor(() => expect(dayCalls()).toBeGreaterThan(before));
});

it("un match demain ne déclenche aucun sondage", async () => {
  vi.setSystemTime(new Date("2026-11-26T19:45:00Z"));
  await open();
  const before = dayCalls();
  await act(async () => {
    vi.advanceTimersByTime(10 * 60_000);
  });
  expect(dayCalls()).toBe(before);
});

it("retour en ligne après un échec initial recharge la session et la journée", async () => {
  let fail = true;
  fetchMock.mockImplementation(async (url: string) => {
    const u = (url as string).replace("https://api.test", "");
    if (u === "/me") return json(ME);
    if (fail) throw new TypeError("offline");
    if (u === "/sessions/1") return json(INFO);
    if (u === "/sessions/1/matchdays/14") return json(view(matches));
    return new Response("{}", { status: 404 });
  });
  location.hash = "#/pronos";
  render(<App />);
  await screen.findByText("Réessayer");
  fail = false;
  setOnline(false);
  setOnline(true);
  expect(await screen.findByText("Lens")).toBeTruthy();
});

it("un match dans 45 minutes entre dans la fenêtre à T-15 puis recharge après le coup d'envoi", async () => {
  vi.useRealTimers();
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "setTimeout", "clearTimeout", "Date"] });
  vi.setSystemTime(new Date("2026-11-27T19:00:00Z"));
  location.hash = "#/pronos";
  render(<App />);
  await act(async () => {
    await vi.advanceTimersByTimeAsync(300);
  });
  for (let k = 0; k < 6; k++) {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });
  }
  expect(screen.getByText("Lens")).toBeTruthy();
  await act(async () => {
    await vi.advanceTimersByTimeAsync(300);
  });
  const before = dayCalls();
  await act(async () => {
    await vi.advanceTimersByTimeAsync(10 * 60_000);
  });
  expect(dayCalls()).toBe(before);
  for (let k = 0; k < 37; k++) {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000); // de T-14 à bien après le coup d'envoi
    });
  }
  await act(async () => {
    await vi.advanceTimersByTimeAsync(300);
  });
  expect(dayCalls()).toBeGreaterThan(before);
});
