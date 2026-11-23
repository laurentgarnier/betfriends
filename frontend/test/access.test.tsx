import { fireEvent, render, screen, waitFor } from "@testing-library/preact";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { App } from "../src/app";
import { setToken } from "../src/lib/api";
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
const err = (status: number, code: string) => json(status, { error: { code, message: "x" } });

type Handler = (body: any) => Response;
let handlers: Record<string, Handler>;
let calls: { key: string; body: any }[];

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  calls = [];
  handlers = {};
  vi.stubEnv("VITE_API_URL", "https://api.test");
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      const key = `${init.method} ${url.replace("https://api.test", "")}`;
      const body = init.body ? JSON.parse(init.body as string) : undefined;
      calls.push({ key, body });
      const h = handlers[key];
      return h ? h(body) : err(404, "not_found");
    }),
  );
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  location.hash = "";
});

function open(hash: string) {
  location.hash = hash;
  return render(<App />);
}
const type = (label: string | RegExp, value: string) => fireEvent.input(screen.getByLabelText(label), { target: { value } });

it("login OK → #/pronos", async () => {
  handlers["POST /auth/login"] = () => json(200, { token: "tok", user: ME });
  open("#/login");
  type("Téléphone", "0612345678");
  type("Mot de passe", "secret123");
  fireEvent.click(screen.getByRole("button", { name: "Se connecter" }));
  await waitFor(() => expect(location.hash).toBe("#/pronos"));
  expect(calls[0]!.body).toEqual({ phone: "0612345678", password: "secret123" });
});

it("login locked → message", async () => {
  handlers["POST /auth/login"] = () => err(423, "locked");
  open("#/login");
  type("Téléphone", "0612345678");
  type("Mot de passe", "x");
  fireEvent.click(screen.getByRole("button", { name: "Se connecter" }));
  await screen.findByText("Trop d'essais, réessaie dans 15 minutes");
});

it("login invalid_credentials → message", async () => {
  handlers["POST /auth/login"] = () => err(401, "invalid_credentials");
  open("#/login");
  type("Téléphone", "0612345678");
  type("Mot de passe", "x");
  fireEvent.click(screen.getByRole("button", { name: "Se connecter" }));
  await screen.findByText("Numéro ou mot de passe incorrect");
});

it("mustChangePassword → #/welcome", async () => {
  handlers["POST /auth/login"] = () => json(200, { token: "tok", user: { ...ME, mustChangePassword: true } });
  open("#/login");
  type("Téléphone", "0612345678");
  type("Mot de passe", "secret123");
  fireEvent.click(screen.getByRole("button", { name: "Se connecter" }));
  await waitFor(() => expect(location.hash).toBe("#/welcome"));
});

it("sans connexion, une route privée renvoie vers #/login", async () => {
  open("#/pronos");
  await waitFor(() => expect(location.hash).toBe("#/login"));
});

it("403 must_change_password global → #/welcome", async () => {
  setToken("t");
  handlers["GET /me"] = () => json(200, ME);
  open("#/pronos");
  await screen.findByText("Pronos");
  window.dispatchEvent(new Event("bf:must-change"));
  await waitFor(() => expect(location.hash).toBe("#/welcome"));
});

it("FirstLogin enchaîne les 3 étapes", async () => {
  setToken("t");
  const me: Me = {
    ...ME,
    mustChangePassword: true,
    sessions: [{ id: 1, name: "S", competitionCode: "FL1", season: 2026, startMatchday: 1, endMatchday: 5, stake: "x", left: false }],
  };
  handlers["GET /me"] = () => json(200, me);
  handlers["PATCH /me"] = () => json(200, me);
  handlers["GET /competitions/FL1/standings"] = () =>
    json(200, {
      updatedAt: null,
      table: [{ position: 1, team: { id: 7, name: "Paris SG", shortName: "PSG", crest: null }, points: 1, playedGames: 1, goalDifference: 0, won: 0, draw: 0, lost: 0, form: [] }],
    });
  handlers["PUT /me/favorites/FL1"] = () => json(200, me);
  open("#/welcome");
  await screen.findByLabelText("Nouveau mot de passe");
  type("Nouveau mot de passe", "motdepasse1");
  type("Confirmer le mot de passe", "motdepasse1");
  fireEvent.click(screen.getByRole("button", { name: "Continuer" }));
  await screen.findByLabelText("Pseudo");
  type("Pseudo", "Zizou");
  fireEvent.click(screen.getByRole("button", { name: "Continuer" }));
  const chip = await screen.findByRole("button", { name: "Paris SG" });
  // pas « club » : la classe du conteneur de la fiche club
  expect(chip.className).toBe("club-chip");
  fireEvent.click(chip);
  await waitFor(() => expect(location.hash).toBe("#/pronos"));
  expect(calls.filter((c) => c.key === "PATCH /me").map((c) => c.body)).toEqual([{ password: "motdepasse1" }, { pseudo: "Zizou" }]);
  expect(calls.find((c) => c.key === "PUT /me/favorites/FL1")!.body).toEqual({ team_id: 7 });
});

