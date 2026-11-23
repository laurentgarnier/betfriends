import { Hono } from "hono";
import type { AuthUser, Env } from "../env";
import { ApiError } from "../lib/http";
import { requireUser } from "../middleware/auth";

type AppEnv = { Bindings: Env; Variables: { user: AuthUser } };

export type SessionRow = {
  id: number;
  name: string;
  competition_code: string;
  season: number;
  start_matchday: number;
  end_matchday: number;
  stake: string;
  x2_per_player: number;
  invite_code: string;
  closed_at: string | null;
};

export async function sessionStatus(db: D1Database, s: SessionRow): Promise<"upcoming" | "running" | "closed"> {
  if (s.closed_at !== null) return "closed";
  const started = await db
    .prepare(
      `SELECT 1 AS x FROM matches WHERE competition_code = ? AND season = ? AND matchday BETWEEN ? AND ? AND kickoff_utc <= ? LIMIT 1`,
    )
    .bind(s.competition_code, s.season, s.start_matchday, s.end_matchday, new Date().toISOString())
    .first();
  return started ? "running" : "upcoming";
}

export const joinRoutes = new Hono<AppEnv>();
joinRoutes.get("/:code", async (c) => {
  const row = await c.env.DB.prepare("SELECT name, competition_code, stake FROM sessions WHERE invite_code = ?")
    .bind(c.req.param("code"))
    .first<{ name: string; competition_code: string; stake: string }>();
  if (!row) throw new ApiError(404, "not_found", "Invitation inconnue");
  return c.json({ name: row.name, competitionCode: row.competition_code, stake: row.stake });
});

export const sessionRoutes = new Hono<AppEnv>();
sessionRoutes.use("*", requireUser);
sessionRoutes.get("/:id", async (c) => {
  const id = Number(c.req.param("id"));
  const db = c.env.DB;
  const user = c.var.user;
  const s = Number.isInteger(id)
    ? await db.prepare("SELECT * FROM sessions WHERE id = ?").bind(id).first<SessionRow>()
    : null;
  if (!s) throw new ApiError(404, "not_found", "Session inconnue");
  const isAdmin = user.role === "admin";
  if (!isAdmin) {
    const m = await db
      .prepare("SELECT 1 AS x FROM session_members WHERE session_id = ? AND user_id = ? AND left_at IS NULL")
      .bind(id, user.id)
      .first();
    if (!m) throw new ApiError(403, "forbidden", "Vous ne faites pas partie de cette session");
  }
  const used = await db
    .prepare("SELECT COUNT(*) AS n FROM x2_uses WHERE session_id = ? AND user_id = ?")
    .bind(id, user.id)
    .first<{ n: number }>();
  const next = await db
    .prepare(
      `SELECT MIN(matchday) AS md FROM matches WHERE competition_code = ? AND season = ?
         AND matchday BETWEEN ? AND ? AND status NOT IN ('FINISHED','AWARDED','CANCELLED')`,
    )
    .bind(s.competition_code, s.season, s.start_matchday, s.end_matchday)
    .first<{ md: number | null }>();
  return c.json({
    id: s.id,
    name: s.name,
    competitionCode: s.competition_code,
    season: s.season,
    startMatchday: s.start_matchday,
    endMatchday: s.end_matchday,
    stake: s.stake,
    x2PerPlayer: s.x2_per_player,
    ...(isAdmin ? { inviteCode: s.invite_code } : {}),
    status: await sessionStatus(db, s),
    x2Left: s.x2_per_player - (used?.n ?? 0),
    nextMatchday: next?.md ?? s.end_matchday,
  });
});
