import { rankRows } from "../domain/ranking";
import type { Outcome, Rarity } from "../domain/scoring";
import type { SessionRow } from "../routes/sessions";

type TotalsRow = {
  user_id: number;
  pseudo: string | null;
  left_flag: number;
  total: number;
  exacts: number;
  outcomes: number;
  prov: number;
};

const round3 = (x: number) => Math.round(x * 1000) / 1000;

/**
 * Totaux par membre (tous les membres de la session, partis compris), sommés en SQL sur match_points.
 * matchday : restreint à une journée ; upTo : journées ≤ upTo ; live : inclut les lignes provisoires.
 * Hors classement d'une journée, le score de départ du membre (initial_points) s'ajoute au total.
 */
async function totals(
  db: D1Database,
  sessionId: number,
  opts: { matchday?: number; upTo?: number; live: boolean },
): Promise<TotalsRow[]> {
  const conds: string[] = [];
  const binds: unknown[] = [];
  if (opts.matchday !== undefined) {
    conds.push("AND mp.matchday = ?");
    binds.push(opts.matchday);
  }
  if (opts.upTo !== undefined) {
    conds.push("AND mp.matchday <= ?");
    binds.push(opts.upTo);
  }
  if (!opts.live) conds.push("AND mp.provisional = 0");
  const start = opts.matchday === undefined ? "sm.initial_points" : "0";
  const res = await db
    .prepare(
      `SELECT sm.user_id, COALESCE(u.pseudo, u.label) AS pseudo, sm.left_at IS NOT NULL AS left_flag,
              COALESCE(SUM(mp.total), 0) + ${start} AS total, COALESCE(SUM(mp.exact_ok), 0) AS exacts,
              COALESCE(SUM(mp.outcome_ok), 0) AS outcomes, COALESCE(SUM(mp.provisional), 0) AS prov
         FROM session_members sm
         JOIN users u ON u.id = sm.user_id
         LEFT JOIN match_points mp ON mp.session_id = sm.session_id AND mp.user_id = sm.user_id ${conds.join(" ")}
        WHERE sm.session_id = ?
        GROUP BY sm.user_id, u.pseudo, u.label, sm.left_at, sm.initial_points
        ORDER BY COALESCE(u.pseudo, u.label), sm.user_id`,
    )
    .bind(...binds, sessionId)
    .all<TotalsRow>();
  return res.results;
}

const toRankInput = (r: TotalsRow) => ({ userId: r.user_id, total: r.total, exacts: r.exacts, outcomes: r.outcomes });

/**
 * Journées « complètes » de la session, croissantes : au moins un match FINISHED et aucun match
 * SCHEDULED / LIVE / SUSPENDED (les reportés sont ignorés).
 */
export async function completeMatchdays(db: D1Database, s: SessionRow): Promise<number[]> {
  const res = await db
    .prepare(
      `SELECT matchday FROM matches
        WHERE competition_code = ? AND season = ? AND matchday BETWEEN ? AND ?
        GROUP BY matchday
       HAVING SUM(status = 'FINISHED') > 0 AND SUM(status IN ('SCHEDULED', 'LIVE', 'SUSPENDED')) = 0
        ORDER BY matchday`,
    )
    .bind(s.competition_code, s.season, s.start_matchday, s.end_matchday)
    .all<{ matchday: number }>();
  return res.results.map((r) => r.matchday);
}

/** Rang de chaque membre au classement général (définitif) après chacune des journées données. */
async function ranksAfter(db: D1Database, sessionId: number, matchdays: number[]): Promise<Map<number, Map<number, number>>> {
  const out = new Map<number, Map<number, number>>();
  if (matchdays.length === 0) return out;
  const res = await db
    .prepare(
      `SELECT n.value AS n, sm.user_id,
              COALESCE(SUM(mp.total), 0) + sm.initial_points AS total, COALESCE(SUM(mp.exact_ok), 0) AS exacts,
              COALESCE(SUM(mp.outcome_ok), 0) AS outcomes
         FROM json_each(?) n
         JOIN session_members sm ON sm.session_id = ?
         LEFT JOIN match_points mp ON mp.session_id = sm.session_id AND mp.user_id = sm.user_id
                                  AND mp.provisional = 0 AND mp.matchday <= n.value
        GROUP BY n.value, sm.user_id, sm.initial_points
        ORDER BY n.value`,
    )
    .bind(JSON.stringify(matchdays), sessionId)
    .all<{ n: number; user_id: number; total: number; exacts: number; outcomes: number }>();
  const groups = new Map<number, { userId: number; total: number; exacts: number; outcomes: number }[]>();
  for (const r of res.results) {
    let g = groups.get(r.n);
    if (!g) groups.set(r.n, (g = []));
    g.push({ userId: r.user_id, total: r.total, exacts: r.exacts, outcomes: r.outcomes });
  }
  for (const [n, rows] of groups) out.set(n, new Map(rankRows(rows).map((r) => [r.userId, r.rank])));
  return out;
}

