import { Hono } from "hono";
import type { AuthUser, Env } from "../env";
import { ApiError } from "../lib/http";
import { requireUser } from "../middleware/auth";
import { readJson } from "./me";

type AppEnv = { Bindings: Env; Variables: { user: AuthUser } };

export type MatchRow = { id: number; competition_code: string; season: number; matchday: number; kickoff_utc: string };

export function isLocked(kickoffUtc: string): boolean {
  return Date.now() >= Date.parse(kickoffUtc);
}

export async function loadMatch(db: D1Database, raw: string): Promise<MatchRow> {
  const id = Number(raw);
  const m = Number.isInteger(id)
    ? await db
        .prepare("SELECT id, competition_code, season, matchday, kickoff_utc FROM matches WHERE id = ?")
        .bind(id)
        .first<MatchRow>()
    : null;
  if (!m) throw new ApiError(404, "not_found", "Match inconnu");
  return m;
}

function parseScore(v: unknown): number {
  if (typeof v !== "number" || !Number.isInteger(v) || v < 0 || v > 20) {
    throw new ApiError(400, "invalid_score", "Le score doit être un entier entre 0 et 20");
  }
  return v;
}

export const predictionRoutes = new Hono<AppEnv>();
predictionRoutes.use("*", requireUser);

async function requireCoveringSession(db: D1Database, userId: number, m: MatchRow) {
  const s = await db
    .prepare(
      `SELECT 1 AS x FROM sessions s JOIN session_members sm ON sm.session_id = s.id
        WHERE sm.user_id = ? AND sm.left_at IS NULL AND s.closed_at IS NULL
          AND s.competition_code = ? AND s.season = ? AND ? BETWEEN s.start_matchday AND s.end_matchday LIMIT 1`,
    )
    .bind(userId, m.competition_code, m.season, m.matchday)
    .first();
  if (!s) throw new ApiError(403, "not_member", "Aucune de vos sessions ne couvre ce match");
}

predictionRoutes.put("/:matchId", async (c) => {
  const body = await readJson(c.req.raw);
  const home = parseScore(body.home);
  const away = parseScore(body.away);
  const db = c.env.DB;
  const m = await loadMatch(db, c.req.param("matchId"));
  await requireCoveringSession(db, c.var.user.id, m);
  if (isLocked(m.kickoff_utc)) throw new ApiError(409, "locked", "Le match a commencé");
  await db
    .prepare(
      `INSERT INTO predictions (user_id, match_id, home, away, updated_at) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (user_id, match_id) DO UPDATE SET home = excluded.home, away = excluded.away, updated_at = excluded.updated_at`,
    )
    .bind(c.var.user.id, m.id, home, away, new Date().toISOString())
    .run();
  return c.json({ matchId: m.id, home, away });
});

predictionRoutes.delete("/:matchId", async (c) => {
  const db = c.env.DB;
  const m = await loadMatch(db, c.req.param("matchId"));
  await requireCoveringSession(db, c.var.user.id, m);
  if (isLocked(m.kickoff_utc)) throw new ApiError(409, "locked", "Le match a commencé");
  await db.batch([
    db.prepare("DELETE FROM x2_uses WHERE user_id = ? AND match_id = ?").bind(c.var.user.id, m.id),
    db.prepare("DELETE FROM predictions WHERE user_id = ? AND match_id = ?").bind(c.var.user.id, m.id),
  ]);
  return c.body(null, 204);
});
