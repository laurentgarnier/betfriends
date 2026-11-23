import { fireEvent, render, screen, waitFor, within } from "@testing-library/preact";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { App } from "../src/app";
import { setToken } from "../src/lib/api";
import type { MatchdayMatch, MatchdayView, Me, MeSession, SessionInfo } from "../src/lib/types";

const S1: MeSession = { id: 1, name: "Les potes", competitionCode: "FL1", season: 2026, startMatchday: 1, endMatchday: 20, stake: "", left: false };
const S2: MeSession = { id: 2, name: "Les collègues", competitionCode: "FL1", season: 2026, startMatchday: 10, endMatchday: 15, stake: "", left: false };
const S3: MeSession = { id: 3, name: "Quittée", competitionCode: "FL1", season: 2026, startMatchday: 1, endMatchday: 38, stake: "", left: true };
const ME: Me = {
  id: 1,
  phone: "+33612345678",
  pseudo: "Zizou",
  role: "player",
  mustChangePassword: false,
  sessions: [S1, S2, S3],
  favorites: [{ competitionCode: "FL1", teamId: 100 }],
};
const INFO: SessionInfo = {
  id: 1,
  name: "Les potes",
  competitionCode: "FL1",
  season: 2026,
  startMatchday: 1,
  endMatchday: 20,
  stake: "",
  x2PerPlayer: 3,
  status: "running",
  x2Left: 2,
  nextMatchday: 14,
};
const team = (id: number, name: string) => ({ id, name, shortName: name, crest: null });
const M10: MatchdayMatch = {
  id: 10,
  kickoffUtc: "2026-11-27T19:45:00Z",
  status: "SCHEDULED",
  liveMinute: null,
  home: team(100, "Lens"),
  away: team(101, "Lyon"),
  homeScore: null,
  awayScore: null,
  odds: { home: 2.1, draw: 3.3, away: 3.4, source: "x" },
  potential: { home: 21, draw: 33, away: 34 },
  myPrediction: null,
  myX2: false,
  locked: false,
};
const M11: MatchdayMatch = {
  id: 11,
  kickoffUtc: "2026-11-28T16:00:00Z",
  status: "LIVE",
  liveMinute: "63'",
  home: team(102, "PSG"),
  away: team(103, "Nantes"),
  homeScore: 2,
  awayScore: 0,
  odds: null,
  potential: { home: 12, draw: 40, away: 60 },
  myPrediction: { home: 1, away: 0 },
  myX2: false,
  locked: true,
  others: [
    { pseudo: "Bob", home: 3, away: 1 },
    { pseudo: null, home: 0, away: 0 },
  ],
  myPoints: { total: 17, provisional: true },
};
const view = (matches: MatchdayMatch[], over: Partial<MatchdayView> = {}): MatchdayView => ({
  matchday: 14,
  matches,
  predictedCount: 6,
  x2Left: 2,
  ...over,
});

const json = (status: number, body: unknown) =>
  new Response(status === 204 ? null : JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

type Handler = (body: unknown) => Response | Promise<Response>;
let handlers: Record<string, Handler>;
let fetchMock: ReturnType<typeof vi.fn>;
const calls = (key: string) =>
  fetchMock.mock.calls.filter(([url, init]) => `${(init as RequestInit).method} ${(url as string).replace("https://api.test", "")}` === key);

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  localStorage.setItem("bf.session", "1"); // sinon la plus récente (S2) serait choisie
  setToken("tok");
  vi.stubEnv("VITE_API_URL", "https://api.test");
  handlers = {
    "GET /me": () => json(200, ME),
    "GET /sessions/1": () => json(200, INFO),
    "GET /sessions/1/matchdays/14": () => json(200, view([M10, M11])),
  };
  fetchMock = vi.fn(async (url: string, init: RequestInit) => {
    const h = handlers[`${init.method} ${url.replace("https://api.test", "")}`];
    const body = typeof init.body === "string" ? JSON.parse(init.body) : undefined;
    return h ? h(body) : json(404, { error: { code: "not_found", message: "x" } });
  });
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  location.hash = "";
});

