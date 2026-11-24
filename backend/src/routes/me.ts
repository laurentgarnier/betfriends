import { Hono } from "hono";
import type { AuthUser, Env } from "../env";
import { hashPassword, verifyPassword } from "../lib/crypto";
import { ApiError } from "../lib/http";
import { requireUser } from "../middleware/auth";

export async function buildMe(db: D1Database, userId: number) {
  const u = await db
    .prepare("SELECT id, phone, pseudo, role, must_change_password FROM users WHERE id = ?")
    .bind(userId)
    .first<{ id: number; phone: string; pseudo: string | null; role: string; must_change_password: number }>();
  if (!u) throw new ApiError(401, "unauthorized", "Authentification requise");
  const sessions = await db
    .prepare(
      `SELECT s.id, s.name, s.competition_code, s.season, s.start_matchday, s.end_matchday, s.stake, m.left_at, s.closed_at
         FROM session_members m JOIN sessions s ON s.id = m.session_id
        WHERE m.user_id = ? ORDER BY s.id`,
    )
    .bind(userId)
    .all<{
      id: number;
      name: string;
      competition_code: string;
      season: number;
      start_matchday: number;
      end_matchday: number;
      stake: string;
      left_at: string | null;
      closed_at: string | null;
    }>();
  const favorites = await db
    .prepare("SELECT competition_code, team_id FROM favorite_teams WHERE user_id = ? ORDER BY competition_code")
    .bind(userId)
    .all<{ competition_code: string; team_id: number }>();
  return {
    id: u.id,
    phone: u.phone,
    pseudo: u.pseudo,
    role: u.role,
    mustChangePassword: u.must_change_password === 1,
    sessions: sessions.results.map((s) => ({
      id: s.id,
      name: s.name,
      competitionCode: s.competition_code,
      season: s.season,
      startMatchday: s.start_matchday,
      endMatchday: s.end_matchday,
      stake: s.stake,
      left: s.left_at !== null,
      closed: s.closed_at !== null,
    })),
    favorites: favorites.results.map((f) => ({ competitionCode: f.competition_code, teamId: f.team_id })),
  };
}

export async function readJson(req: Request): Promise<Record<string, unknown>> {
  try {
    const b = await req.json();
    if (b && typeof b === "object" && !Array.isArray(b)) return b as Record<string, unknown>;
  } catch {
    // corps invalide
  }
  throw new ApiError(400, "bad_request", "Corps JSON invalide");
}

export const meRoutes = new Hono<{ Bindings: Env; Variables: { user: AuthUser } }>();
meRoutes.use("*", requireUser);

meRoutes.get("/", async (c) => c.json(await buildMe(c.env.DB, c.var.user.id)));

/**
 * Statistiques « tous pronos confondus » (toutes sessions, sans points) : predicted = nombre total de pronos,
 * finished = pronos sur des matchs FINISHED avec score, outcomeRate = part de bonnes issues parmi eux, exacts = scores exacts.
 */
meRoutes.get("/stats", async (c) => {
  const r = await c.env.DB.prepare(
    `SELECT COUNT(*) AS predicted,
            COALESCE(SUM(m.status = 'FINISHED' AND m.home_score IS NOT NULL AND m.away_score IS NOT NULL), 0) AS finished,
            COALESCE(SUM(m.status = 'FINISHED' AND m.home_score IS NOT NULL AND m.away_score IS NOT NULL
                         AND (CASE WHEN p.home > p.away THEN 1 WHEN p.home < p.away THEN -1 ELSE 0 END)
                           = (CASE WHEN m.home_score > m.away_score THEN 1 WHEN m.home_score < m.away_score THEN -1 ELSE 0 END)), 0) AS outcomes,
            COALESCE(SUM(m.status = 'FINISHED' AND p.home = m.home_score AND p.away = m.away_score), 0) AS exacts
       FROM predictions p JOIN matches m ON m.id = p.match_id
      WHERE p.user_id = ?`,
  )
    .bind(c.var.user.id)
    .first<{ predicted: number; finished: number; outcomes: number; exacts: number }>();
  const finished = r?.finished ?? 0;
  return c.json({
    predicted: r?.predicted ?? 0,
    finished,
    outcomeRate: finished === 0 ? 0 : Math.round(((r?.outcomes ?? 0) / finished) * 1000) / 1000,
    exacts: r?.exacts ?? 0,
  });
});