it("FirstLogin : mots de passe différents → bouton désactivé", async () => {
  setToken("t");
  handlers["GET /me"] = () => json(200, { ...ME, mustChangePassword: true });
  open("#/welcome");
  await screen.findByLabelText("Nouveau mot de passe");
  type("Nouveau mot de passe", "motdepasse1");
  type("Confirmer le mot de passe", "autrechose1");
  expect((screen.getByRole("button", { name: "Continuer" }) as HTMLButtonElement).disabled).toBe(true);
});

it("FirstLogin : pseudo pris → message", async () => {
  setToken("t");
  handlers["GET /me"] = () => json(200, { ...ME, mustChangePassword: true });
  handlers["PATCH /me"] = (b) => (b.pseudo ? err(409, "pseudo_taken") : json(200, ME));
  open("#/welcome");
  await screen.findByLabelText("Nouveau mot de passe");
  type("Nouveau mot de passe", "motdepasse1");
  type("Confirmer le mot de passe", "motdepasse1");
  fireEvent.click(screen.getByRole("button", { name: "Continuer" }));
  await screen.findByLabelText("Pseudo");
  type("Pseudo", "Zizou");
  fireEvent.click(screen.getByRole("button", { name: "Continuer" }));
  await screen.findByText("Ce pseudo est déjà pris");
});

it("Join affiche l'enjeu en texte brut et mémorise le code", async () => {
  handlers["GET /join/abc"] = () => json(200, { name: "Les potes", competitionCode: "FL1", stake: "<b>une bière</b>" });
  const { container } = open("#/join/abc");
  await screen.findByText("<b>une bière</b>");
  expect(container.querySelector("b")).toBeNull();
  expect(sessionStorage.getItem("bf.join")).toBe("abc");
  fireEvent.click(screen.getByRole("button", { name: "Se connecter" }));
  await waitFor(() => expect(location.hash).toBe("#/login"));
});

it("rechargement entre mot de passe et pseudo : /welcome s'ouvre sur l'étape pseudo", async () => {
  setToken("t");
  const me: Me = { ...ME, pseudo: null, mustChangePassword: false };
  handlers["GET /me"] = () => json(200, me);
  handlers["PATCH /me"] = () => json(200, { ...me, pseudo: "Zizou" });
  open("#/pronos");
  await screen.findByLabelText("Pseudo");
  expect(location.hash).toBe("#/welcome");
  type("Pseudo", "Zizou");
  handlers["GET /me"] = () => json(200, { ...me, pseudo: "Zizou" });
  fireEvent.click(screen.getByRole("button", { name: "Continuer" }));
  await waitFor(() => expect(location.hash).toBe("#/pronos"));
});

it("Join code inconnu", async () => {
  handlers["GET /join/zzz"] = () => err(404, "not_found");
  open("#/join/zzz");
  await screen.findByText("Lien d'invitation invalide");
});

it("Reset affiche toujours le même message, même si l'API répond 400", async () => {
  handlers["POST /auth/reset-request"] = () => err(400, "bad_request");
  open("#/reset");
  type("Téléphone", "0612345678");
  fireEvent.click(screen.getByRole("button", { name: "Envoyer" }));
  await screen.findByText("Ta demande a été transmise à l'administrateur, il te communiquera un nouveau mot de passe");
});

it("lien d'invitation ouvert sur iPhone : l'aide à l'installation s'affiche au-dessus de la session", async () => {
  Object.defineProperty(navigator, "userAgent", {
    value: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1",
    configurable: true,
  });
  try {
    handlers["GET /join/abc"] = () => json(200, { name: "Les potes", competitionCode: "FL1", stake: "" });
    open("#/join/abc");
    expect(await screen.findByText("Installe l'appli en 3 gestes")).toBeTruthy();
    expect(await screen.findByRole("button", { name: "Se connecter" })).toBeTruthy();
    expect(localStorage.getItem("bf.installShown")).toBe("1"); // pas de seconde invitation après la connexion
    fireEvent.click(screen.getByRole("button", { name: "Plus tard" }));
    await waitFor(() => expect(screen.queryByText("Installe l'appli en 3 gestes")).toBeNull());
  } finally {
    Object.defineProperty(navigator, "userAgent", { value: "jsdom", configurable: true });
  }
});
