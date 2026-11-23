import { fireEvent, render, screen, waitFor, within } from "@testing-library/preact";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { App } from "../src/app";
import { setToken } from "../src/lib/api";
import type { AdminSession, Me } from "../src/lib/types";

const baseMe = (over: Partial<Me> = {}): Me => ({
  id: 1,
  phone: "+33612345678",
  pseudo: "Boss",
  role: "admin",
  mustChangePassword: false,
  sessions: [],
  favorites: [],
  ...over,
});
const SES: AdminSession = {
  id: 5,
  name: "Les potes",
  competitionCode: "FL1",
  season: 2026,
  startMatchday: 1,
  endMatchday: 10,
  stake: "Un resto",
  x2PerPlayer: 3,
  inviteCode: "code42",
  status: "upcoming",
  memberCount: 4,
};
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

type Handler = (body: any) => Response;
let handlers: Record<string, Handler>;
let calls: { key: string; body: any }[];
beforeEach(() => {
  localStorage.clear();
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

function open(hash: string, me: Me = baseMe()) {
  handlers["GET /me"] = () => json(200, me);
  handlers["GET /admin/sessions"] ??= () => json(200, [SES]);
  handlers["GET /admin/reset-requests"] ??= () => json(200, { requests: [] });
  handlers["GET /admin/teams/mapping"] ??= () => json(200, { teams: [], unmatched: [] });
  location.hash = hash;
  return render(<App />);
}

it("un joueur non admin est redirigé vers les pronos", async () => {
  open("#/admin", baseMe({ role: "player" }));
  await waitFor(() => expect(location.hash).toBe("#/pronos"));
});

it("l'accueil affiche la pastille de demandes et les sessions", async () => {
  handlers["GET /admin/reset-requests"] = () =>
    json(200, { requests: [{ id: 1, userId: 2, phone: "+33611111111", pseudo: "Zed", requestedAt: "2026-11-20T10:00:00Z" }] });
  open("#/admin");
  await screen.findByText("1 demande de nouveau mot de passe");
  expect(await screen.findByText("Les potes")).toBeTruthy();
  expect(screen.getByText("À venir")).toBeTruthy();
});

it("la barre d'onglets reste visible en admin, onglet Admin actif, et ramène aux pronos", async () => {
  open("#/admin/users");
  const nav = await screen.findByRole("navigation", { name: "Navigation principale" });
  expect(within(nav).getByRole("link", { name: /Admin/ }).getAttribute("aria-current")).toBe("page");
  expect(within(nav).getByRole("link", { name: /Pronos/ }).getAttribute("href")).toBe("#/pronos");
});

it("la pastille des clubs reprend le nombre de non-appariés", async () => {
  handlers["GET /admin/teams/mapping"] = () => json(200, { teams: [], unmatched: ["A", "B"] });
  open("#/admin");
  const link = await screen.findByRole("link", { name: /correspondance des clubs/i });
  await waitFor(() => expect(within(link).getByText("2")).toBeTruthy());
});

it("création de session envoie le bon corps", async () => {
  handlers["POST /admin/sessions"] = () => json(201, { session: { ...SES, id: 9 } });
  open("#/admin/sessions/new");
  fireEvent.input(await screen.findByLabelText("Nom"), { target: { value: "Ma session" } });
  fireEvent.change(screen.getByLabelText("Compétition"), { target: { value: "PL" } });
  fireEvent.input(screen.getByLabelText("Journée de début"), { target: { value: "2" } });
  fireEvent.input(screen.getByLabelText("Journée de fin"), { target: { value: "12" } });
  fireEvent.input(screen.getByLabelText("Enjeu"), { target: { value: "Un verre" } });
  fireEvent.click(screen.getByRole("button", { name: "Augmenter X2" }));
  fireEvent.click(screen.getByRole("button", { name: "Créer la session" }));
  await waitFor(() => expect(location.hash).toBe("#/admin/sessions/9"));
  expect(calls.find((c) => c.key === "POST /admin/sessions")?.body).toEqual({
    name: "Ma session",
    competition_code: "PL",
    start_matchday: 2,
    end_matchday: 12,
    stake: "Un verre",
    x2_per_player: 4,
  });
});

it("création de session : la journée de fin suit le nombre de journées du championnat", async () => {
  open("#/admin/sessions/new");
  const end = (await screen.findByLabelText("Journée de fin")) as HTMLInputElement;
  expect(end.value).toBe("34"); // Ligue 1
  expect(end.max).toBe("34");
  fireEvent.change(screen.getByLabelText("Compétition"), { target: { value: "ELC" } });
  await waitFor(() => expect(end.value).toBe("46"));
  expect(end.max).toBe("46");
  expect((screen.getByLabelText("Journée de début") as HTMLInputElement).max).toBe("46");
  fireEvent.change(screen.getByLabelText("Compétition"), { target: { value: "FL1" } });
  fireEvent.input(screen.getByLabelText("Nom"), { target: { value: "X" } });
  fireEvent.input(end, { target: { value: "38" } });
  await waitFor(() => expect((screen.getByRole("button", { name: "Créer la session" }) as HTMLButtonElement).disabled).toBe(true));
});

function members(extra: any[] = []) {
  handlers["GET /admin/sessions/5/members"] = () =>
    json(200, [
      { userId: 2, phone: "+33611111111", pseudo: "Zed", joinedAt: "2026-11-01T00:00:00Z", leftAt: null, neverLoggedIn: false, initialPoints: 0 },
      { userId: 3, phone: "+33622222222", pseudo: null, joinedAt: "2026-11-01T00:00:00Z", leftAt: null, neverLoggedIn: true, initialPoints: 0 },
      ...extra,
    ]);
}

it("ajout d'un parieur : volet avec mot de passe et message ; copier", async () => {
  members();
  handlers["POST /admin/sessions/5/members"] = () => json(201, { userId: 8, phone: "+33699999999", created: true, password: "Abc123" });
  const writeText = vi.fn(async (_t: string) => {});
  vi.stubGlobal("navigator", { clipboard: { writeText } });
  open("#/admin/sessions/5");
  await screen.findByText("Zed");
  expect(screen.getByText("jamais connecté")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "+ Ajouter un parieur" }));
  fireEvent.input(await screen.findByLabelText("Numéro de téléphone"), { target: { value: "0699999999" } });
  fireEvent.click(screen.getByRole("button", { name: "Ajouter" }));
  await screen.findByText("Abc123");
  expect(calls.find((c) => c.key === "POST /admin/sessions/5/members")?.body).toEqual({ phone: "0699999999" });
  expect(screen.getByText(/Rejoins « Les potes » sur BetFriends/)).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Partager" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "📋 Copier le message" }));
  await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
  const text = writeText.mock.calls[0][0];
  expect(text).toContain("mot de passe : Abc123");
  expect(text).toContain("#/join/code42");
  await screen.findByText("Message copié");
});

