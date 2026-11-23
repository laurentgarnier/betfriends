import { DEFAULT_ODDS } from "../domain/homeOdds";
import { matchPoints, type Odds } from "../domain/scoring";

type MatchForPoints = {
  id: number;
  matchday: number;
  status: string;
  home_score: number | null;
  away_score: number | null;
  odds_home: number | null;
  odds_draw: number | null;
  odds_away: number | null;
};

type Candidate = {
  match_id: number;
  session_id: number;
  user_id: number;
  home: number;
  away: number;
  n_outcome: number;
  n_exact: number;
  x2: number;
};

const scored = (m: MatchForPoints) =>
  m.home_score !== null && m.away_score !== null && (m.status === "LIVE" || m.status === "FINISHED");

/**
 * Supprime puis réécrit les lignes match_points des matchs donnés, pour toutes les sessions qui les couvrent
 * (specs §6.2). Nombre constant de requêtes D1 quel que soit le nombre de matchs : une lecture des matchs,
 * une lecture des pronos retenus (rareté calculée en SQL par match et par session), un seul db.batch d'écriture.
 */
export async function recomputeMatches(db: D1Database, matchIds: number[]): Promise<void> {
  const ids = [...new Set(matchIds)];
  if (ids.length === 0) return;
  const idsJson = JSON.stringify(ids);
  const matches = (
    await db
      .prepare(
        `SELECT id, matchday, status, home_score, away_score, odds_home, odds_draw, odds_away
           FROM matches WHERE id IN (SELECT value FROM json_each(?))`,
      )
      .bind(idsJson)
      .all<MatchForPoints>()
  ).results;
  if (matches.length === 0) return;

  const stmts: D1PreparedStatement[] = [];
  for (const m of matches) {
    stmts.push(db.prepare("DELETE FROM match_points WHERE match_id = ?").bind(m.id));
    if (m.status === "CANCELLED" || m.status === "AWARDED") {
      stmts.push(db.prepare("DELETE FROM x2_uses WHERE match_id = ?").bind(m.id));
    }
  }

  const withScore = matches.filter(scored);
  if (withScore.length > 0) {
    // Une ligne par (match, session couvrante, membre au coup d'envoi ayant un prono), avec les compteurs de
    // rareté calculés par match et par session en SQL.
    const candidates = await db
      .prepare(
        `WITH ms AS (
           SELECT id, competition_code, season, matchday, kickoff_utc, home_score, away_score,
                  CASE WHEN home_score > away_score THEN 1 WHEN home_score < away_score THEN -1 ELSE 0 END AS sign
             FROM matches WHERE id IN (SELECT value FROM json_each(?1))
         ),
         preds AS (
           SELECT ms.id AS match_id, s.id AS session_id, p.user_id, p.home, p.away
             FROM ms
             JOIN sessions s ON s.competition_code = ms.competition_code AND s.season = ms.season
                            AND ms.matchday BETWEEN s.start_matchday AND s.end_matchday
                            AND (s.closed_at IS NULL OR s.closed_at > ms.kickoff_utc)
             JOIN session_members sm ON sm.session_id = s.id AND sm.joined_at <= ms.kickoff_utc
                                    AND (sm.left_at IS NULL OR sm.left_at > ms.kickoff_utc)
             JOIN predictions p ON p.user_id = sm.user_id AND p.match_id = ms.id
            WHERE NOT EXISTS (SELECT 1 FROM session_excluded_matches e WHERE e.session_id = s.id AND e.match_id = ms.id)
         ),
         counts AS (
           SELECT preds.match_id, preds.session_id,
                  SUM(CASE WHEN preds.home > preds.away THEN 1 WHEN preds.home < preds.away THEN -1 ELSE 0 END = ms.sign) AS n_outcome,
                  SUM(preds.home = ms.home_score AND preds.away = ms.away_score) AS n_exact
             FROM preds JOIN ms ON ms.id = preds.match_id
            GROUP BY preds.match_id, preds.session_id
         )
         SELECT preds.match_id, preds.session_id, preds.user_id, preds.home, preds.away, counts.n_outcome, counts.n_exact,
                EXISTS (SELECT 1 FROM x2_uses x
                         WHERE x.session_id = preds.session_id AND x.user_id = preds.user_id AND x.match_id = preds.match_id) AS x2
           FROM preds JOIN counts ON counts.match_id = preds.match_id AND counts.session_id = preds.session_id`,
      )
      .bind(JSON.stringify(withScore.map((m) => m.id)))
      .all<Candidate>();

    const byId = new Map(withScore.map((m) => [m.id, m]));
    const insert = db.prepare(
      `INSERT INTO match_points (session_id, user_id, match_id, matchday, outcome_ok, exact_ok, rarity, base_points, bonus_points, x2, total, provisional)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const c of candidates.results) {
      const m = byId.get(c.match_id)!;
      const odds: Odds =
        m.odds_home !== null && m.odds_draw !== null && m.odds_away !== null
          ? { home: m.odds_home, draw: m.odds_draw, away: m.odds_away }
          : DEFAULT_ODDS;
      const p = matchPoints({
        pred: { home: c.home, away: c.away },
        score: { home: m.home_score!, away: m.away_score! },
        odds,
        nExact: c.n_exact,
        nOutcome: c.n_outcome,
        x2: c.x2 === 1,
      });
      stmts.push(
        insert.bind(
          c.session_id, c.user_id, m.id, m.matchday, p.outcomeOk ? 1 : 0, p.exactOk ? 1 : 0, p.rarity,
          p.base, p.bonus, c.x2 === 1 ? 1 : 0, p.total, m.status === "FINISHED" ? 0 : 1,
        ),
      );
    }
  }
  await db.batch(stmts);
}

/** Recalcule les points d'un seul match (voir recomputeMatches). */
export async function recomputeMatch(db: D1Database, matchId: number): Promise<void> {
  await recomputeMatches(db, [matchId]);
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