function open(hash = "#/pronos") {
  location.hash = hash;
  return render(<App />);
}

it("affiche les cotes en points dans l'ordre 1 / N / 2", async () => {
  open();
  const odds = await screen.findByRole("list", { name: "Cotes Lens - Lyon" });
  const items = within(odds).getAllByRole("listitem").map((li) => li.textContent);
  expect(items).toEqual(["121", "N33", "234"]);
  expect(screen.getByText("VENDREDI 27 NOVEMBRE")).toBeTruthy();
  expect(screen.getByText("SAMEDI 28 NOVEMBRE")).toBeTruthy();
  expect(screen.getByText("20:45")).toBeTruthy();
  // club suivi : Lens
  expect(screen.getByText("Lens").closest(".match-row")!.className).toContain("fav");
  // compte aussi pour : session 2 (active, même compétition, journée couverte), pas la 3 (quittée)
  expect(screen.getAllByText("compte aussi pour : Les collègues").length).toBe(2);
});

it("enregistre le prono quand les deux scores sont saisis", async () => {
  let sent: unknown;
  handlers["PUT /predictions/10"] = (b) => {
    sent = b;
    return json(200, { matchId: 10, home: 2, away: 1 });
  };
  open();
  const home = await screen.findByLabelText("Score Lens");
  const away = screen.getByLabelText("Score Lyon");
  fireEvent.input(home, { target: { value: "2" } });
  fireEvent.focusOut(home, { relatedTarget: away });
  fireEvent.input(away, { target: { value: "1" } });
  fireEvent.focusOut(away);
  await screen.findByText("✓ enregistré");
  expect(sent).toEqual({ home: 2, away: 1 });
  expect(calls("PUT /predictions/10").length).toBe(1);
  expect((calls("PUT /predictions/10")[0]![1] as RequestInit).keepalive).toBeUndefined();
});

it("n'envoie rien avec un seul score", async () => {
  open();
  const home = await screen.findByLabelText("Score Lens");
  fireEvent.input(home, { target: { value: "2" } });
  fireEvent.focusOut(home);
  await new Promise((r) => setTimeout(r, 20));
  expect(fetchMock.mock.calls.some(([, init]) => (init as RequestInit).method !== "GET")).toBe(false);
});

it("refuse les valeurs hors 0–20", async () => {
  open();
  const home = (await screen.findByLabelText("Score Lens")) as HTMLInputElement;
  fireEvent.input(home, { target: { value: "25" } });
  expect(home.value).toBe("");
  fireEvent.input(home, { target: { value: "a" } });
  expect(home.value).toBe("");
  fireEvent.input(home, { target: { value: "7" } });
  expect(home.value).toBe("7");
});

it("supprime le prono quand les deux scores sont vidés", async () => {
  handlers["GET /sessions/1/matchdays/14"] = () => json(200, view([{ ...M10, myPrediction: { home: 2, away: 1 } }, M11]));
  handlers["DELETE /predictions/10"] = () => json(204, null);
  open();
  const home = (await screen.findByLabelText("Score Lens")) as HTMLInputElement;
  expect(home.value).toBe("2");
  const away = screen.getByLabelText("Score Lyon");
  fireEvent.input(home, { target: { value: "" } });
  fireEvent.focusOut(home, { relatedTarget: away });
  fireEvent.input(away, { target: { value: "" } });
  fireEvent.focusOut(away);
  await waitFor(() => expect(calls("DELETE /predictions/10").length).toBe(1));
});

it("affiche le verrouillage quand l'API répond 409 locked", async () => {
  handlers["PUT /predictions/10"] = () => json(409, { error: { code: "locked", message: "Match verrouillé" } });
  open();
  const home = await screen.findByLabelText("Score Lens");
  const away = screen.getByLabelText("Score Lyon");
  expect(calls("GET /sessions/1/matchdays/14").length).toBe(1);
  fireEvent.input(home, { target: { value: "2" } });
  fireEvent.input(away, { target: { value: "1" } });
  fireEvent.focusOut(away);
  await screen.findByText("Match commencé, prono non modifié");
  expect(screen.queryByText("✓ enregistré")).toBeNull();
  await waitFor(() => expect(calls("GET /sessions/1/matchdays/14").length).toBe(2));
});

