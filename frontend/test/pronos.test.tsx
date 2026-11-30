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
  // horloge figée avant les matchs d'exemple (le téléphone verrouille un match dès son heure passée)
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-27T12:00:00Z"));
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
  vi.useRealTimers();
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
  expect(items).toEqual(["121 pts", "N33 pts", "234 pts"]); // issue (ligne de la forme) + cote (ligne des noms)
  expect(screen.getByText("VENDREDI 27 NOVEMBRE")).toBeTruthy();
  expect(screen.getByText("SAMEDI 28 NOVEMBRE")).toBeTruthy();
  expect(screen.getByText("20:45")).toBeTruthy();
  // club suivi : Lens
  expect(screen.getByText("Lens").closest(".match-row")!.className).toContain("fav");
  // compte aussi pour : session 2 (active, même compétition, journée couverte), pas la 3 (quittée)
  expect(screen.getAllByText("compte aussi pour : Les collègues").length).toBe(2);
});

it("affiche la forme des deux clubs sous leurs noms", async () => {
  const row = (id: number, name: string, form: string[]) => ({
    position: 1, team: team(id, name), points: 0, playedGames: 5, goalDifference: 0, won: 0, draw: 0, lost: 0, form,
  });
  handlers["GET /competitions/FL1/standings"] = () =>
    json(200, { updatedAt: null, table: [row(100, "Lens", ["V", "V", "N", "D", "V"]), row(101, "Lyon", ["D", "N"])] });
  open();
  const lensRow = (await screen.findByText("Lens")).closest(".match-row") as HTMLElement;
  await waitFor(() => expect(within(lensRow).getByRole("img", { name: "Forme : V V N D V" })).toBeTruthy());
  expect(within(lensRow).getByRole("img", { name: "Forme : D N" })).toBeTruthy();
  // pas de classement connu pour PSG / Nantes → pas de pastilles
  const psgRow = screen.getByText("PSG").closest(".match-row") as HTMLElement;
  expect(within(psgRow).queryByRole("img", { name: /^Forme/ })).toBeNull();
});

