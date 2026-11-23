import { DEFAULT_ODDS } from "../domain/homeOdds";
import { matchPoints, type Odds } from "../domain/scoring";

type MatchForPoints = {
  id: number;
  competition_code: string;
  season: number;
  matchday: number;
  kickoff_utc: string;
  status: string;
  home_score: number | null;
  away_score: number | null;
  odds_home: number | null;
  odds_draw: number | null;
  odds_away: number | null;
};

type Candidate = {
  session_id: number;
  user_id: number;
  home: number;
  away: number;
  n_outcome: number;
  n_exact: number;
  x2: number;
};

/** -1, 0, 1 selon l'issue (même convention que l'expression SQL ci-dessous). */
const signOf = (home: number, away: number) => (home > away ? 1 : home < away ? -1 : 0);

/**
 * Supprime puis réécrit les lignes match_points du match, pour toutes les sessions qui le couvrent
 * (specs §6.2). Tout est écrit dans un seul db.batch.
 */
export async function recomputeMatch(db: D1Database, matchId: number): Promise<void> {
  const m = await db
    .prepare(
      `SELECT id, competition_code, season, matchday, kickoff_utc, status, home_score, away_score, odds_home, odds_draw, odds_away
         FROM matches WHERE id = ?`,
    )
    .bind(matchId)
    .first<MatchForPoints>();
  if (!m) return;
  const stmts: D1PreparedStatement[] = [db.prepare("DELETE FROM match_points WHERE match_id = ?").bind(matchId)];
  if (m.status === "CANCELLED" || m.status === "AWARDED") {
    stmts.push(db.prepare("DELETE FROM x2_uses WHERE match_id = ?").bind(matchId));
    await db.batch(stmts);
    return;
  }
  if (m.home_score === null || m.away_score === null || (m.status !== "LIVE" && m.status !== "FINISHED")) {
    await db.batch(stmts);
    return;
  }

  const score = { home: m.home_score, away: m.away_score };
  // Une ligne par (session couvrante, membre au coup d'envoi ayant un prono), avec les compteurs de rareté
  // calculés par session en SQL.
  const candidates = await db
    .prepare(
      `WITH preds AS (
         SELECT s.id AS session_id, p.user_id, p.home, p.away
           FROM sessions s
           JOIN session_members sm ON sm.session_id = s.id
           JOIN predictions p ON p.user_id = sm.user_id AND p.match_id = ?1
          WHERE s.competition_code = ?2 AND s.season = ?3 AND ?4 BETWEEN s.start_matchday AND s.end_matchday
            AND (s.closed_at IS NULL OR s.closed_at > ?5)
            AND sm.joined_at <= ?5 AND (sm.left_at IS NULL OR sm.left_at > ?5)
            AND NOT EXISTS (SELECT 1 FROM session_excluded_matches e WHERE e.session_id = s.id AND e.match_id = ?1)
       ),
       counts AS (
         SELECT session_id,
                SUM(CASE WHEN home > away THEN 1 WHEN home < away THEN -1 ELSE 0 END = ?6) AS n_outcome,
                SUM(home = ?7 AND away = ?8) AS n_exact
           FROM preds GROUP BY session_id
       )
       SELECT preds.session_id, preds.user_id, preds.home, preds.away, counts.n_outcome, counts.n_exact,
              EXISTS (SELECT 1 FROM x2_uses x
                       WHERE x.session_id = preds.session_id AND x.user_id = preds.user_id AND x.match_id = ?1) AS x2
         FROM preds JOIN counts ON counts.session_id = preds.session_id`,
    )
    .bind(m.id, m.competition_code, m.season, m.matchday, m.kickoff_utc, signOf(score.home, score.away), score.home, score.away)
    .all<Candidate>();

  const odds: Odds =
    m.odds_home !== null && m.odds_draw !== null && m.odds_away !== null
      ? { home: m.odds_home, draw: m.odds_draw, away: m.odds_away }
      : DEFAULT_ODDS;
  const provisional = m.status === "FINISHED" ? 0 : 1;
  const insert = db.prepare(
    `INSERT INTO match_points (session_id, user_id, match_id, matchday, outcome_ok, exact_ok, rarity, base_points, bonus_points, x2, total, provisional)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  for (const c of candidates.results) {
    const p = matchPoints({
      pred: { home: c.home, away: c.away },
      score,
      odds,
      nExact: c.n_exact,
      nOutcome: c.n_outcome,
      x2: c.x2 === 1,
    });
    stmts.push(
      insert.bind(
        c.session_id, c.user_id, m.id, m.matchday, p.outcomeOk ? 1 : 0, p.exactOk ? 1 : 0, p.rarity,
        p.base, p.bonus, c.x2 === 1 ? 1 : 0, p.total, provisional,
      ),
    );
  }
  await db.batch(stmts);
}

/**
 * Clôture manuelle : closed_at = maintenant, et les matchs non terminés de la session sont exclus
 * définitivement pour elle (session_excluded_matches ; points supprimés, X2 rendus).
 */
export async function closeSession(db: D1Database, sessionId: number): Promise<void> {
  const excluded = "SELECT match_id FROM session_excluded_matches WHERE session_id = ?";
  await db.batch([
    db.prepare("UPDATE sessions SET closed_at = ? WHERE id = ?").bind(new Date().toISOString(), sessionId),
    db
      .prepare(
        `INSERT OR IGNORE INTO session_excluded_matches (session_id, match_id)
         SELECT s.id, m.id FROM sessions s JOIN matches m
             ON m.competition_code = s.competition_code AND m.season = s.season
            AND m.matchday BETWEEN s.start_matchday AND s.end_matchday
          WHERE s.id = ? AND m.status != 'FINISHED'`,
      )
      .bind(sessionId),
    db.prepare(`DELETE FROM match_points WHERE session_id = ? AND match_id IN (${excluded})`).bind(sessionId, sessionId),
    db.prepare(`DELETE FROM x2_uses WHERE session_id = ? AND match_id IN (${excluded})`).bind(sessionId, sessionId),
  ]);
}