it("hors ligne : rien n'est envoyé", async () => {
  open();
  const home = await screen.findByLabelText("Score Lens");
  const away = screen.getByLabelText("Score Lyon");
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
  fireEvent(window, new Event("offline"));
  fireEvent.input(home, { target: { value: "2" } });
  fireEvent.input(away, { target: { value: "1" } });
  fireEvent.focusOut(away);
  await screen.findByText("Hors ligne : prono non enregistré");
  expect(calls("PUT /predictions/10").length).toBe(0);
});

it("pose et retire le X2", async () => {
  let x2 = false;
  handlers["GET /sessions/1/matchdays/14"] = () =>
    json(200, view([{ ...M10, myPrediction: { home: 2, away: 1 }, myX2: x2 }, M11], { x2Left: x2 ? 1 : 2 }));
  handlers["GET /sessions/1"] = () => json(200, { ...INFO, x2Left: x2 ? 1 : 2 });
  handlers["PUT /sessions/1/x2/10"] = () => {
    x2 = true;
    return json(200, { matchId: 10, x2: true });
  };
  handlers["DELETE /sessions/1/x2/10"] = () => {
    x2 = false;
    return json(204, null);
  };
  open();
  fireEvent.click(await screen.findByRole("button", { name: "Poser le X2" }));
  await waitFor(() => expect(calls("PUT /sessions/1/x2/10").length).toBe(1));
  fireEvent.click(await screen.findByRole("button", { name: "Retirer le X2" }));
  await waitFor(() => expect(calls("DELETE /sessions/1/x2/10").length).toBe(1));
  await screen.findByRole("button", { name: "Poser le X2" });
});

it("X2 sans prono : message de l'erreur no_prediction", async () => {
  handlers["PUT /sessions/1/x2/10"] = () => json(409, { error: { code: "no_prediction", message: "x" } });
  open();
  fireEvent.click(await screen.findByRole("button", { name: "Poser le X2" }));
  await screen.findByText("Saisis d'abord ton prono");
});

it("match verrouillé : score réel, points et pronos des autres", async () => {
  open();
  await screen.findByText("63'");
  expect(screen.getByText("🔒", { exact: false })).toBeTruthy();
  expect(screen.queryByLabelText("Score PSG")).toBeNull();
  expect(screen.getByText("prono 1-0")).toBeTruthy();
  expect(screen.getByText("+17 pts provisoires")).toBeTruthy();
  // pas d'emplacement X2 sur un match verrouillé
  expect(screen.getAllByRole("button", { name: "Poser le X2" }).length).toBe(1);
  fireEvent.click(screen.getByRole("button", { name: "voir les pronos des autres" }));
  const sheet = await screen.findByRole("dialog");
  expect(within(sheet).getByText("Bob")).toBeTruthy();
  expect(within(sheet).getByText("3-1")).toBeTruthy();
  expect(within(sheet).getByText("—")).toBeTruthy();
});

it("compteurs de pronos et de X2", async () => {
  const nine = Array.from({ length: 9 }, (_, i) => ({ ...M10, id: 200 + i, home: team(300 + i, `Dom${i}`), away: team(400 + i, `Ext${i}`) }));
  handlers["GET /sessions/1/matchdays/14"] = () => json(200, view(nine));
  open();
  await screen.findByText("Journée 14 · 6/9 pronos");
  expect(screen.getByText("X2 2/3")).toBeTruthy(); // pastille or de la barre de journée
});