meRoutes.patch("/", async (c) => {
  const user = c.var.user;
  const body = await readJson(c.req.raw);
  const db = c.env.DB;

  let pseudo: string | undefined;
  if (body.pseudo !== undefined) {
    if (typeof body.pseudo !== "string") throw new ApiError(400, "invalid_pseudo", "Pseudo invalide");
    pseudo = body.pseudo.trim();
    if (pseudo.length < 2 || pseudo.length > 20) {
      throw new ApiError(400, "invalid_pseudo", "Le pseudo doit faire entre 2 et 20 caractères");
    }
  }

  let newHash: string | undefined;
  if (body.password !== undefined) {
    if (typeof body.password !== "string" || body.password.length < 8) {
      throw new ApiError(400, "weak_password", "Le mot de passe doit faire au moins 8 caractères");
    }
    if (!user.mustChangePassword) {
      if (typeof body.current_password !== "string" || body.current_password === "") {
        throw new ApiError(400, "current_password_required", "Mot de passe actuel requis");
      }
      const row = await db.prepare("SELECT password_hash FROM users WHERE id = ?").bind(user.id).first<{ password_hash: string }>();
      if (!row || !(await verifyPassword(body.current_password, row.password_hash))) {
        throw new ApiError(403, "wrong_password", "Mot de passe actuel incorrect");
      }
    }
    newHash = await hashPassword(body.password);
  }

  if (pseudo !== undefined) {
    const taken = await db
      .prepare("SELECT 1 AS x FROM users WHERE pseudo = ? AND id != ?")
      .bind(pseudo, user.id)
      .first();
    if (taken) throw new ApiError(409, "pseudo_taken", "Ce pseudo est déjà pris");
    try {
      await db.prepare("UPDATE users SET pseudo = ? WHERE id = ?").bind(pseudo, user.id).run();
    } catch (e) {
      if (String(e).includes("UNIQUE")) throw new ApiError(409, "pseudo_taken", "Ce pseudo est déjà pris");
      throw e;
    }
  }
  if (newHash !== undefined) {
    await db
      .prepare("UPDATE users SET password_hash = ?, password_salt = ?, must_change_password = 0, temp_password_enc = NULL WHERE id = ?")
      .bind(newHash, newHash.split("$")[2], user.id)
      .run();
  }
  return c.json(await buildMe(db, user.id));
});

meRoutes.put("/favorites/:competition", async (c) => {
  const user = c.var.user;
  const competition = c.req.param("competition");
  const body = await readJson(c.req.raw);
  const db = c.env.DB;
  if (!("team_id" in body)) throw new ApiError(400, "bad_request", "team_id requis");
  if (body.team_id === null) {
    await db.prepare("DELETE FROM favorite_teams WHERE user_id = ? AND competition_code = ?").bind(user.id, competition).run();
  } else {
    if (typeof body.team_id !== "number" || !Number.isInteger(body.team_id)) {
      throw new ApiError(400, "invalid_team", "Équipe inconnue");
    }
    const team = await db.prepare("SELECT 1 AS x FROM teams WHERE id = ?").bind(body.team_id).first();
    if (!team) throw new ApiError(400, "invalid_team", "Équipe inconnue");
    await db
      .prepare(
        `INSERT INTO favorite_teams (user_id, competition_code, team_id) VALUES (?, ?, ?)
         ON CONFLICT (user_id, competition_code) DO UPDATE SET team_id = excluded.team_id`,
      )
      .bind(user.id, competition, body.team_id)
      .run();
  }
  return c.json(await buildMe(db, user.id));
});
