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



it("clôture refusée : matches_live", async () => {
  members();
  handlers["POST /admin/sessions/5/close"] = () => json(409, { error: { code: "matches_live", message: "x" } });
  vi.stubGlobal("confirm", () => true);
  open("#/admin/sessions/5");
  await screen.findByText("Zed");
  fireEvent.click(screen.getByRole("button", { name: "Clôturer la session" }));
  await screen.findByText("Un match est en cours, réessaie après le coup de sifflet final");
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


it("demandes : réinitialiser ouvre le volet", async () => {
  handlers["GET /admin/reset-requests"] = () =>
    json(200, { requests: [{ id: 1, userId: 2, phone: "+33611111111", pseudo: "Zed", requestedAt: "2026-11-20T10:00:00Z" }] });
  handlers["POST /admin/users/2/reset-password"] = () => json(200, { password: "Rst77" });
  open("#/admin/resets");
  await screen.findByText("Zed");
  fireEvent.click(screen.getByRole("button", { name: "Réinitialiser" }));
  await screen.findByText("Rst77");
});

const USERS = [
  { id: 1, phone: "+33612345678", pseudo: "Boss", role: "admin", active: true, mustChangePassword: false, sessionCount: 1, sessions: [{ id: 5, name: "Les potes" }], canInvite: false },
  { id: 2, phone: "+33611111111", pseudo: "Zed", role: "player", active: true, mustChangePassword: false, sessionCount: 1, sessions: [{ id: 5, name: "Les potes" }], canInvite: false },
  { id: 3, phone: "+33622222222", pseudo: null, role: "player", active: true, mustChangePassword: true, sessionCount: 1, sessions: [{ id: 5, name: "Les potes" }], canInvite: true },
  { id: 7, phone: "+33677777777", pseudo: "Léa", role: "player", active: true, mustChangePassword: false, sessionCount: 0, sessions: [], canInvite: false },
  { id: 8, phone: "+33688888888", pseudo: null, role: "player", active: true, mustChangePassword: true, sessionCount: 0, sessions: [], canInvite: true },
  { id: 9, phone: "+33699999999", pseudo: "Ancien", role: "player", active: false, mustChangePassword: false, sessionCount: 0, sessions: [], canInvite: false },
];

it("Parieurs : création d'un compte, volet avec le mot de passe provisoire et le message d'invitation", async () => {
  handlers["GET /admin/users"] = () => json(200, USERS);
  handlers["POST /admin/users"] = () => json(201, { user: { id: 10, phone: "+33600000010" }, password: "K7PM-RX2Q" });
  open("#/admin/users");
  fireEvent.click(await screen.findByRole("button", { name: "+ Nouveau parieur" }));
  const input = await screen.findByLabelText("Numéro de téléphone");
  await waitFor(() => expect(document.activeElement).toBe(input));
  fireEvent.input(input, { target: { value: "0600000010" } });
  fireEvent.click(screen.getByRole("button", { name: "Créer le compte" }));
  await screen.findByText("K7PM-RX2Q");
  expect(calls.find((c) => c.key === "POST /admin/users")?.body).toEqual({ phone: "0600000010" });
  expect(screen.getByText("Parieur créé")).toBeTruthy();
  const msg = document.querySelector(".volet-msg")!.textContent!;
  expect(msg).toContain("Tu es invité sur BetFriends");
  expect(msg).toContain("mot de passe : K7PM-RX2Q");
  expect(msg).not.toContain("#/join/");
});

it("Parieurs : une erreur de création reste dans le volet", async () => {
  handlers["GET /admin/users"] = () => json(200, USERS);
  handlers["POST /admin/users"] = () => json(409, { error: { code: "phone_taken", message: "Ce numéro existe déjà" } });
  open("#/admin/users");
  fireEvent.click(await screen.findByRole("button", { name: "+ Nouveau parieur" }));
  fireEvent.input(await screen.findByLabelText("Numéro de téléphone"), { target: { value: "0611111111" } });
  fireEvent.click(screen.getByRole("button", { name: "Créer le compte" }));
  const err = await screen.findByText("Ce numéro existe déjà");
  expect(err.closest('[role="dialog"]')).toBeTruthy();
});

it("Parieurs : envoyer l'invitation reprend le même mot de passe provisoire et les sessions ; copier", async () => {
  handlers["GET /admin/users"] = () => json(200, USERS);
  handlers["GET /admin/users/3/invite"] = () =>
    json(200, { phone: "+33622222222", password: "Prov42", sessions: [{ name: "Les potes", competitionCode: "FL1" }] });
  const writeText = vi.fn(async (_t: string) => {});
  vi.stubGlobal("navigator", { clipboard: { writeText } });
  open("#/admin/users");
  await screen.findByText("Zed");
  fireEvent.click(screen.getByRole("button", { name: "Actions +33622222222" }));
  fireEvent.click(await screen.findByRole("button", { name: "📨 Envoyer l'invitation" }));
  const pw = await screen.findByText("Prov42");
  expect(calls.some((c) => c.key.includes("reset-password"))).toBe(false);
  fireEvent.click(screen.getByRole("button", { name: "📋 Copier le message" }));
  await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
  const text = writeText.mock.calls[0][0];
  expect(text).toContain("mot de passe : Prov42");
  expect(text).toContain("Tes sessions : Les potes.");
  // mot de passe affiché : toucher le fond ne ferme pas, seul « Fermer » ferme
  fireEvent.click(pw.closest(".sheet-backdrop")!);
  expect(screen.getByText("Prov42")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Fermer" }));
  await waitFor(() => expect(screen.queryByText("Prov42")).toBeNull());
});

it("Parieurs : invitation indisponible quand le mot de passe a été personnalisé", async () => {
  handlers["GET /admin/users"] = () => json(200, USERS);
  open("#/admin/users");
  await screen.findByText("Zed");
  fireEvent.click(screen.getByRole("button", { name: "Actions Zed" }));
  const btn = (await screen.findByRole("button", { name: "📨 Envoyer l'invitation" })) as HTMLButtonElement;
  expect(btn.disabled).toBe(true);
  expect(screen.getByText(/Mot de passe déjà personnalisé : réinitialise-le/)).toBeTruthy();
});

it("Parieurs : réinitialiser le mot de passe, après confirmation, ouvre le volet d'invitation", async () => {
  handlers["GET /admin/users"] = () => json(200, USERS);
  handlers["POST /admin/users/2/reset-password"] = () => json(200, { password: "NewPw1" });
  vi.stubGlobal("confirm", () => true);
  open("#/admin/users");
  await screen.findByText("Zed");
  fireEvent.click(screen.getByRole("button", { name: "Actions Zed" }));
  fireEvent.click(await screen.findByRole("button", { name: "🔑 Réinitialiser le mot de passe" }));
  await screen.findByText("NewPw1");
  expect(document.querySelector(".volet-msg")!.textContent).toContain("Tes sessions : Les potes.");
});

it("Parieurs : désactivation de soi-même refusée", async () => {
  handlers["GET /admin/users"] = () => json(200, USERS);
  handlers["PATCH /admin/users/1"] = () => json(409, { error: { code: "self_deactivation", message: "x" } });
  open("#/admin/users");
  await screen.findByText("Boss");
  fireEvent.click(screen.getByRole("button", { name: "Actions Boss" }));
  fireEvent.click(await screen.findByRole("button", { name: "Désactiver le compte" }));
  await screen.findByText("Tu ne peux pas te désactiver toi-même");
});

it("Session : ajouter des parieurs existants, avec points de départ facultatifs", async () => {
  members();
  handlers["GET /admin/users"] = () => json(200, USERS);
  handlers["POST /admin/sessions/5/members"] = (b) => json(200, { userId: b.user_id, phone: "x", created: false });
  open("#/admin/sessions/5");
  await screen.findByText("Zed");
  fireEvent.click(screen.getByRole("button", { name: "+ Ajouter des parieurs" }));
  // proposés : comptes actifs pas encore membres (ni Zed ni le n° 3, ni le compte désactivé)
  await screen.findByText("Léa");
  expect(screen.getAllByRole("checkbox")).toHaveLength(3); // Boss, Léa, n° 8
  expect(screen.queryByText("Ancien")).toBeNull();
  fireEvent.click(screen.getByRole("checkbox", { name: "Léa" }));
  fireEvent.input(screen.getByLabelText("Points de départ Léa"), { target: { value: "152,5" } });
  fireEvent.click(screen.getByRole("checkbox", { name: /06 •• •• 88|88$/ }));
  fireEvent.click(screen.getByRole("button", { name: "Ajouter 2 parieurs" }));
  await waitFor(() => expect(calls.filter((c) => c.key === "POST /admin/sessions/5/members")).toHaveLength(2));
  expect(calls.filter((c) => c.key === "POST /admin/sessions/5/members").map((c) => c.body)).toEqual([
    { user_id: 7, initial_points: 152.5 },
    { user_id: 8 },
  ]);
  await waitFor(() => expect(screen.queryByText("Ajouter des parieurs", { selector: "h2" })).toBeNull());
});

it("Session : le menu d'un membre ne garde que le score de départ et le retrait", async () => {
  members();
  open("#/admin/sessions/5");
  await screen.findByText("Zed");
  fireEvent.click(screen.getAllByRole("button", { name: "Actions" })[0]);
  await screen.findByRole("button", { name: "Score de départ" });
  expect(screen.getByRole("button", { name: "Retirer de la session" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: /Réinitialiser|Renvoyer/ })).toBeNull();
});

it("Session : effacer après l'avertissement ramène à l'accueil admin", async () => {
  members();
  handlers["DELETE /admin/sessions/5"] = () => new Response(null, { status: 204 });
  const confirmFn = vi.fn((_message?: string) => true);
  vi.stubGlobal("confirm", confirmFn);
  open("#/admin/sessions/5");
  await screen.findByText("Zed");
  fireEvent.click(screen.getByRole("button", { name: "🗑 Effacer la session" }));
  await waitFor(() => expect(location.hash).toBe("#/admin"));
  expect(String(confirmFn.mock.calls[0]![0])).toContain("Effacer « Les potes »");
  expect(calls.some((c) => c.key === "DELETE /admin/sessions/5")).toBe(true);
});

it("Session : effacement annulé, rien n'est envoyé", async () => {
  members();
  vi.stubGlobal("confirm", () => false);
  open("#/admin/sessions/5");
  await screen.findByText("Zed");
  fireEvent.click(screen.getByRole("button", { name: "🗑 Effacer la session" }));
  expect(calls.some((c) => c.key === "DELETE /admin/sessions/5")).toBe(false);
});

it("Parieurs : nom provisoire à la création, affiché en attendant le pseudo", async () => {
  handlers["GET /admin/users"] = () => json(200, USERS);
  handlers["POST /admin/users"] = () => json(201, { user: { id: 10, phone: "+33600000010", label: "Jean du foot" }, password: "K7PM" });
  open("#/admin/users");
  fireEvent.click(await screen.findByRole("button", { name: "+ Nouveau parieur" }));
  fireEvent.input(await screen.findByLabelText("Numéro de téléphone"), { target: { value: "0600000010" } });
  fireEvent.input(screen.getByLabelText(/Nom provisoire/), { target: { value: " Jean du foot " } });
  fireEvent.click(screen.getByRole("button", { name: "Créer le compte" }));
  await screen.findByText("K7PM");
  expect(calls.find((c) => c.key === "POST /admin/users")?.body).toEqual({ phone: "0600000010", label: "Jean du foot" });
});

it("Parieurs : pastilles « invitation à envoyer » / « envoyée » ; copier le message la note comme envoyée", async () => {
  let list = USERS.map((u) => (u.id === 3 ? { ...u, label: "Jean", inviteSentAt: null } : u.id === 8 ? { ...u, inviteSentAt: "2026-11-24T10:00:00Z" } : u));
  handlers["GET /admin/users"] = () => json(200, list);
  handlers["GET /admin/users/3/invite"] = () => json(200, { phone: "+33622222222", password: "Prov42", sessions: [] });
  handlers["POST /admin/users/3/invite-sent"] = () => {
    list = list.map((u) => (u.id === 3 ? { ...u, inviteSentAt: "2026-11-24T12:00:00Z" } : u));
    return new Response(null, { status: 204 });
  };
  vi.stubGlobal("navigator", { clipboard: { writeText: vi.fn(async () => {}) } });
  open("#/admin/users");
  const jean = await screen.findByText("Jean");
  expect(jean.className).toContain("player-label"); // nom provisoire en italique
  const card = jean.closest("li")!;
  expect(card.textContent).toContain("invitation à envoyer");
  expect(screen.getByText(/invitation envoyée le 24\/11/)).toBeTruthy(); // compte n° 8
  fireEvent.click(screen.getByRole("button", { name: "Actions Jean" }));
  fireEvent.click(await screen.findByRole("button", { name: "📨 Envoyer l'invitation" }));
  await screen.findByText("Prov42");
  fireEvent.click(screen.getByRole("button", { name: "📋 Copier le message" }));
  await waitFor(() => expect(calls.some((c) => c.key === "POST /admin/users/3/invite-sent")).toBe(true));
  await waitFor(() => expect(screen.getByText("Jean").closest("li")!.textContent).toContain("invitation envoyée"));
});

it("Parieurs : modifier le nom provisoire d'un compte sans pseudo", async () => {
  handlers["GET /admin/users"] = () => json(200, USERS);
  handlers["PATCH /admin/users/8"] = () => json(200, { id: 8, label: "Léo" });
  open("#/admin/users");
  await screen.findByText("Zed");
  fireEvent.click(screen.getByRole("button", { name: "Actions +33688888888" }));
  fireEvent.click(await screen.findByRole("button", { name: "✏️ Nom provisoire" }));
  fireEvent.input(await screen.findByLabelText("Nom provisoire"), { target: { value: "Léo" } });
  fireEvent.click(screen.getByRole("button", { name: "Enregistrer" }));
  await waitFor(() => expect(calls.find((c) => c.key === "PATCH /admin/users/8")?.body).toEqual({ label: "Léo" }));
});