it("navigation entre journées via ‹ › et ?matchday=", async () => {
  handlers["GET /sessions/1/matchdays/15"] = () => json(200, view([M10], { matchday: 15, predictedCount: 0 }));
  handlers["GET /sessions/1/matchdays/20"] = () => json(200, view([M10], { matchday: 20, predictedCount: 1 }));
  open();
  await screen.findByText("Journée 14 · 6/2 pronos");
  fireEvent.click(screen.getByRole("button", { name: "Journée suivante" }));
  await screen.findByText("Journée 15 · 0/1 pronos");
  expect(location.hash).toBe("#/pronos?matchday=15");
  location.hash = "#/pronos?matchday=20";
  fireEvent(window, new HashChangeEvent("hashchange"));
  await screen.findByText("Journée 20 · 1/1 pronos");
  expect((screen.getByRole("button", { name: "Journée suivante" }) as HTMLButtonElement).disabled).toBe(true);
});

// --- F9 : envoi à la sortie de la ligne, sérialisé, sans écraser la saisie ---

function deferred() {
  let resolve!: (r: Response) => void;
  const promise = new Promise<Response>((r) => (resolve = r));
  return { promise, resolve };
}
// > 35 ms : laisse passer les effets différés de Preact (afterPaint) avant de poursuivre
const tick = () => new Promise((r) => setTimeout(r, 50));
/** Journée dont le prono de M10 suit l'état « serveur ». */
function serverState(initial: { home: number; away: number }) {
  const state = { pred: initial };
  handlers["GET /sessions/1/matchdays/14"] = () => json(200, view([{ ...M10, myPrediction: state.pred }, M11]));
  return state;
}
const putBodies = () => calls("PUT /predictions/10").map(([, init]) => JSON.parse((init as RequestInit).body as string));
/** PUT /predictions/10 retenu jusqu'à ce que le test le libère ; le succès met à jour l'état serveur. */
function gatedPut(server: { pred: { home: number; away: number } }) {
  const gates: ReturnType<typeof deferred>[] = [];
  handlers["PUT /predictions/10"] = (b) => {
    const g = deferred();
    gates.push(g);
    return g.promise.then((r) => {
      if (r.ok) server.pred = b as { home: number; away: number };
      return r;
    });
  };
  return gates;
}

it("2-1 → 3-2 : passer de domicile à extérieur n'envoie rien, la sortie de ligne envoie 3-2", async () => {
  const gates = gatedPut(serverState({ home: 2, away: 1 }));
  open();
  const home = (await screen.findByLabelText("Score Lens")) as HTMLInputElement;
  const away = screen.getByLabelText("Score Lyon") as HTMLInputElement;
  fireEvent.input(home, { target: { value: "3" } });
  fireEvent.focusOut(home, { relatedTarget: away }); // tabulation domicile → extérieur
  await tick();
  expect(calls("PUT /predictions/10").length).toBe(0);
  fireEvent.input(away, { target: { value: "2" } });
  fireEvent.focusOut(away); // sortie de la ligne
  await waitFor(() => expect(gates.length).toBe(1));
  gates[0]!.resolve(json(200, { matchId: 10, home: 3, away: 2 }));
  await waitFor(() => expect(calls("GET /sessions/1/matchdays/14").length).toBe(2));
  await tick();
  expect(putBodies()).toEqual([{ home: 3, away: 2 }]);
  expect(home.value).toBe("3");
  expect(away.value).toBe("2");
});

it("une saisie pendant l'envoi n'est pas écrasée par le rechargement", async () => {
  const gates = gatedPut(serverState({ home: 2, away: 1 }));
  open();
  const home = (await screen.findByLabelText("Score Lens")) as HTMLInputElement;
  const away = screen.getByLabelText("Score Lyon") as HTMLInputElement;
  fireEvent.input(home, { target: { value: "3" } });
  fireEvent.input(away, { target: { value: "2" } });
  fireEvent.focusOut(away);
  await waitFor(() => expect(gates.length).toBe(1));
  fireEvent.input(home, { target: { value: "4" } }); // modification non envoyée
  gates[0]!.resolve(json(200, { matchId: 10, home: 3, away: 2 }));
  await waitFor(() => expect(calls("GET /sessions/1/matchdays/14").length).toBe(2));
  await tick();
  expect(home.value).toBe("4");
  expect(away.value).toBe("2");
  fireEvent.focusOut(home);
  await waitFor(() => expect(gates.length).toBe(2));
  gates[1]!.resolve(json(200, { matchId: 10, home: 4, away: 2 }));
  await waitFor(() => expect(calls("GET /sessions/1/matchdays/14").length).toBe(3));
  await tick();
  expect(putBodies()).toEqual([
    { home: 3, away: 2 },
    { home: 4, away: 2 },
  ]);
  expect(home.value).toBe("4");
});