it("compte existant : volet sans mot de passe", async () => {
  members();
  handlers["POST /admin/sessions/5/members"] = () => json(200, { userId: 8, phone: "+33699999999", created: false });
  open("#/admin/sessions/5");
  await screen.findByText("Zed");
  fireEvent.click(screen.getByRole("button", { name: "+ Ajouter un parieur" }));
  fireEvent.input(await screen.findByLabelText("Numéro de téléphone"), { target: { value: "0699999999" } });
  fireEvent.click(screen.getByRole("button", { name: "Ajouter" }));
  const msg = await screen.findByText(/Rejoins « Les potes »/);
  expect(msg.textContent).not.toContain("mot de passe");
});

it("clôture refusée : matches_live", async () => {
  members();
  handlers["POST /admin/sessions/5/close"] = () => json(409, { error: { code: "matches_live", message: "x" } });
  vi.stubGlobal("confirm", () => true);
  open("#/admin/sessions/5");
  await screen.findByText("Zed");
  fireEvent.click(screen.getByRole("button", { name: "Clôturer la session" }));
  await screen.findByText("Un match est en cours, réessaie après le coup de sifflet final");
});

it("réinitialiser le mot de passe d'un parieur ouvre le volet", async () => {
  members();
  handlers["POST /admin/users/2/reset-password"] = () => json(200, { password: "NewPw1" });
  open("#/admin/sessions/5");
  await screen.findByText("Zed");
  fireEvent.click(screen.getAllByRole("button", { name: "Actions" })[0]);
  fireEvent.click(await screen.findByRole("button", { name: "Réinitialiser le mot de passe" }));
  await screen.findByText("NewPw1");
});

it("renvoyer l'invitation à un parieur jamais connecté : nouveau mot de passe dans le message", async () => {
  members();
  handlers["POST /admin/users/3/reset-password"] = () => json(200, { password: "Prov42" });
  open("#/admin/sessions/5");
  await screen.findByText("Zed");
  fireEvent.click(screen.getAllByRole("button", { name: "Actions" })[1]);
  fireEvent.click(await screen.findByRole("button", { name: "Renvoyer l'invitation" }));
  await screen.findByText("Prov42");
  expect(screen.getByText("Invitation à renvoyer")).toBeTruthy();
  const msg = document.querySelector(".volet-msg")!.textContent!;
  expect(msg).toContain("#/join/");
  expect(msg).toContain("mot de passe : Prov42");
});

it("renvoyer l'invitation à un parieur déjà connecté : lien seul, mot de passe inchangé", async () => {
  members();
  open("#/admin/sessions/5");
  await screen.findByText("Zed");
  fireEvent.click(screen.getAllByRole("button", { name: "Actions" })[0]);
  fireEvent.click(await screen.findByRole("button", { name: "Renvoyer l'invitation" }));
  await screen.findByText("Invitation à renvoyer");
  const msg = document.querySelector(".volet-msg")!.textContent!;
  expect(msg).toContain("#/join/");
  expect(msg).toContain("mot de passe habituel");
  expect(calls.some((c) => c.key.includes("reset-password"))).toBe(false);
});

