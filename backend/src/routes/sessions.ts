import { Hono } from "hono";
import type { AuthUser, Env } from "../env";
import { ApiError } from "../lib/http";
import { requireUser } from "../middleware/auth";
import { sessionRanking, userStats } from "../services/standings";
import { isLocked, loadMatch } from "./predictions";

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
  const row = await c.env.DB.prepare("SELECT id, name, competition_code, stake FROM sessions WHERE invite_code = ?")
    .bind(c.req.param("code"))
    .first<{ id: number; name: string; competition_code: string; stake: string }>();
  if (!row) throw new ApiError(404, "not_found", "Invitation inconnue");
  return c.json({ id: row.id, name: row.name, competitionCode: row.competition_code, stake: row.stake });
});

async function loadSession(db: D1Database, rawId: string): Promise<SessionRow> {
  const id = Number(rawId);
  const s = Number.isInteger(id)
    ? await db.prepare("SELECT * FROM sessions WHERE id = ?").bind(id).first<SessionRow>()
    : null;
  if (!s) throw new ApiError(404, "not_found", "Session inconnue");
  return s;
}

async function loadAccessibleSession(db: D1Database, rawId: string, user: AuthUser): Promise<SessionRow> {
  const s = await loadSession(db, rawId);
  if (user.role !== "admin") {
    const m = await db
      .prepare("SELECT 1 AS x FROM session_members WHERE session_id = ? AND user_id = ? AND left_at IS NULL")
      .bind(s.id, user.id)
      .first();
    if (!m) throw new ApiError(403, "forbidden", "Vous ne faites pas partie de cette session");
  }
  return s;
}

async function countX2Left(db: D1Database, s: SessionRow, userId: number): Promise<number> {
  const used = await db
    .prepare("SELECT COUNT(*) AS n FROM x2_uses WHERE session_id = ? AND user_id = ?")
    .bind(s.id, userId)
    .first<{ n: number }>();
  return s.x2_per_player - (used?.n ?? 0);
}

async function loadX2Target(db: D1Database, rawSession: string, rawMatch: string, user: AuthUser) {
  const s = await loadSession(db, rawSession);
  const member = await db
    .prepare("SELECT 1 AS x FROM session_members WHERE session_id = ? AND user_id = ? AND left_at IS NULL")
    .bind(s.id, user.id)
    .first();
  if (!member || s.closed_at !== null) throw new ApiError(403, "not_member", "Vous ne faites pas partie de cette session");
  const m = await loadMatch(db, rawMatch);
  if (
    m.competition_code !== s.competition_code ||
    m.season !== s.season ||
    m.matchday < s.start_matchday ||
    m.matchday > s.end_matchday
  ) {
    throw new ApiError(404, "not_found", "Ce match n'appartient pas à cette session");
  }
  return { s, m };
}

export const sessionRoutes = new Hono<AppEnv>();
sessionRoutes.use("*", requireUser);
sessionRoutes.get("/:id", async (c) => {
  const db = c.env.DB;
  const user = c.var.user;
  const s = await loadAccessibleSession(db, c.req.param("id"), user);
  const id = s.id;
  const isAdmin = user.role === "admin";
  const x2Left = await countX2Left(db, s, user.id);
  // journée du prochain match à jouer (le plus tôt parmi SCHEDULED / LIVE) : un reporté ne bloque pas
  const next = await db
    .prepare(
      `SELECT matchday AS md FROM matches WHERE competition_code = ? AND season = ?
         AND matchday BETWEEN ? AND ? AND status IN ('SCHEDULED','LIVE')
        ORDER BY kickoff_utc, id LIMIT 1`,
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
    x2Left,
    nextMatchday: next?.md ?? s.end_matchday,
  });
});