it("prono existant : tabulation sans quitter la ligne n'envoie rien", async () => {
  serverState({ home: 2, away: 1 });
  handlers["PUT /predictions/10"] = (b) => json(200, { matchId: 10, ...(b as object) });
  open();
  const home = await screen.findByLabelText("Score Lens");
  const away = screen.getByLabelText("Score Lyon");
  fireEvent.input(home, { target: { value: "3" } });
  fireEvent.focusOut(home, { relatedTarget: away });
  fireEvent.focusOut(away, { relatedTarget: home });
  await tick();
  expect(calls("PUT /predictions/10").length).toBe(0);
  fireEvent.focusOut(home, { relatedTarget: null });
  await waitFor(() => expect(putBodies()).toEqual([{ home: 3, away: 1 }]));
});

it("envois sérialisés : l'échec du premier ne fait pas revenir en arrière le dernier", async () => {
  const gates = gatedPut(serverState({ home: 2, away: 1 }));
  open();
  const home = (await screen.findByLabelText("Score Lens")) as HTMLInputElement;
  const away = screen.getByLabelText("Score Lyon") as HTMLInputElement;
  fireEvent.input(home, { target: { value: "3" } });
  fireEvent.focusOut(home); // A : 3-1
  await waitFor(() => expect(gates.length).toBe(1));
  fireEvent.input(away, { target: { value: "2" } });
  fireEvent.focusOut(away); // B : 3-2, mis en attente
  await tick();
  expect(gates.length).toBe(1);
  gates[0]!.resolve(json(500, { error: { code: "internal", message: "Erreur serveur" } }));
  await waitFor(() => expect(gates.length).toBe(2)); // B part après l'échec de A
  gates[1]!.resolve(json(200, { matchId: 10, home: 3, away: 2 }));
  await screen.findByText("✓ enregistré");
  await tick();
  expect(putBodies()).toEqual([
    { home: 3, away: 1 },
    { home: 3, away: 2 },
  ]);
  expect(home.value).toBe("3");
  expect(away.value).toBe("2");
  fireEvent.focusOut(away); // rien de nouveau : pas de troisième envoi
  await tick();
  expect(calls("PUT /predictions/10").length).toBe(2);
});

it("double appui sur l'emplacement X2 : un seul PUT", async () => {
  const g = deferred();
  handlers["PUT /sessions/1/x2/10"] = () => g.promise;
  open();
  const slot = await screen.findByRole("button", { name: "Poser le X2" });
  fireEvent.click(slot);
  fireEvent.click(slot);
  await tick();
  expect(calls("PUT /sessions/1/x2/10").length).toBe(1);
  g.resolve(json(200, { matchId: 10, x2: true }));
});

it("erreur réseau : message en français", async () => {
  handlers["PUT /predictions/10"] = () => {
    throw new TypeError("Failed to fetch");
  };
  open();
  const home = await screen.findByLabelText("Score Lens");
  const away = screen.getByLabelText("Score Lyon");
  fireEvent.input(home, { target: { value: "2" } });
  fireEvent.input(away, { target: { value: "1" } });
  fireEvent.focusOut(away);
  await screen.findByText("Connexion impossible, réessaie");
});

// --- F10 : X2 juste après la saisie, sortie sans quitter la case ---

