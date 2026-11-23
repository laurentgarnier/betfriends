import { fireEvent, render, screen, waitFor } from "@testing-library/preact";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { App } from "../src/app";
import { setToken } from "../src/lib/api";
import type { Me } from "../src/lib/types";

const ME: Me = {
  id: 1,
  phone: "+33612345678",
  pseudo: "Boss",
  role: "admin",
  mustChangePassword: false,
  sessions: [],
  favorites: [],
};
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const team = (id: number, name: string) => ({ id, name, shortName: name, tla: name.slice(0, 3), crest: null });
const MATCH = {
  id: 9,
  matchday: 3,
  kickoffUtc: "2026-11-20T20:00:00Z",
  status: "FINISHED",
  liveMinute: null,
  home: team(1, "Lens"),
  away: team(2, "Nice"),
  homeScore: 1,
  awayScore: 1,
};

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

function open(hash: string) {
  handlers["GET /me"] = () => json(200, ME);
  location.hash = hash;
  return render(<App />);
}

async function openMatch() {
  handlers["GET /competitions/FL1/matches?matchday=3"] = () => json(200, { matchday: 3, matches: [MATCH] });
  open("#/admin/matches");
  fireEvent.input(await screen.findByLabelText("Journée"), { target: { value: "3" } });
  fireEvent.click(screen.getByText("Afficher"));
  fireEvent.click(await screen.findByText("Lens – Nice"));
}

it("la correction n'envoie que les champs modifiés", async () => {
  handlers["PATCH /admin/matches/9"] = () => json(200, { match: MATCH });
  await openMatch();
  expect(screen.getByText(/arrête la mise à jour automatique du score de ce match/)).toBeTruthy();
  fireEvent.input(screen.getByLabelText("Score domicile"), { target: { value: "2" } });
  fireEvent.click(screen.getByText("Enregistrer"));
  await waitFor(() => expect(calls.some((c) => c.key === "PATCH /admin/matches/9")).toBe(true));
  expect(calls.find((c) => c.key === "PATCH /admin/matches/9")!.body).toEqual({ homeScore: 2, awayScore: 1 });
});

it("empty_patch affiche « Rien à corriger »", async () => {
  handlers["PATCH /admin/matches/9"] = () => json(400, { error: { code: "empty_patch", message: "Aucun champ" } });
  await openMatch();
  fireEvent.click(screen.getByText("Enregistrer"));
  expect(await screen.findByText("Rien à corriger")).toBeTruthy();
});

it("un nom de correspondance vidé est envoyé à null", async () => {
  handlers["GET /admin/teams/mapping"] = () =>
    json(200, { teams: [{ id: 4, name: "Lens", sportapiName: "RC Lens", oddsName: null }], unmatched: ["Foo FC"] });
  handlers["PATCH /admin/teams/4"] = () => json(200, { id: 4, name: "Lens", sportapiName: null, oddsName: null });
  open("#/admin/teams");
  expect(await screen.findByText("Foo FC")).toBeTruthy();
  const input = await screen.findByLabelText("Nom SportAPI Lens");
  fireEvent.input(input, { target: { value: "" } });
  fireEvent.click(screen.getByLabelText("Enregistrer Lens"));
  await waitFor(() => expect(calls.some((c) => c.key === "PATCH /admin/teams/4")).toBe(true));
  expect(calls.find((c) => c.key === "PATCH /admin/teams/4")!.body).toEqual({ sportapi_name: null });
});

it("le nom affiché d'un club est envoyé, le nom court officiel sert d'indication", async () => {
  handlers["GET /admin/teams/mapping"] = () =>
    json(200, { teams: [{ id: 5, name: "Olympique Lyonnais", shortName: "Lyon", displayName: null, sportapiName: null, oddsName: null }], unmatched: [] });
  handlers["PATCH /admin/teams/5"] = () => json(200, {});
  open("#/admin/teams");
  const input = (await screen.findByLabelText("Nom affiché Olympique Lyonnais")) as HTMLInputElement;
  expect(input.placeholder).toBe("Lyon");
  fireEvent.input(input, { target: { value: " OL " } });
  fireEvent.click(screen.getByLabelText("Enregistrer Olympique Lyonnais"));
  await waitFor(() => expect(calls.find((c) => c.key === "PATCH /admin/teams/5")?.body).toEqual({ display_name: "OL" }));
});

