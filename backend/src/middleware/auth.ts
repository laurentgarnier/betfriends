import type { MiddlewareHandler } from "hono";
import type { AuthUser, Env } from "../env";
import { sha256Hex } from "../lib/crypto";
import { ApiError } from "../lib/http";

type AppEnv = { Bindings: Env; Variables: { user: AuthUser } };

const DAY_MS = 86400000;
const TOKEN_TTL_MS = 180 * DAY_MS;

function unauthorized(): ApiError {
  return new ApiError(401, "unauthorized", "Authentification requise");
}

/** Routes accessibles tant que le mot de passe provisoire n'a pas été changé : GET /me, PATCH /me, POST /auth/logout. */
function allowedWithTemporaryPassword(method: string, path: string): boolean {
  const p = path.length > 1 ? path.replace(/\/+$/, "") : path;
  return (p === "/me" && (method === "GET" || method === "PATCH")) || (p === "/auth/logout" && method === "POST");
}

export const requireUser: MiddlewareHandler<AppEnv> = async (c, next) => {
  const header = c.req.header("Authorization") ?? "";
  const m = /^Bearer (\S+)$/.exec(header);
  if (!m) throw unauthorized();
  const hash = await sha256Hex(m[1]);
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const row = await c.env.DB.prepare(
    `SELECT t.last_used_at, u.id, u.role, u.must_change_password
       FROM auth_tokens t JOIN users u ON u.id = t.user_id
      WHERE t.token_hash = ? AND t.expires_at > ? AND u.active = 1`,
  )
    .bind(hash, nowIso)
    .first<{ last_used_at: string; id: number; role: "player" | "admin"; must_change_password: number }>();
  if (!row) throw unauthorized();
  if (nowMs - Date.parse(row.last_used_at) > DAY_MS) {
    await c.env.DB.prepare("UPDATE auth_tokens SET last_used_at = ?, expires_at = ? WHERE token_hash = ?")
      .bind(nowIso, new Date(nowMs + TOKEN_TTL_MS).toISOString(), hash)
      .run();
  }
  c.set("user", { id: row.id, role: row.role, mustChangePassword: row.must_change_password === 1 });
  if (row.must_change_password === 1 && !allowedWithTemporaryPassword(c.req.method, c.req.path)) {
    throw new ApiError(403, "must_change_password", "Changez d'abord votre mot de passe provisoire");
  }
  await next();
};

export const requireAdmin: MiddlewareHandler<AppEnv> = async (c, next) => {
  await requireUser(c, async () => {
    if (c.var.user.role !== "admin") throw new ApiError(403, "forbidden", "Réservé à l'administrateur");
    await next();
  });
};