sessionRoutes.put("/:id/x2/:matchId", async (c) => {
  const db = c.env.DB;
  const user = c.var.user;
  const { s, m } = await loadX2Target(db, c.req.param("id"), c.req.param("matchId"), user);
  if (isLocked(m.kickoff_utc)) throw new ApiError(409, "locked", "Le match a commencé");
  const already = await db
    .prepare("SELECT 1 AS x FROM x2_uses WHERE session_id = ? AND user_id = ? AND match_id = ?")
    .bind(s.id, user.id, m.id)
    .first();
  if (already) return c.json({ matchId: m.id, x2: true });
  const pred = await db.prepare("SELECT 1 AS x FROM predictions WHERE user_id = ? AND match_id = ?").bind(user.id, m.id).first();
  if (!pred) throw new ApiError(409, "no_prediction", "Un pronostic est requis pour poser un X2");
  const sameDay = await db
    .prepare("SELECT 1 AS x FROM x2_uses WHERE session_id = ? AND user_id = ? AND matchday = ?")
    .bind(s.id, user.id, m.matchday)
    .first();
  if (sameDay) throw new ApiError(409, "x2_matchday_used", "Un X2 est déjà posé sur cette journée");
  if ((await countX2Left(db, s, user.id)) <= 0) throw new ApiError(409, "no_x2_left", "Plus de X2 disponible");
  await db
    .prepare("INSERT INTO x2_uses (session_id, user_id, match_id, matchday) VALUES (?, ?, ?, ?)")
    .bind(s.id, user.id, m.id, m.matchday)
    .run();
  return c.json({ matchId: m.id, x2: true });
});

sessionRoutes.delete("/:id/x2/:matchId", async (c) => {
  const db = c.env.DB;
  const user = c.var.user;
  const { s, m } = await loadX2Target(db, c.req.param("id"), c.req.param("matchId"), user);
  if (isLocked(m.kickoff_utc)) throw new ApiError(409, "locked", "Le match a commencé");
  await db
    .prepare("DELETE FROM x2_uses WHERE session_id = ? AND user_id = ? AND match_id = ?")
    .bind(s.id, user.id, m.id)
    .run();
  return c.body(null, 204);
});

sessionRoutes.get("/:id/ranking", async (c) => {
  const db = c.env.DB;
  const s = await loadAccessibleSession(db, c.req.param("id"), c.var.user);
  const rawMd = c.req.query("matchday");
  let matchday: number | undefined;
  if (rawMd !== undefined && rawMd !== "") {
    matchday = Number(rawMd);
    if (!Number.isInteger(matchday) || matchday < s.start_matchday || matchday > s.end_matchday) {
      throw new ApiError(400, "invalid_matchday", "Journée hors de la session");
    }
  }
  return c.json(await sessionRanking(db, s, { matchday, live: c.req.query("live") === "1" }));
});

sessionRoutes.get("/:id/stats/:userId", async (c) => {
  const db = c.env.DB;
  const s = await loadAccessibleSession(db, c.req.param("id"), c.var.user);
  const userId = Number(c.req.param("userId"));
  const stats = Number.isInteger(userId) ? await userStats(db, s, userId, c.var.user.id) : null;
  if (!stats) throw new ApiError(404, "not_found", "Ce parieur ne fait pas partie de la session");
  return c.json(stats);
});

type MatchdayRow = {
  id: number;
  kickoff_utc: string;
  status: string;
  live_minute: string | null;
  home_score: number | null;
  away_score: number | null;
  odds_home: number | null;
  odds_draw: number | null;
  odds_away: number | null;
  odds_source: string | null;
  h_id: number;
  h_name: string;
  h_short: string | null;
  h_crest: string | null;
  a_id: number;
  a_name: string;
  a_short: string | null;
  a_crest: string | null;
  p_home: number | null;
  p_away: number | null;
  x2: number;
  pts_total: number | null;
  pts_prov: number | null;
};

