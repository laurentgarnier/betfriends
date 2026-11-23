import { Hono } from "hono";
import type { AuthUser, Env } from "../env";
import { hashPassword, newToken, sha256Hex, verifyPassword } from "../lib/crypto";
import { ApiError } from "../lib/http";
import { normalizePhone } from "../lib/phone";
import { requireUser } from "../middleware/auth";
import { buildMe, readJson } from "./me";

type AppEnv = { Bindings: Env; Variables: { user: AuthUser } };

const MAX_FAILS = 5;
const LOCK_MS = 15 * 60000;
const TOKEN_TTL_MS = 180 * 86400000;
const MAX_RESETS_PER_DAY = 3;

// Haché factice : égalise le temps de réponse quand le numéro est inconnu.
const DUMMY_HASH = "pbkdf2$20000$AAAAAAAAAAAAAAAAAAAAAA==$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=";

function safeEqual(a: string, b: string): boolean {
  const ea = new TextEncoder().encode(a);
  const eb = new TextEncoder().encode(b);
  let diff = ea.length ^ eb.length;
  for (let i = 0; i < Math.max(ea.length, eb.length); i++) diff |= (ea[i] ?? 0) ^ (eb[i] ?? 0);
  return diff === 0;
}

export const authRoutes = new Hono<AppEnv>();

authRoutes.post("/login", async (c) => {
  const body = await readJson(c.req.raw);
  const invalid = () => new ApiError(401, "invalid_credentials", "Identifiants invalides");
  if (typeof body.phone !== "string" || typeof body.password !== "string") throw invalid();
  const phone = normalizePhone(body.phone);
  const db = c.env.DB;
  const user = phone
    ? await db
        .prepare("SELECT id, password_hash, locked_until, failed_logins, active FROM users WHERE phone = ?")
        .bind(phone)
        .first<{ id: number; password_hash: string; locked_until: string | null; failed_logins: number; active: number }>()
    : null;
  if (!user || user.active !== 1) {
    await verifyPassword(body.password, DUMMY_HASH);
    throw invalid();
  }
  const now = new Date();
  if (user.locked_until && user.locked_until > now.toISOString()) {
    throw new ApiError(423, "locked", "Compte verrouillé temporairement, réessayez plus tard");
  }
  if (!(await verifyPassword(body.password, user.password_hash))) {
    // Incrément atomique côté SQL (les requêtes parallèles ne doivent pas écraser le compteur).
    await db
      .prepare(
        `UPDATE users SET
           locked_until = CASE WHEN failed_logins + 1 >= ? THEN ? ELSE locked_until END,
           failed_logins = CASE WHEN failed_logins + 1 >= ? THEN 0 ELSE failed_logins + 1 END
         WHERE id = ?`,
      )
      .bind(MAX_FAILS, new Date(Date.now() + LOCK_MS).toISOString(), MAX_FAILS, user.id)
      .run();
    throw invalid();
  }
  await db.prepare("UPDATE users SET failed_logins = 0, locked_until = NULL WHERE id = ?").bind(user.id).run();
  const token = newToken();
  const nowIso = now.toISOString();
  await db
    .prepare("INSERT INTO auth_tokens (token_hash, user_id, created_at, last_used_at, expires_at) VALUES (?, ?, ?, ?, ?)")
    .bind(await sha256Hex(token), user.id, nowIso, nowIso, new Date(now.getTime() + TOKEN_TTL_MS).toISOString())
    .run();
  return c.json({ token, user: await buildMe(db, user.id) });
});

authRoutes.post("/logout", requireUser, async (c) => {
  const token = /^Bearer (\S+)$/.exec(c.req.header("Authorization") ?? "")![1];
  await c.env.DB.prepare("DELETE FROM auth_tokens WHERE token_hash = ?").bind(await sha256Hex(token)).run();
  return c.body(null, 204);
});

authRoutes.post("/reset-request", async (c) => {
  const body = await readJson(c.req.raw);
  const phone = typeof body.phone === "string" ? normalizePhone(body.phone) : null;
  if (phone) {
    const db = c.env.DB;
    const user = await db.prepare("SELECT id FROM users WHERE phone = ? AND active = 1").bind(phone).first<{ id: number }>();
    if (user) {
      const since = new Date(Date.now() - 86400000).toISOString();
      const cnt = await db
        .prepare("SELECT COUNT(*) AS n FROM reset_requests WHERE user_id = ? AND requested_at > ?")
        .bind(user.id, since)
        .first<{ n: number }>();
      if ((cnt?.n ?? 0) < MAX_RESETS_PER_DAY) {
        await db
          .prepare("INSERT INTO reset_requests (user_id, requested_at) VALUES (?, ?)")
          .bind(user.id, new Date().toISOString())
          .run();
      }
    }
  }
  return c.body(null, 204);
});

/** Monté sur /admin/bootstrap, avant tout futur routeur admin. */
export const bootstrapRoutes = new Hono<AppEnv>();

bootstrapRoutes.post("/", async (c) => {
  const secret = c.env.BOOTSTRAP_SECRET;
  const given = c.req.header("X-Bootstrap-Secret") ?? "";
  if (!secret || !safeEqual(given, secret)) throw new ApiError(403, "forbidden", "Secret de démarrage invalide");
  const body = await readJson(c.req.raw);
  const phone = typeof body.phone === "string" ? normalizePhone(body.phone) : null;
  if (!phone) throw new ApiError(400, "invalid_phone", "Numéro de téléphone invalide");
  if (typeof body.password !== "string" || body.password.length < 8) {
    throw new ApiError(400, "weak_password", "Le mot de passe doit faire au moins 8 caractères");
  }
  const db = c.env.DB;
  const existing = await db.prepare("SELECT COUNT(*) AS n FROM users").first<{ n: number }>();
  if ((existing?.n ?? 0) > 0) throw new ApiError(409, "already_initialized", "Un utilisateur existe déjà");
  const h = await hashPassword(body.password);
  await db
    .prepare(
      `INSERT INTO users (phone, password_hash, password_salt, must_change_password, role, created_at)
       SELECT ?, ?, ?, 0, 'admin', ? WHERE NOT EXISTS (SELECT 1 FROM users)`,
    )
    .bind(phone, h, h.split("$")[2], new Date().toISOString())
    .run();
  const created = await db.prepare("SELECT id FROM users WHERE phone = ?").bind(phone).first();
  if (!created) throw new ApiError(409, "already_initialized", "Un utilisateur existe déjà");
  return c.json({ ok: true }, 201);
});