it("« Tout est OK » efface les alertes de correspondance", async () => {
  let unmatched = ["club inconnu: Foo"];
  handlers["GET /admin/teams/mapping"] = () => json(200, { teams: [], unmatched });
  handlers["DELETE /admin/teams/unmatched"] = () => {
    unmatched = [];
    return json(200, { deleted: 1 });
  };
  open("#/admin/teams");
  fireEvent.click(await screen.findByRole("button", { name: /Tout est OK/ }));
  await waitFor(() => expect(screen.queryByText("club inconnu: Foo")).toBeNull());
  expect(calls.some((c) => c.key === "DELETE /admin/teams/unmatched")).toBe(true);
});

it("« Vider le journal » demande confirmation puis vide le journal", async () => {
  let entries = [{ id: 1, job: "odds", startedAt: "2026-11-20T10:00:00Z", ok: false, detail: "club inconnu: Foo" }];
  handlers["GET /admin/sync-log?limit=50"] = () => json(200, { entries });
  handlers["DELETE /admin/sync-log"] = () => {
    entries = [];
    return json(200, { deleted: 1 });
  };
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
  try {
    open("#/admin/sync");
    fireEvent.click(await screen.findByRole("button", { name: "Vider le journal" }));
    await screen.findByText("Journal vide");
    expect(confirm).toHaveBeenCalled();
    expect(calls.some((c) => c.key === "DELETE /admin/sync-log")).toBe(true);
  } finally {
    confirm.mockRestore();
  }
});

it("la synchro cotes appelle POST /admin/sync/odds", async () => {
  handlers["GET /admin/sync-log?limit=50"] = () =>
    json(200, {
      entries: [
        { id: 1, job: "odds", startedAt: "2026-11-20T10:00:00Z", ok: false, detail: "quota" },
        { id: 2, job: "live", startedAt: "2026-11-20T09:00:00Z", ok: true, detail: null },
      ],
    });
  handlers["POST /admin/sync/odds"] = () => json(200, { job: "odds", results: [{ code: "FL1", season: 2026 }] });
  open("#/admin/sync");
  const row = await screen.findByText("quota");
  expect(row.closest("li")!.className).toContain("fail");
  fireEvent.click(screen.getByText("Cotes"));
  await waitFor(() => expect(calls.some((c) => c.key === "POST /admin/sync/odds")).toBe(true));
  expect(await screen.findByText(/1 compétition/)).toBeTruthy();
});

it("l'export télécharge le CSV avec le jeton", async () => {
  handlers["GET /admin/sync-log?limit=50"] = () => json(200, { entries: [] });
  const origCreate = URL.createObjectURL;
  const origRevoke = URL.revokeObjectURL;
  const create = vi.fn(() => "blob:x");
  (URL as any).createObjectURL = create;
  const revoke = vi.fn();
  (URL as any).revokeObjectURL = revoke;
  const downloads: string[] = [];
  const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
    downloads.push(this.download);
  });
  try {
    handlers["GET /admin/export/users.csv"] = () => new Response("a,b", { status: 200, headers: { "Content-Type": "text/csv" } });
    open("#/admin/sync");
    fireEvent.click(await screen.findByText("users.csv"));
    await waitFor(() => expect(click).toHaveBeenCalled());
    expect(create).toHaveBeenCalled();
    expect(downloads).toEqual(["users.csv"]);
    const f = (fetch as any).mock.calls.find((c: any[]) => String(c[0]).endsWith("/admin/export/users.csv"));
    expect(f).toBeTruthy();
    await new Promise((r) => setTimeout(r, 0)); // revoke différé
    expect(revoke).toHaveBeenCalledWith("blob:x");
    expect(new Headers(f[1].headers).get("Authorization")).toBe("Bearer tok");
  } finally {
    click.mockRestore();
    (URL as any).createObjectURL = origCreate;
    (URL as any).revokeObjectURL = origRevoke;
  }
});