sessionRoutes.get("/:id/matchdays/:n", async (c) => {
  const db = c.env.DB;
  const user = c.var.user;
  const s = await loadAccessibleSession(db, c.req.param("id"), user);
  const n = Number(c.req.param("n"));
  if (!Number.isInteger(n) || n < s.start_matchday || n > s.end_matchday) {
    throw new ApiError(404, "not_found", "Journée hors de la session");
  }
  const rows = await db
    .prepare(
      `SELECT m.id, m.kickoff_utc, m.status, m.live_minute, m.home_score, m.away_score,
              m.odds_home, m.odds_draw, m.odds_away, m.odds_source,
              h.id AS h_id, h.name AS h_name, COALESCE(h.display_name, h.short_name) AS h_short, h.crest_url AS h_crest,
              a.id AS a_id, a.name AS a_name, COALESCE(a.display_name, a.short_name) AS a_short, a.crest_url AS a_crest,
              p.home AS p_home, p.away AS p_away,
              EXISTS (SELECT 1 FROM x2_uses x WHERE x.session_id = ? AND x.user_id = ? AND x.match_id = m.id) AS x2,
              mp.total AS pts_total, mp.provisional AS pts_prov
         FROM matches m
         JOIN teams h ON h.id = m.home_team_id
         JOIN teams a ON a.id = m.away_team_id
         LEFT JOIN predictions p ON p.match_id = m.id AND p.user_id = ?
         LEFT JOIN match_points mp ON mp.match_id = m.id AND mp.session_id = ? AND mp.user_id = ?
        WHERE m.competition_code = ? AND m.season = ? AND m.matchday = ?
        ORDER BY m.kickoff_utc, m.id`,
    )
    .bind(s.id, user.id, user.id, s.id, user.id, s.competition_code, s.season, n)
    .all<MatchdayRow>();

  const matches = [];
  let predictedCount = 0;
  for (const r of rows.results) {
    const locked = isLocked(r.kickoff_utc);
    const hasOdds = r.odds_home !== null && r.odds_draw !== null && r.odds_away !== null;
    if (r.p_home !== null) predictedCount++;
    const out: Record<string, unknown> = {
      id: r.id,
      kickoffUtc: r.kickoff_utc,
      status: r.status,
      liveMinute: r.live_minute,
      home: { id: r.h_id, name: r.h_name, shortName: r.h_short, crest: r.h_crest },
      away: { id: r.a_id, name: r.a_name, shortName: r.a_short, crest: r.a_crest },
      homeScore: r.home_score,
      awayScore: r.away_score,
      odds: hasOdds ? { home: r.odds_home, draw: r.odds_draw, away: r.odds_away, source: r.odds_source } : null,
      potential: hasOdds
        ? {
            home: Math.round((r.odds_home as number) * 10),
            draw: Math.round((r.odds_draw as number) * 10),
            away: Math.round((r.odds_away as number) * 10),
          }
        : null,
      myPrediction: r.p_home !== null ? { home: r.p_home, away: r.p_away } : null,
      myX2: r.x2 === 1,
      locked,
    };
    if (locked) {
      // tous les membres de la session au coup d'envoi (avec ou sans prono), leurs points (provisoires
      // pendant le match, selon le score actuel) et leur X2 sur ce match, révélé puisque le match a commencé
      const others = await db
        .prepare(
          `SELECT COALESCE(u.pseudo, u.label) AS pseudo, p.home, p.away, mp.total, mp.provisional,
                  EXISTS (SELECT 1 FROM x2_uses x WHERE x.session_id = sm.session_id AND x.user_id = sm.user_id AND x.match_id = ?) AS x2
             FROM session_members sm
             JOIN users u ON u.id = sm.user_id
             LEFT JOIN predictions p ON p.match_id = ? AND p.user_id = sm.user_id
             LEFT JOIN match_points mp ON mp.match_id = ? AND mp.session_id = sm.session_id AND mp.user_id = sm.user_id
            WHERE sm.session_id = ? AND sm.user_id != ? AND sm.joined_at <= ? AND (sm.left_at IS NULL OR sm.left_at > ?)
            ORDER BY COALESCE(u.pseudo, u.label), u.id`,
        )
        .bind(r.id, r.id, r.id, s.id, user.id, r.kickoff_utc, r.kickoff_utc)
        .all<{ pseudo: string | null; home: number | null; away: number | null; total: number | null; provisional: number | null; x2: number }>();
      out.others = others.results.map((o) => ({
        pseudo: o.pseudo,
        home: o.home,
        away: o.away,
        points: o.total === null ? null : { total: o.total, provisional: o.provisional === 1 },
        x2: o.x2 === 1,
      }));
    }
    if (r.pts_total !== null) out.myPoints = { total: r.pts_total, provisional: r.pts_prov === 1 };
    matches.push(out);
  }
  return c.json({ matchday: n, matches, predictedCount, x2Left: await countX2Left(db, s, user.id) });
});