it("score de départ : saisi avec une virgule, envoyé en nombre, affiché sur la carte", async () => {
  members();
  let saved = 0;
  handlers["PATCH /admin/sessions/5/members/2"] = (b: any) => {
    saved = b.initial_points;
    return json(200, { userId: 2, initialPoints: saved });
  };
  open("#/admin/sessions/5");
  await screen.findByText("Zed");
  fireEvent.click(screen.getAllByRole("button", { name: "Actions" })[0]);
  fireEvent.click(await screen.findByRole("button", { name: "Score de départ" }));
  fireEvent.input(await screen.findByLabelText("Points de départ"), { target: { value: "152,5" } });
  members([]);
  handlers["GET /admin/sessions/5/members"] = () =>
    json(200, [{ userId: 2, phone: "+33611111111", pseudo: "Zed", joinedAt: "2026-11-01T00:00:00Z", leftAt: null, neverLoggedIn: false, initialPoints: 152.5 }]);
  fireEvent.click(screen.getByRole("button", { name: "Enregistrer" }));
  await screen.findByText("départ 152,5 pts");
  expect(saved).toBe(152.5);
});

it("désactivation de soi-même refusée", async () => {
  handlers["GET /admin/users"] = () =>
    json(200, [{ id: 1, phone: "+33612345678", pseudo: "Boss", role: "admin", active: true, mustChangePassword: false, sessionCount: 1 }]);
  handlers["PATCH /admin/users/1"] = () => json(409, { error: { code: "self_deactivation", message: "x" } });
  open("#/admin/users");
  await screen.findByText("Boss");
  fireEvent.click(screen.getByRole("button", { name: "Désactiver" }));
  await screen.findByText("Tu ne peux pas te désactiver toi-même");
});

it("demandes : réinitialiser ouvre le volet", async () => {
  handlers["GET /admin/reset-requests"] = () =>
    json(200, { requests: [{ id: 1, userId: 2, phone: "+33611111111", pseudo: "Zed", requestedAt: "2026-11-20T10:00:00Z" }] });
  handlers["POST /admin/users/2/reset-password"] = () => json(200, { password: "Rst77" });
  open("#/admin/resets");
  await screen.findByText("Zed");
  fireEvent.click(screen.getByRole("button", { name: "Réinitialiser" }));
  await screen.findByText("Rst77");
});

it("ajout : une erreur s'affiche dans le volet resté ouvert", async () => {
  members();
  handlers["POST /admin/sessions/5/members"] = () => json(400, { error: { code: "invalid_phone", message: "Numéro invalide" } });
  open("#/admin/sessions/5");
  await screen.findByText("Zed");
  fireEvent.click(screen.getByRole("button", { name: "+ Ajouter un parieur" }));
  fireEvent.input(await screen.findByLabelText("Numéro de téléphone"), { target: { value: "12" } });
  fireEvent.click(screen.getByRole("button", { name: "Ajouter" }));
  const err = await screen.findByText("Numéro invalide");
  expect(err.closest('[role="dialog"]')).toBeTruthy();
  expect(screen.getByLabelText("Numéro de téléphone")).toBeTruthy();
});

it("le volet d'ajout place le curseur dans le numéro de téléphone", async () => {
  members();
  open("#/admin/sessions/5");
  await screen.findByText("Zed");
  fireEvent.click(screen.getByRole("button", { name: "+ Ajouter un parieur" }));
  const input = await screen.findByLabelText("Numéro de téléphone");
  await waitFor(() => expect(document.activeElement).toBe(input));
});

it("volet avec mot de passe : toucher le fond ne le ferme pas, seul « Fermer » le ferme", async () => {
  members();
  handlers["POST /admin/sessions/5/members"] = () => json(201, { userId: 8, phone: "+33699999999", created: true, password: "Abc123" });
  open("#/admin/sessions/5");
  await screen.findByText("Zed");
  fireEvent.click(screen.getByRole("button", { name: "+ Ajouter un parieur" }));
  fireEvent.input(await screen.findByLabelText("Numéro de téléphone"), { target: { value: "0699999999" } });
  fireEvent.click(screen.getByRole("button", { name: "Ajouter" }));
  const pw = await screen.findByText("Abc123");
  fireEvent.click(pw.closest(".sheet-backdrop")!);
  expect(screen.getByText("Abc123")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Fermer" }));
  await waitFor(() => expect(screen.queryByText("Abc123")).toBeNull());
});

it("volet sans mot de passe : toucher le fond le ferme", async () => {
  members();
  handlers["POST /admin/sessions/5/members"] = () => json(200, { userId: 8, phone: "+33699999999", created: false });
  open("#/admin/sessions/5");
  await screen.findByText("Zed");
  fireEvent.click(screen.getByRole("button", { name: "+ Ajouter un parieur" }));
  fireEvent.input(await screen.findByLabelText("Numéro de téléphone"), { target: { value: "0699999999" } });
  fireEvent.click(screen.getByRole("button", { name: "Ajouter" }));
  const msg = await screen.findByText(/Rejoins « Les potes »/);
  fireEvent.click(msg.closest(".sheet-backdrop")!);
  await waitFor(() => expect(screen.queryByText(/Rejoins « Les potes »/)).toBeNull());
});