export type RankingPayload = {
  rows: { rank: number; userId: number; pseudo: string | null; total: number; exacts: number; outcomes: number; left: boolean; evolution: number }[];
  provisional: boolean;
  lanterne: { userId: number; pseudo: string | null; total: number; gapToNext: number } | null;
};

export async function sessionRanking(
  db: D1Database,
  s: SessionRow,
  opts: { matchday?: number; live: boolean },
): Promise<RankingPayload> {
  const raw = await totals(db, s.id, { matchday: opts.matchday, live: opts.live });
  const byUser = new Map(raw.map((r) => [r.user_id, r]));
  const ranked = rankRows(raw.map(toRankInput));

  let previous: Map<number, number> | undefined;
  if (opts.matchday === undefined) {
    const complete = await completeMatchdays(db, s);
    const last = complete[complete.length - 1];
    if (last !== undefined && last - 1 >= s.start_matchday) {
      previous = (await ranksAfter(db, s.id, [last - 1])).get(last - 1);
    }
  }

  const rows = ranked.map((r) => {
    const t = byUser.get(r.userId) as TotalsRow;
    const before = previous?.get(r.userId);
    return {
      rank: r.rank,
      userId: r.userId,
      pseudo: t.pseudo,
      total: r.total,
      exacts: r.exacts,
      outcomes: r.outcomes,
      left: t.left_flag === 1,
      evolution: before === undefined ? 0 : before - r.rank,
    };
  });

  const active = rows.filter((r) => !r.left);
  const last = active[active.length - 1];
  const lanterne =
    active.length >= 2 && last
      ? { userId: last.userId, pseudo: last.pseudo, total: last.total, gapToNext: active[active.length - 2].total - last.total }
      : null;
  return { rows, provisional: opts.live && raw.some((r) => r.prov > 0), lanterne };
}

export type UserStats = {
  total: number;
  rank: number;
  participation: { predicted: number; offered: number };
  outcomeRate: number;
  exacts: Record<Rarity, number>;
  x2: { used: number; left: number; points: number };
  bestMatchday: { matchday: number; points: number } | null;
  bestPerf: { matchId: number; points: number } | null;
  byTeam: { teamId: number; name: string; outcomeRate: number; count: number }[];
  rankHistory: { matchday: number; rank: number }[];
  tendency: { mine: Record<Outcome, number>; real: Record<Outcome, number> };
};

/**
 * Statistiques d'un membre (lignes définitives seulement). Renvoie null si l'utilisateur n'est pas membre.
 * Vues par un autre (viewerId ≠ userId), les X2 posés sur des matchs pas encore commencés ne sont pas révélés.
 */