const methodsAndPaths = () =>
  fetchMock.mock.calls
    .map(([url, init]) => `${(init as RequestInit).method} ${(url as string).replace("https://api.test", "")}`)
    .filter((k) => !k.startsWith("GET"));

it("X2 touché juste après la saisie : le prono part et aboutit avant le X2", async () => {
  const pred = deferred();
  handlers["PUT /predictions/10"] = () => pred.promise;
  handlers["PUT /sessions/1/x2/10"] = () => json(200, { matchId: 10, x2: true });
  open();
  const home = await screen.findByLabelText("Score Lens");
  const away = screen.getByLabelText("Score Lyon");
  const slot = screen.getAllByRole("button", { name: "Poser le X2" })[0]!;
  fireEvent.input(home, { target: { value: "2" } });
  fireEvent.input(away, { target: { value: "1" } });
  fireEvent.focusOut(away, { relatedTarget: slot }); // le bouton prend le focus, dans la ligne
  fireEvent.click(slot);
  await waitFor(() => expect(calls("PUT /predictions/10").length).toBe(1));
  await tick();
  expect(calls("PUT /sessions/1/x2/10").length).toBe(0); // attend la fin du prono
  pred.resolve(json(200, { matchId: 10, home: 2, away: 1 }));
  await waitFor(() => expect(calls("PUT /sessions/1/x2/10").length).toBe(1));
  expect(methodsAndPaths()).toEqual(["PUT /predictions/10", "PUT /sessions/1/x2/10"]);
  expect(screen.queryByText("Saisis d'abord ton prono")).toBeNull();
});

it("X2 avec un prono incomplet : pas d'envoi, message", async () => {
  open();
  const home = await screen.findByLabelText("Score Lens");
  fireEvent.input(home, { target: { value: "2" } });
  fireEvent.click(screen.getAllByRole("button", { name: "Poser le X2" })[0]!);
  await screen.findByText("Saisis d'abord ton prono");
  expect(methodsAndPaths()).toEqual([]);
});

it("X2 quand l'envoi du prono échoue : pas de X2, message du prono", async () => {
  handlers["PUT /predictions/10"] = () => json(500, { error: { code: "internal", message: "Erreur serveur" } });
  open();
  const home = await screen.findByLabelText("Score Lens");
  const away = screen.getByLabelText("Score Lyon");
  fireEvent.input(home, { target: { value: "2" } });
  fireEvent.input(away, { target: { value: "1" } });
  fireEvent.click(screen.getAllByRole("button", { name: "Poser le X2" })[0]!);
  await screen.findByText("Erreur serveur");
  await tick();
  expect(calls("PUT /sessions/1/x2/10").length).toBe(0);
});

it("démontage avec une saisie complète non envoyée : le prono part", async () => {
  handlers["PUT /predictions/10"] = (b) => json(200, { matchId: 10, ...(b as object) });
  const { unmount } = open();
  const home = await screen.findByLabelText("Score Lens");
  const away = screen.getByLabelText("Score Lyon");
  fireEvent.input(home, { target: { value: "2" } });
  fireEvent.input(away, { target: { value: "1" } });
  unmount();
  await waitFor(() => expect(putBodies()).toEqual([{ home: 2, away: 1 }]));
  expect((calls("PUT /predictions/10")[0]![1] as RequestInit).keepalive).toBe(true); // survit à la fermeture de la page
});

it("page masquée avec une saisie complète non envoyée : le prono part", async () => {
  handlers["PUT /predictions/10"] = (b) => json(200, { matchId: 10, ...(b as object) });
  open();
  const home = await screen.findByLabelText("Score Lens");
  const away = screen.getByLabelText("Score Lyon");
  fireEvent.input(home, { target: { value: "2" } });
  fireEvent.input(away, { target: { value: "1" } });
  fireEvent(window, new Event("pagehide"));
  await waitFor(() => expect(putBodies()).toEqual([{ home: 2, away: 1 }]));
  expect((calls("PUT /predictions/10")[0]![1] as RequestInit).keepalive).toBe(true); // survit à la fermeture de la page
});