it("affiche le classement des clubs entre parenthèses", async () => {
  const row = (position: number, id: number, name: string) => ({
    position, team: team(id, name), points: 0, playedGames: 5, goalDifference: 0, won: 0, draw: 0, lost: 0, form: [],
  });
  handlers["GET /competitions/FL1/standings"] = () =>
    json(200, { updatedAt: null, table: [row(3, 100, "Lens"), row(12, 101, "Lyon")] });
  open();
  const lensRow = (await screen.findByText("Lens")).closest(".match-row") as HTMLElement;
  await within(lensRow).findByText("(3)");
  expect(within(lensRow).getByText("(12)")).toBeTruthy();
  const psgRow = screen.getByText("PSG").closest(".match-row") as HTMLElement;
  expect(within(psgRow).queryByText(/^\(\d+\)$/)).toBeNull();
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

it("une seule case effacée sur un prono enregistré : en quittant la ligne, le prono est supprimé", async () => {
  handlers["GET /sessions/1/matchdays/14"] = () => json(200, view([{ ...M10, myPrediction: { home: 2, away: 1 } }, M11]));
  handlers["DELETE /predictions/10"] = () => json(204, null);
  open();
  const home = (await screen.findByLabelText("Score Lens")) as HTMLInputElement;
  expect(home.value).toBe("2");
  fireEvent.input(home, { target: { value: "" } });
  fireEvent.focusOut(home); // on quitte la ligne avec « – : 1 »
  await waitFor(() => expect(calls("DELETE /predictions/10").length).toBe(1));
  expect(calls("PUT /predictions/10").length).toBe(0);
  await screen.findByText("✓ prono effacé");
});

it("case effacée puis retapée sans quitter la ligne : simple modification", async () => {
  handlers["GET /sessions/1/matchdays/14"] = () => json(200, view([{ ...M10, myPrediction: { home: 2, away: 1 } }, M11]));
  handlers["PUT /predictions/10"] = (b) => json(200, { matchId: 10, ...(b as object) });
  open();
  const home = (await screen.findByLabelText("Score Lens")) as HTMLInputElement;
  const away = screen.getByLabelText("Score Lyon");
  fireEvent.input(home, { target: { value: "" } });
  fireEvent.focusOut(home, { relatedTarget: away }); // on reste dans la ligne
  fireEvent.input(home, { target: { value: "3" } });
  fireEvent.focusOut(away);
  await waitFor(() => expect(calls("PUT /predictions/10").length).toBe(1));
  expect(calls("DELETE /predictions/10").length).toBe(0);
});

it("case effacée sans prono enregistré : rien n'est envoyé", async () => {
  open();
  const home = (await screen.findByLabelText("Score Lens")) as HTMLInputElement;
  fireEvent.input(home, { target: { value: "2" } });
  fireEvent.input(home, { target: { value: "" } });
  fireEvent.focusOut(home);
  await new Promise((r) => setTimeout(r, 20));
  expect(calls("DELETE /predictions/10").length).toBe(0);
});

it("toucher une case remplie : la valeur est sélectionnée même si le toucher replace le curseur ; un 2e toucher non", async () => {
  handlers["GET /sessions/1/matchdays/14"] = () => json(200, view([{ ...M10, myPrediction: { home: 2, away: 1 } }]));
  open();
  const lens = (await screen.findByLabelText("Score Lens")) as HTMLInputElement;
  await waitFor(() => expect(lens.value).toBe("2"));
  lens.focus();
  lens.setSelectionRange(1, 1); // iOS : le relâchement du doigt place le curseur
  fireEvent.click(lens);
  expect([lens.selectionStart, lens.selectionEnd]).toEqual([0, 1]);
  lens.setSelectionRange(1, 1); // 2e toucher : curseur en fin de valeur, pour ajouter un chiffre
  fireEvent.click(lens);
  expect([lens.selectionStart, lens.selectionEnd]).toEqual([1, 1]);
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

it("match verrouillé : score réel, mon prono au centre avec ses points, bouton vers les pronos des autres", async () => {
  open();
  await screen.findByText("63'");
  expect(screen.queryByLabelText("Score PSG")).toBeNull();
  const mine = screen.getByLabelText("Ton prono");
  expect(mine.textContent).toContain("TON PRONO");
  expect(mine.textContent).toContain("1 – 0");
  expect(mine.textContent).toContain("+17 pts provisoires");
  expect(screen.getByText("2 – 0").className).toContain("real-score");
  expect(screen.getByText("2 – 0").closest(".match-row")!.className).toContain("live");
  // pas d'emplacement X2 sur un match verrouillé
  expect(screen.getAllByRole("button", { name: "Poser le X2" }).length).toBe(1);
  fireEvent.click(screen.getByRole("button", { name: "👥 Voir les pronos des autres (2) ›" }));
  const sheet = await screen.findByRole("dialog");
  expect(within(sheet).getByText("Bob")).toBeTruthy();
  expect(within(sheet).getByText("3-1")).toBeTruthy();
  expect(within(sheet).getByText("toi")).toBeTruthy(); // ma ligne aussi
});

it("pronos des autres : points selon le score actuel, X2, triés, joueurs sans prono en bas", async () => {
  const locked = {
    ...M11,
    myPoints: { total: 17, provisional: true },
    myX2: true,
    others: [
      { pseudo: "Bob", home: 3, away: 1, points: { total: 12, provisional: true }, x2: false },
      { pseudo: "Léa", home: 2, away: 0, points: { total: 68, provisional: true }, x2: true },
      { pseudo: "Julie", home: null, away: null, points: null, x2: false },
    ],
  };
  handlers["GET /sessions/1/matchdays/14"] = () => json(200, view([locked]));
  open();
  fireEvent.click(await screen.findByRole("button", { name: /Voir les pronos des autres \(3\)/ }));
  const sheet = await screen.findByRole("dialog");
  const rows = Array.from(sheet.querySelectorAll("tbody tr")).map((tr) =>
    Array.from(tr.querySelectorAll("td")).map((td) => td.textContent),
  );
  expect(rows).toEqual([
    ["Léa", "2-0", "+68X2"],
    ["Zizoutoi", "1-0", "+17X2"],
    ["Bob", "3-1", "+12"],
    ["Julie", "—", "pas de prono"],
  ]);
  expect(within(sheet).getByText(/Points provisoires selon le score actuel/)).toBeTruthy();
});

it("carte de match : blasons et cases en haut, noms et cotes dessous, X2 et heure à gauche", async () => {
  handlers["GET /sessions/1/matchdays/14"] = () => json(200, view([{ ...M10, myPrediction: { home: 2, away: 1 } }]));
  open();
  const odds = await screen.findByRole("list", { name: "Cotes Lens - Lyon" });
  const row = odds.closest(".match-row")! as HTMLElement;
  expect(row.querySelector(".mr-name.home")!.textContent).toBe("⭐Lens"); // club suivi : étoile devant le nom
  expect(row.querySelector(".mr-name.away")!.textContent).toBe("Lyon");
  const score = row.querySelector(".mr-score")! as HTMLElement;
  expect(within(score).getByLabelText("Score Lens")).toBeTruthy();
  expect(within(score).getByLabelText("Score Lyon")).toBeTruthy();
  // colonne de gauche : le X2 au-dessus de l'heure
  const side = row.querySelector(".mr-side")! as HTMLElement;
  expect(side.querySelector(".mr-time")!.textContent).toBe("20:45");
  expect(within(side).getByRole("button", { name: "Poser le X2" })).toBeTruthy();
  const items = within(odds).getAllByRole("listitem");
  expect(items.map((li) => li.querySelector(".odd-k")!.textContent)).toEqual(["1", "N", "2"]);
  expect(items.map((li) => li.querySelector(".odd-v")!.textContent)).toEqual(["21 pts", "33 pts", "34 pts"]);
  expect(items.map((li) => li.className)).toEqual(["mine", "", ""]);
});


it("cotes sans points potentiels : tiret", async () => {
  handlers["GET /sessions/1/matchdays/14"] = () => json(200, view([{ ...M10, potential: null }]));
  open();
  const odds = await screen.findByRole("list", { name: "Cotes Lens - Lyon" });
  expect(within(odds).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["1–", "N–", "2–"]);
});

it("match terminé : « Terminé » à la place de l'heure, score réel", async () => {
  const done: MatchdayMatch = { ...M11, status: "FINISHED", liveMinute: null, myPoints: { total: 34, provisional: false } };
  handlers["GET /sessions/1/matchdays/14"] = () => json(200, view([done]));
  open();
  const t = await screen.findByText("Terminé");
  const row = t.closest(".match-row")!;
  expect(row.className).not.toContain("live");
  expect(screen.queryByText("63'")).toBeNull();
  expect(within(row as HTMLElement).getByText("2 – 0")).toBeTruthy();
  expect(within(row as HTMLElement).getByText("+34 pts")).toBeTruthy();
});

it("match verrouillé sans score ni prono : tiret et « pas de prono »", async () => {
  const started: MatchdayMatch = { ...M11, homeScore: null, awayScore: null, myPrediction: null, myPoints: undefined, others: undefined };
  handlers["GET /sessions/1/matchdays/14"] = () => json(200, view([started]));
  open();
  await screen.findByText("pas de prono");
  expect(document.querySelector(".real-score")!.textContent).toBe("–");
});

it("pastille X2 : posée, disponible, ou emplacement invisible (verrouillé sans X2)", async () => {
  const placed: MatchdayMatch = { ...M10, id: 12, home: team(110, "Rennes"), away: team(111, "Brest"), myPrediction: { home: 1, away: 0 }, myX2: true };
  const lockedX2: MatchdayMatch = { ...M11, id: 13, home: team(112, "Nice"), away: team(113, "Metz"), myX2: true };
  // disponible : aucune autre pastille posée dans la journée
  handlers["GET /sessions/1/matchdays/14"] = () => json(200, view([M10, M11]));
  const { unmount } = open();
  const slot = await screen.findByRole("button", { name: "Poser le X2" });
  expect(slot.className).toContain("x2-pill slot");
  expect(slot.textContent).toBe("X2");
  // M11 (verrouillé, sans X2) : emplacement invisible de même largeur, pas de bouton
  const psgRow = screen.getByText("PSG").closest(".match-row")!;
  const none = psgRow.querySelector(".mr-joker .x2-pill.none")!;
  expect(none).toBeTruthy();
  expect(none.getAttribute("aria-hidden")).toBe("true");
  expect(within(psgRow as HTMLElement).queryByRole("button", { name: /X2/ })).toBeNull();
  unmount();

  // posée : pastille or (bouton pour retirer) ; posée sur un match verrouillé : pastille simple
  handlers["GET /sessions/1/matchdays/14"] = () => json(200, view([placed, lockedX2, M10]));
  open();
  const remove = await screen.findByRole("button", { name: "Retirer le X2" });
  expect(remove.className).toContain("x2-pill placed");
  expect(remove.textContent).toBe("X2");
  const niceRow = screen.getByText("Nice").closest(".match-row")!;
  const band = niceRow.querySelector(".x2-pill.placed")!;
  expect(band.tagName).toBe("SPAN");
  expect(band.textContent).toBe("X2");
  // X2 déjà posé dans la journée : plus d'emplacement disponible ailleurs
  expect(screen.queryByRole("button", { name: "Poser le X2" })).toBeNull();
  expect(screen.getByText("Lens").closest(".match-row")!.querySelector(".x2-pill.none")).toBeTruthy();
});

it("un chiffre saisi passe à la case suivante, d'un match à l'autre ; la dernière case enregistre", async () => {
  const two = [
    { ...M10, myPrediction: null },
    { ...M10, id: 20, kickoffUtc: "2026-11-27T21:00:00Z", home: team(120, "Lille"), away: team(121, "Nice"), myPrediction: null },
  ];
  handlers["GET /sessions/1/matchdays/14"] = () => json(200, view(two));
  handlers["PUT /predictions/10"] = (b) => json(200, { matchId: 10, ...(b as object) });
  handlers["PUT /predictions/20"] = (b) => json(200, { matchId: 20, ...(b as object) });
  open();
  const lens = await screen.findByLabelText("Score Lens");
  lens.focus();
  fireEvent.input(lens, { target: { value: "2" } });
  expect(document.activeElement).toBe(screen.getByLabelText("Score Lyon"));
  fireEvent.input(screen.getByLabelText("Score Lyon"), { target: { value: "1" } });
  expect(document.activeElement).toBe(screen.getByLabelText("Score Lille"));
  await waitFor(() => expect(calls("PUT /predictions/10").length).toBe(1)); // quitter la ligne enregistre
  fireEvent.input(screen.getByLabelText("Score Lille"), { target: { value: "0" } });
  const nice = screen.getByLabelText("Score Nice");
  expect(document.activeElement).toBe(nice);
  fireEvent.input(nice, { target: { value: "3" } });
  expect(document.activeElement).not.toBe(nice); // dernière case : le clavier se ferme
  await waitFor(() => expect(calls("PUT /predictions/20").length).toBe(1));
  expect(JSON.parse(calls("PUT /predictions/20")[0]![1].body as string)).toEqual({ home: 0, away: 3 });
});

it("un second chiffre ajouté en revenant sur la case n'avance plus", async () => {
  open();
  const lens = await screen.findByLabelText("Score Lens");
  lens.focus();
  fireEvent.input(lens, { target: { value: "1" } });
  lens.focus(); // retour sur la case
  fireEvent.input(lens, { target: { value: "12" } });
  expect(document.activeElement).toBe(lens);
  expect((lens as HTMLInputElement).value).toBe("12");
});

it("entrer dans une case déjà remplie sélectionne sa valeur ; une frappe la remplace", async () => {
  handlers["GET /sessions/1/matchdays/14"] = () => json(200, view([{ ...M10, myPrediction: { home: 2, away: 1 } }]));
  open();
  const lens = (await screen.findByLabelText("Score Lens")) as HTMLInputElement;
  await waitFor(() => expect(lens.value).toBe("2"));
  lens.focus();
  await waitFor(() => expect([lens.selectionStart, lens.selectionEnd]).toEqual([0, 1]));
  fireEvent.input(lens, { target: { value: "3" } }); // la sélection est remplacée
  expect(lens.value).toBe("3");
  expect(document.activeElement).toBe(screen.getByLabelText("Score Lyon")); // et on passe à la case suivante
  const lyon = screen.getByLabelText("Score Lyon") as HTMLInputElement;
  await waitFor(() => expect([lyon.selectionStart, lyon.selectionEnd]).toEqual([0, 1]));
});

it("case vide : rien à sélectionner", async () => {
  open();
  const lens = (await screen.findByLabelText("Score Lens")) as HTMLInputElement;
  lens.focus();
  await new Promise((r) => setTimeout(r, 0));
  expect(lens.value).toBe("");
});

it("club suivi à l'extérieur : l'étoile est devant le club suivi, pas devant celui qui reçoit", async () => {
  handlers["GET /me"] = () => json(200, { ...ME, favorites: [{ competitionCode: "FL1", teamId: 101 }] }); // Lyon
  open();
  const row = (await screen.findByText("Lyon")).closest(".match-row") as HTMLElement;
  expect(row.className).toContain("fav");
  expect(row.querySelector(".mr-name.away")!.textContent).toBe("⭐Lyon");
  expect(row.querySelector(".mr-name.home")!.textContent).toBe("Lens");
});

it("journée passée : le match de mon club passe en tête, sous « Ton club »", async () => {
  const early = { ...M11, id: 30, kickoffUtc: "2026-11-20T18:00:00Z", status: "FINISHED" as const, liveMinute: null };
  const fav = { ...M10, id: 31, kickoffUtc: "2026-11-22T20:00:00Z", status: "FINISHED" as const, locked: true, homeScore: 1, awayScore: 0 };
  handlers["GET /sessions/1/matchdays/13"] = () => json(200, { ...view([early, fav]), matchday: 13 });
  open("#/pronos?matchday=13");
  const favSection = await screen.findByRole("region", { name: "Ton club" });
  expect(favSection.textContent).toContain("Lens");
  const names = Array.from(document.querySelectorAll(".match-row .mr-name.home")).map((e) => e.textContent);
  expect(names).toEqual(["⭐Lens", "PSG"]); // mon club d'abord, malgré l'heure
  expect(document.querySelectorAll(".match-row")).toHaveLength(2); // pas en double
});

it("journée à venir ou en cours : ordre chronologique, pas de bloc « Ton club »", async () => {
  const other = { ...M10, id: 32, kickoffUtc: "2026-11-27T17:00:00Z", home: team(120, "Lille"), away: team(121, "Nice") };
  handlers["GET /sessions/1/matchdays/14"] = () => json(200, view([M10, other]));
  open();
  await screen.findByText("Lens");
  expect(screen.queryByRole("region", { name: "Ton club" })).toBeNull();
  const names = Array.from(document.querySelectorAll(".match-row .mr-name.home")).map((e) => e.textContent);
  expect(names).toEqual(["Lille", "⭐Lens"]);
});

it("heure du coup d'envoi passée : la ligne se verrouille sur le téléphone sans attendre le serveur", async () => {
  vi.setSystemTime(new Date("2026-11-27T19:46:00Z")); // Lens - Lyon a commencé à 19:45, la vue dit encore « ouvert »
  open();
  await screen.findByText("Lens");
  expect(screen.queryByLabelText("Score Lens")).toBeNull();
  expect(screen.getAllByLabelText("Ton prono").length).toBeGreaterThan(0);
});

it("retour dans l'appli après plus de 30 s : la journée est rechargée aussitôt", async () => {
  open();
  await screen.findByText("Lens");
  const count = () => calls("GET /sessions/1/matchdays/14").length;
  const before = count();
  vi.setSystemTime(new Date("2026-11-27T12:05:00Z"));
  fireEvent(document, new Event("visibilitychange"));
  await waitFor(() => expect(count()).toBe(before + 1));
  // moins de 30 s plus tard : pas de nouvel appel
  vi.setSystemTime(new Date("2026-11-27T12:05:10Z"));
  fireEvent(window, new Event("focus"));
  await new Promise((r) => setTimeout(r, 20));
  expect(count()).toBe(before + 1);
});

it("pendant le direct : heure de la dernière mise à jour affichée", async () => {
  open();
  await screen.findByText("63'");
  expect(await screen.findByText(/Mis à jour à \d\d:\d\d/)).toBeTruthy();
});

const swipe = (el: Element, from: [number, number], to: [number, number]) => {
  fireEvent.touchStart(el, { touches: [{ clientX: from[0], clientY: from[1] }] });
  fireEvent.touchMove(el, { touches: [{ clientX: (from[0] + to[0]) / 2, clientY: (from[1] + to[1]) / 2 }] });
  fireEvent.touchMove(el, { touches: [{ clientX: to[0], clientY: to[1] }] });
  fireEvent.touchEnd(el, { changedTouches: [{ clientX: to[0], clientY: to[1] }] });
};

it("glisser vers la gauche : journée suivante ; vers la droite : précédente", async () => {
  open();
  const row = (await screen.findByText("Lens")).closest(".match-row")!;
  swipe(row, [300, 400], [150, 410]);
  expect(location.hash).toBe("#/pronos?matchday=15");
  swipe(document.querySelector(".swipe-nav")!, [100, 400], [260, 395]);
  expect(location.hash).toBe("#/pronos?matchday=13");
});

it("glissement vertical, trop court, ou commencé sur une case de score : pas de changement de journée", async () => {
  open();
  await screen.findByText("Lens");
  const nav = document.querySelector(".swipe-nav")!;
  swipe(nav, [200, 400], [170, 200]); // défilement vertical
  swipe(nav, [200, 400], [170, 402]); // trop court
  swipe(screen.getByLabelText("Score Lens"), [300, 400], [100, 400]); // sur une case
  expect(location.hash).toBe("#/pronos");
});

it("compteurs de pronos et de X2", async () => {
  const nine = Array.from({ length: 9 }, (_, i) => ({ ...M10, id: 200 + i, home: team(300 + i, `Dom${i}`), away: team(400 + i, `Ext${i}`) }));
  handlers["GET /sessions/1/matchdays/14"] = () => json(200, view(nine));
  open();
  await screen.findByText("Journée 14 · 6/9 pronos");
  // compteur X2 dans l'en-tête, plus dans la barre de journée
  const counter = await screen.findByLabelText("Bonus X2 : il en reste 2 sur 3");
  expect(counter.closest(".app-header")).toBeTruthy();
  expect(counter.textContent).toBe("X2reste 2/3");
  expect(counter.className).not.toContain("empty");
  expect(document.querySelector(".md-bar")!.textContent).not.toContain("X2");
});

it("compteur X2 grisé quand il n'en reste plus", async () => {
  handlers["GET /sessions/1/matchdays/14"] = () => json(200, { ...view([M10]), x2Left: 0 });
  open();
  const counter = await screen.findByLabelText("Bonus X2 : il en reste 0 sur 3");
  expect(counter.className).toContain("is-empty");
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
  fireEvent.input(away, { target: { value: "12" } }); // deux chiffres : pas de saut, la case garde le focus
  unmount();
  await waitFor(() => expect(putBodies()).toEqual([{ home: 2, away: 12 }]));
  expect((calls("PUT /predictions/10")[0]![1] as RequestInit).keepalive).toBe(true); // survit à la fermeture de la page
});

it("page masquée avec une saisie complète non envoyée : le prono part", async () => {
  handlers["PUT /predictions/10"] = (b) => json(200, { matchId: 10, ...(b as object) });
  open();
  const home = await screen.findByLabelText("Score Lens");
  const away = screen.getByLabelText("Score Lyon");
  fireEvent.input(home, { target: { value: "2" } });
  fireEvent.input(away, { target: { value: "12" } }); // deux chiffres : pas de saut, la case garde le focus
  fireEvent(window, new Event("pagehide"));
  await waitFor(() => expect(putBodies()).toEqual([{ home: 2, away: 12 }]));
  expect((calls("PUT /predictions/10")[0]![1] as RequestInit).keepalive).toBe(true); // survit à la fermeture de la page
});