export async function userStats(db: D1Database, s: SessionRow, userId: number, viewerId = userId): Promise<UserStats | null> {
  const member = await db
    .prepare("SELECT joined_at, left_at FROM session_members WHERE session_id = ? AND user_id = ?")
    .bind(s.id, userId)
    .first<{ joined_at: string; left_at: string | null }>();
  if (!member) return null;
  const now = new Date().toISOString();

  const general = rankRows((await totals(db, s.id, { live: false })).map(toRankInput));
  const me = general.find((r) => r.userId === userId);

  const [participation, agg, x2used, bestMd, bestPerf, teams, tendency, complete] = await Promise.all([
    db
      .prepare(
        `SELECT COUNT(*) AS offered, COUNT(p.match_id) AS predicted
           FROM matches m LEFT JOIN predictions p ON p.match_id = m.id AND p.user_id = ?
          WHERE m.competition_code = ? AND m.season = ? AND m.matchday BETWEEN ? AND ?
            AND m.kickoff_utc <= ? AND m.kickoff_utc >= ? AND (? IS NULL OR m.kickoff_utc < ?)
            AND m.status NOT IN ('CANCELLED', 'AWARDED')`,
      )
      .bind(userId, s.competition_code, s.season, s.start_matchday, s.end_matchday, now, member.joined_at, member.left_at, member.left_at)
      .first<{ offered: number; predicted: number }>(),
    db
      .prepare(
        `SELECT COUNT(*) AS n, COALESCE(SUM(outcome_ok), 0) AS outcomes,
                COALESCE(SUM(rarity = 'exact'), 0) AS r_exact, COALESCE(SUM(rarity = 'rare'), 0) AS r_rare,
                COALESCE(SUM(rarity = 'tres_rare'), 0) AS r_tres_rare, COALESCE(SUM(rarity = 'unique'), 0) AS r_unique,
                COALESCE(SUM(CASE WHEN x2 = 1 AND outcome_ok = 1 THEN total / 2 ELSE 0 END), 0) AS x2_points
           FROM match_points WHERE session_id = ? AND user_id = ? AND provisional = 0`,
      )
      .bind(s.id, userId)
      .first<{ n: number; outcomes: number; r_exact: number; r_rare: number; r_tres_rare: number; r_unique: number; x2_points: number }>(),
    db
      .prepare(
        `SELECT COUNT(*) AS n FROM x2_uses x JOIN matches m ON m.id = x.match_id
          WHERE x.session_id = ? AND x.user_id = ? AND (? OR m.kickoff_utc <= ?)`,
      )
      .bind(s.id, userId, viewerId === userId ? 1 : 0, now)
      .first<{ n: number }>(),
    db
      .prepare(
        `SELECT matchday, SUM(total) AS points FROM match_points
          WHERE session_id = ? AND user_id = ? AND provisional = 0
          GROUP BY matchday ORDER BY points DESC, matchday LIMIT 1`,
      )
      .bind(s.id, userId)
      .first<{ matchday: number; points: number }>(),
    db
      .prepare(
        `SELECT mp.match_id, mp.total FROM match_points mp JOIN matches m ON m.id = mp.match_id
          WHERE mp.session_id = ? AND mp.user_id = ? AND mp.provisional = 0
          ORDER BY mp.total DESC, m.kickoff_utc, m.id LIMIT 1`,
      )
      .bind(s.id, userId)
      .first<{ match_id: number; total: number }>(),
    db
      .prepare(
        `SELECT t.id, t.name, COUNT(*) AS cnt, SUM(mp.outcome_ok) AS ok
           FROM match_points mp
           JOIN matches m ON m.id = mp.match_id
           JOIN teams t ON t.id IN (m.home_team_id, m.away_team_id)
          WHERE mp.session_id = ? AND mp.user_id = ? AND mp.provisional = 0
          GROUP BY t.id, t.name ORDER BY cnt DESC, t.name`,
      )
      .bind(s.id, userId)
      .all<{ id: number; name: string; cnt: number; ok: number }>(),
    db
      .prepare(
        `SELECT COALESCE(SUM(p.home > p.away), 0) AS m1, COALESCE(SUM(p.home = p.away), 0) AS mn, COALESCE(SUM(p.home < p.away), 0) AS m2,
                COALESCE(SUM(m.home_score > m.away_score), 0) AS r1, COALESCE(SUM(m.home_score = m.away_score), 0) AS rn,
                COALESCE(SUM(m.home_score < m.away_score), 0) AS r2
           FROM match_points mp
           JOIN predictions p ON p.user_id = mp.user_id AND p.match_id = mp.match_id
           JOIN matches m ON m.id = mp.match_id
          WHERE mp.session_id = ? AND mp.user_id = ? AND mp.provisional = 0`,
      )
      .bind(s.id, userId)
      .first<{ m1: number; mn: number; m2: number; r1: number; rn: number; r2: number }>(),
    completeMatchdays(db, s),
  ]);

  const history = await ranksAfter(db, s.id, complete);
  const n = agg?.n ?? 0;
  const used = x2used?.n ?? 0;
  return {
    total: me?.total ?? 0,
    rank: me?.rank ?? 0,
    participation: { predicted: participation?.predicted ?? 0, offered: participation?.offered ?? 0 },
    outcomeRate: n === 0 ? 0 : round3((agg?.outcomes ?? 0) / n),
    exacts: { exact: agg?.r_exact ?? 0, rare: agg?.r_rare ?? 0, tres_rare: agg?.r_tres_rare ?? 0, unique: agg?.r_unique ?? 0 },
    x2: { used, left: s.x2_per_player - used, points: agg?.x2_points ?? 0 },
    bestMatchday: bestMd ? { matchday: bestMd.matchday, points: bestMd.points } : null,
    bestPerf: bestPerf ? { matchId: bestPerf.match_id, points: bestPerf.total } : null,
    byTeam: teams.results.map((t) => ({ teamId: t.id, name: t.name, outcomeRate: round3(t.ok / t.cnt), count: t.cnt })),
    rankHistory: complete.map((md) => ({ matchday: md, rank: history.get(md)?.get(userId) ?? 0 })),
    tendency: {
      mine: { "1": tendency?.m1 ?? 0, N: tendency?.mn ?? 0, "2": tendency?.m2 ?? 0 },
      real: { "1": tendency?.r1 ?? 0, N: tendency?.rn ?? 0, "2": tendency?.r2 ?? 0 },
    },
  };
}
