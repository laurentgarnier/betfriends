import { Hono } from "hono";
import type { AuthUser, Env } from "../env";
import { ApiError } from "../lib/http";
import { requireUser } from "../middleware/auth";
import { messageFor } from "../push/reminders";
import { readJson } from "./me";

type AppEnv = { Bindings: Env; Variables: { user: AuthUser } };
const bad = (code: string, msg: string) => new ApiError(400, code, msg);

function parseEndpoint(v: unknown): string {
  if (typeof v !== "string" || v.length > 1000) throw bad("invalid_endpoint", "Abonnement invalide");
  let u: URL;
  try {
    u = new URL(v);
  } catch {
    throw bad("invalid_endpoint", "Abonnement invalide");
  }
  if (u.protocol !== "https:") throw bad("invalid_endpoint", "Abonnement invalide");
  return v;
}

function parseKey(v: unknown): string {
  if (typeof v !== "string" || v.length === 0 || v.length > 200 || !/^[A-Za-z0-9_\-=+/]+$/.test(v)) {
    throw bad("invalid_keys", "Abonnement invalide");
  }
  return v;
}

export const pushRoutes = new Hono<AppEnv>();

/** Clé publique VAPID pour s'abonner ; null = rappels non configurés sur ce serveur. */
pushRoutes.get("/config", (c) =>
  c.json({ publicKey: c.env.VAPID_PUBLIC_KEY && c.env.VAPID_PRIVATE_KEY ? c.env.VAPID_PUBLIC_KEY : null }),
);

/** Texte du rappel, demandé par le téléphone réveillé par la notification (l'endpoint, secret, l'identifie). */
pushRoutes.post("/message", async (c) => {
  const body = await readJson(c.req.raw);
  const m = await messageFor(c.env.DB, parseEndpoint(body.endpoint), new Date());
  if (!m) throw new ApiError(404, "not_found", "Abonnement inconnu");
  return c.json(m);
});

pushRoutes.use("/subscriptions", requireUser);

/** Abonne cet appareil aux rappels (ou le rattache au joueur connecté). */
pushRoutes.post("/subscriptions", async (c) => {
  const body = await readJson(c.req.raw);
  const endpoint = parseEndpoint(body.endpoint);
  const keys = (body.keys ?? {}) as Record<string, unknown>;
  const p256dh = parseKey(keys.p256dh);
  const auth = parseKey(keys.auth);
  await c.env.DB.prepare(
    `INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth, created_at) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (endpoint) DO UPDATE SET user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth`,
  )
    .bind(c.get("user").id, endpoint, p256dh, auth, new Date().toISOString())
    .run();
  return c.body(null, 204);
});

/** Désabonne cet appareil. */
pushRoutes.delete("/subscriptions", async (c) => {
  const body = await readJson(c.req.raw);
  await c.env.DB.prepare("DELETE FROM push_subscriptions WHERE endpoint = ? AND user_id = ?")
    .bind(parseEndpoint(body.endpoint), c.get("user").id)
    .run();
  return c.body(null, 204);
});
