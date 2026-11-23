import { Hono } from "hono";
import type { AuthUser, Env } from "../env";
import { requireUser } from "../middleware/auth";

type AppEnv = { Bindings: Env; Variables: { user: AuthUser } };

type LiveRow = {
  id: number;
  competition_code: string;
  matchday: number;
  kickoff_utc: string;
  status: string;
  live_minute: string | null;
  home_score: number | null;
  away_score: number | null;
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
};

/** Sessions actives du demandeur (membre, non clôturée) couvrant le match m. */
const ACTIVE_SESSIONS = `SELECT s.id FROM sessions s JOIN session_members sm ON sm.session_id = s.id
   WHERE sm.user_id = ?1 AND sm.left_at IS NULL AND s.closed_at IS NULL
     AND s.competition_code = m.competition_code AND s.season = m.season
     AND m.matchday BETWEEN s.start_matchday AND s.end_matchday`;

export const liveRoutes = new Hono<AppEnv>();
liveRoutes.use("*", requireUser);
liveRoutes.get("/", async (c) => {
  const db = c.env.DB;
  const userId = c.var.user.id;
  const now = Date.now();
  const today = new Date(now).toISOString().slice(0, 10);
  const tomorrow = new Date(now + 86400000).toISOString().slice(0, 10);
  const rows = await db
    .prepare(
      `SELECT m.id, m.competition_code, m.matchday, m.kickoff_utc, m.status, m.live_minute, m.home_score, m.away_score,
              h.id AS h_id, h.name AS h_name, COALESCE(h.display_name, h.short_name) AS h_short, h.crest_url AS h_crest,
              a.id AS a_id, a.name AS a_name, COALESCE(a.display_name, a.short_name) AS a_short, a.crest_url AS a_crest,
              p.home AS p_home, p.away AS p_away
         FROM matches m
         JOIN teams h ON h.id = m.home_team_id
         JOIN teams a ON a.id = m.away_team_id
         LEFT JOIN predictions p ON p.match_id = m.id AND p.user_id = ?1
        WHERE (m.status = 'LIVE' OR (m.kickoff_utc >= ?2 AND m.kickoff_utc < ?3))
          AND EXISTS (${ACTIVE_SESSIONS})
        ORDER BY m.kickoff_utc, m.id`,
    )
    .bind(userId, today, tomorrow)
    .all<LiveRow>();
  const ids = rows.results.map((r) => r.id);
  const points = ids.length
    ? (
        await db
          .prepare(
            `SELECT mp.match_id, mp.session_id, mp.total, mp.provisional
               FROM match_points mp JOIN matches m ON m.id = mp.match_id
              WHERE mp.user_id = ?1 AND mp.match_id IN (SELECT value FROM json_each(?2))
                AND mp.session_id IN (${ACTIVE_SESSIONS})
              ORDER BY mp.session_id`,
          )
          .bind(userId, JSON.stringify(ids))
          .all<{ match_id: number; session_id: number; total: number; provisional: number }>()
      ).results
    : [];
  const byMatch = new Map<number, { sessionId: number; total: number; provisional: boolean }[]>();
  for (const p of points) {
    let list = byMatch.get(p.match_id);
    if (!list) byMatch.set(p.match_id, (list = []));
    list.push({ sessionId: p.session_id, total: p.total, provisional: p.provisional === 1 });
  }
  return c.json({
    matches: rows.results.map((r) => ({
      id: r.id,
      competitionCode: r.competition_code,
      matchday: r.matchday,
      kickoffUtc: r.kickoff_utc,
      status: r.status,
      liveMinute: r.live_minute,
      home: { id: r.h_id, name: r.h_name, shortName: r.h_short, crest: r.h_crest },
      away: { id: r.a_id, name: r.a_name, shortName: r.a_short, crest: r.a_crest },
      homeScore: r.home_score,
      awayScore: r.away_score,
      myPrediction: r.p_home !== null ? { home: r.p_home, away: r.p_away } : null,
      myPoints: byMatch.get(r.id) ?? [],
    })),
  });
});
