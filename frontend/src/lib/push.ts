import { api } from "./api";
import { isStandalone } from "./install";

/**
 * Rappels par notification la veille d'une journée (Web Push). Le serveur envoie un simple signal ;
 * le service worker (public/push-sw.js) va chercher le texte auprès de l'API dont il lit l'adresse
 * dans le cache « bf-config » écrit ici.
 */
export type PushState =
  | "unsupported" // navigateur sans notifications
  | "needs-install" // iPhone : seulement depuis l'appli installée
  | "denied" // refusées dans les réglages du téléphone
  | "off"
  | "on";

const ios = () => /iPhone|iPad|iPod/.test(navigator.userAgent);

export function pushSupported(): boolean {
  return typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
}

async function registration(): Promise<ServiceWorkerRegistration | null> {
  if (!pushSupported()) return null;
  // ready ne se résout jamais sans service worker (ex. développement) : on n'attend pas indéfiniment
  return Promise.race([
    navigator.serviceWorker.ready,
    new Promise<null>((r) => setTimeout(() => r(null), 4000)),
  ]);
}

export async function pushState(): Promise<PushState> {
  if (!pushSupported()) return ios() && !isStandalone() ? "needs-install" : "unsupported";
  if (Notification.permission === "denied") return "denied";
  const reg = await registration();
  if (!reg) return "unsupported";
  const sub = await reg.pushManager.getSubscription();
  return sub && Notification.permission === "granted" ? "on" : "off";
}

/** Adresse de l'API pour le service worker. */
async function writeConfig(): Promise<void> {
  try {
    const base = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/+$/, "");
    if (!base) return;
    const cache = await caches.open("bf-config");
    await cache.put("config", new Response(JSON.stringify({ api: base }), { headers: { "Content-Type": "application/json" } }));
  } catch {
    // le service worker affichera un texte générique
  }
}

function keyBytes(b64url: string): Uint8Array<ArrayBuffer> {
  const s = atob(b64url.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((b64url.length + 3) % 4));
  const out = new Uint8Array(new ArrayBuffer(s.length));
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

async function register(sub: PushSubscription): Promise<void> {
  const j = sub.toJSON();
  await api("POST", "/push/subscriptions", { endpoint: j.endpoint, keys: j.keys });
}

/** Demande l'autorisation (geste du joueur obligatoire) puis abonne l'appareil. Renvoie le nouvel état. */
export async function enablePush(): Promise<PushState> {
  const { publicKey } = await api<{ publicKey: string | null }>("GET", "/push/config");
  if (!publicKey) throw new Error("Les rappels ne sont pas encore disponibles");
  const permission = await Notification.requestPermission();
  if (permission !== "granted") return permission === "denied" ? "denied" : "off";
  const reg = await registration();
  if (!reg) throw new Error("Rappels indisponibles sur ce navigateur");
  const sub =
    (await reg.pushManager.getSubscription()) ??
    (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) }));
  await writeConfig();
  await register(sub);
  return "on";
}

export async function disablePush(): Promise<PushState> {
  const reg = await registration();
  const sub = await reg?.pushManager.getSubscription();
  if (sub) {
    await api("DELETE", "/push/subscriptions", { endpoint: sub.endpoint }).catch(() => undefined);
    await sub.unsubscribe().catch(() => false);
  }
  return "off";
}

/** Au démarrage connecté : rattache l'abonnement existant au joueur courant et rafraîchit l'adresse de l'API. */
export async function refreshPush(): Promise<void> {
  if (!pushSupported() || Notification.permission !== "granted") return;
  const reg = await registration();
  const sub = await reg?.pushManager.getSubscription();
  if (!sub) return;
  await writeConfig();
  await register(sub).catch(() => undefined);
}
