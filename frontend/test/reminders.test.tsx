import { fireEvent, render, screen, waitFor } from "@testing-library/preact";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ReminderOffer, ReminderSetting } from "../src/components/Reminders";
import { setToken } from "../src/lib/api";

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

let calls: { key: string; body: any }[];
let handlers: Record<string, (b: any) => Response>;
let subscription: { endpoint: string; toJSON(): unknown; unsubscribe(): Promise<boolean> } | null;
let permission: NotificationPermission;
const subscribe = vi.fn();
const cached: string[] = [];

const SUB = {
  endpoint: "https://fcm.googleapis.com/fcm/send/abc",
  toJSON: () => ({ endpoint: "https://fcm.googleapis.com/fcm/send/abc", keys: { p256dh: "BPk", auth: "q1" } }),
  unsubscribe: vi.fn(async () => true),
};

function installPushApis() {
  const reg = {
    pushManager: {
      getSubscription: async () => subscription,
      subscribe: async (opts: unknown) => {
        subscribe(opts);
        subscription = SUB;
        return SUB;
      },
    },
  };
  Object.defineProperty(navigator, "serviceWorker", { value: { ready: Promise.resolve(reg) }, configurable: true });
  vi.stubGlobal("PushManager", class {});
  vi.stubGlobal("Notification", {
    get permission() {
      return permission;
    },
    requestPermission: async () => {
      permission = "granted";
      return permission;
    },
  });
  vi.stubGlobal("caches", { open: async () => ({ put: async (k: string) => void cached.push(k) }) });
}

beforeEach(() => {
  localStorage.clear();
  calls = [];
  handlers = { "GET /push/config": () => json(200, { publicKey: "BOrJ0-AAAA" }) };
  subscription = null;
  permission = "default";
  subscribe.mockClear();
  cached.length = 0;
  setToken("tok");
  vi.stubEnv("VITE_API_URL", "https://api.test");
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      const key = `${init.method} ${url.replace("https://api.test", "")}`;
      const body = init.body ? JSON.parse(init.body as string) : undefined;
      calls.push({ key, body });
      const h = handlers[key];
      return h ? h(body) : init.method === "GET" ? json(404, {}) : new Response(null, { status: 204 });
    }),
  );
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  delete (navigator as { serviceWorker?: unknown }).serviceWorker;
  Object.defineProperty(navigator, "userAgent", { value: "jsdom", configurable: true });
});

it("Profil : l'interrupteur demande l'autorisation, abonne l'appareil et l'enregistre, puis désabonne", async () => {
  installPushApis();
  render(<ReminderSetting />);
  const sw = await screen.findByRole("switch", { name: "Rappels la veille de chaque journée" });
  expect(sw.getAttribute("aria-checked")).toBe("false");
  fireEvent.click(sw);
  await waitFor(() => expect(sw.getAttribute("aria-checked")).toBe("true"));
  expect(subscribe).toHaveBeenCalledWith(expect.objectContaining({ userVisibleOnly: true }));
  expect(calls.find((c) => c.key === "POST /push/subscriptions")!.body).toEqual({
    endpoint: SUB.endpoint,
    keys: { p256dh: "BPk", auth: "q1" },
  });
  expect(cached).toEqual(["config"]); // adresse de l'API pour le service worker

  fireEvent.click(sw);
  await waitFor(() => expect(sw.getAttribute("aria-checked")).toBe("false"));
  expect(calls.find((c) => c.key === "DELETE /push/subscriptions")!.body).toEqual({ endpoint: SUB.endpoint });
  expect(SUB.unsubscribe).toHaveBeenCalled();
});

it("Profil : notifications refusées → explication des réglages, pas d'interrupteur", async () => {
  installPushApis();
  permission = "denied";
  render(<ReminderSetting />);
  expect(await screen.findByText(/Notifications bloquées pour BetFriends/)).toBeTruthy();
  expect(screen.queryByRole("switch")).toBeNull();
});

it("Profil : iPhone hors appli installée → installer d'abord", async () => {
  Object.defineProperty(navigator, "userAgent", {
    value: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1",
    configurable: true,
  });
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  render(<ReminderSetting />);
  expect(await screen.findByText(/ne marchent que dans l'appli installée/)).toBeTruthy();
});

it("Profil : serveur sans clés VAPID → message, interrupteur toujours éteint", async () => {
  installPushApis();
  handlers["GET /push/config"] = () => json(200, { publicKey: null });
  render(<ReminderSetting />);
  const sw = await screen.findByRole("switch");
  fireEvent.click(sw);
  await waitFor(() => expect((sw as HTMLButtonElement).disabled).toBe(false));
  expect(sw.getAttribute("aria-checked")).toBe("false");
  expect(subscribe).not.toHaveBeenCalled();
  expect(calls.some((c) => c.key === "POST /push/subscriptions")).toBe(false);
});

it("appli installée : proposition unique « Un rappel la veille ? »", async () => {
  installPushApis();
  vi.stubGlobal("matchMedia", (q: string) => ({ matches: q.includes("standalone"), addEventListener() {}, removeEventListener() {} }));
  const { unmount } = render(<ReminderOffer />);
  fireEvent.click(await screen.findByRole("button", { name: "Oui, me rappeler" }));
  await waitFor(() => expect(calls.some((c) => c.key === "POST /push/subscriptions")).toBe(true));
  expect(localStorage.getItem("bf.pushAsked")).toBe("1");
  unmount();
  subscription = null;
  permission = "default";
  render(<ReminderOffer />);
  await new Promise((r) => setTimeout(r, 0));
  expect(screen.queryByRole("dialog")).toBeNull();
});
