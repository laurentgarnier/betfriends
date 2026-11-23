import { LEAGUES } from "../domain/competitions";
import { homeOdds, type TeamForm } from "../domain/homeOdds";
import { prepareTeamPool } from "../domain/teamNames";
import type { Env } from "../env";
import type { Fetch } from "./footballData";
import { logStatement, logSync } from "./log";

const BASE_URL = "https://api.the-odds-api.com/v4";
const KICKOFF_TOLERANCE_MS = 12 * 3600000;
const FALLBACK_HORIZON_MS = 48 * 3600000;

type OddsOutcome = { name: string; price: number };
type OddsEvent = {
  id?: string;
  commence_time: string;
  home_team: string;
  away_team: string;
  bookmakers?: { key?: string; markets?: { key: string; outcomes?: OddsOutcome[] }[] }[];
};
type Candidate = { id: number; name: string; names: string[]; odds_name: string | null };
type MatchRow = { id: number; kickoff_utc: string; home_team_id: number; away_team_id: number; odds_source: string | null };

const errorDetail = (e: unknown) => (e instanceof Error ? e.message : String(e));
const round2 = (x: number) => Math.round(x * 100) / 100;

async function fetchEvents(key: string, sportKey: string, f: Fetch): Promise<OddsEvent[]> {
  const url = `${BASE_URL}/sports/${encodeURIComponent(sportKey)}/odds?apiKey=${encodeURIComponent(key)}&regions=eu&markets=h2h&oddsFormat=decimal`;
  const res = await f(url, {});
  if (!res.ok) {
    await res.body?.cancel();
    throw new Error(`The Odds API ${sportKey} : HTTP ${res.status} ${res.statusText}`.trim());
  }
  const body = await res.json();
  if (!Array.isArray(body)) throw new Error(`The Odds API ${sportKey} : réponse invalide`);
  return body as OddsEvent[];
}

/** Moyenne des cotes h2h de tous les bookmakers complets (3 issues), arrondie à 2 décimales. */
function averageOdds(ev: OddsEvent): { home: number; draw: number; away: number } | null {
  let n = 0;
  const sum = { home: 0, draw: 0, away: 0 };
  for (const b of ev.bookmakers ?? []) {
    const outcomes = b.markets?.find((m) => m.key === "h2h")?.outcomes ?? [];
    const price = (name: string) => outcomes.find((o) => o.name === name)?.price;
    const h = price(ev.home_team), d = price("Draw"), a = price(ev.away_team);
    if (![h, d, a].every((p) => typeof p === "number" && Number.isFinite(p) && p > 0)) continue;
    sum.home += h!;
    sum.draw += d!;
    sum.away += a!;
    n++;
  }
  return n === 0 ? null : { home: round2(sum.home / n), draw: round2(sum.draw / n), away: round2(sum.away / n) };
}

/**
 * Cotes : importe les cotes moyennes The Odds API (avant le coup d'envoi), puis calcule des cotes maison
 * pour les matchs des 48 h sans aucune cote. Ne lève jamais (erreurs dans sync_log, job "odds:<code>").
 */
export async function syncOdds(env: Env, code: string, now: Date, f: Fetch = (input, init) => fetch(input, init)): Promise<{ updated: number; fallback: number }> {
  const db = env.DB;
  const job = `odds:${code}`;
  let updated = 0;
  let fallback = 0;
  try {
    const comp = await db
      .prepare("SELECT season, standings_json FROM competitions WHERE code = ? ORDER BY season DESC LIMIT 1")
      .bind(code)
      .first<{ season: number; standings_json: string | null }>();
    if (!comp) {
      await logSync(db, job, false, "compétition inconnue");
      return { updated, fallback };
    }
    const sportKey = LEAGUES[code]?.oddsSportKey;
    try {
      if (!sportKey) throw new Error(`pas de clé de sport The Odds API pour ${code}`);
      if (!env.ODDS_API_KEY) throw new Error("clé absente: ODDS_API_KEY");
      updated = await applyEvents(db, job, code, comp.season, await fetchEvents(env.ODDS_API_KEY, sportKey, f), now);
    } catch (e) {
      await logSync(db, job, false, errorDetail(e));
    }
    fallback = await applyFallback(db, code, comp.season, comp.standings_json, now);
  } catch (e) {
    await logSync(db, job, false, errorDetail(e));
  }
  return { updated, fallback };
}

async function applyEvents(db: D1Database, job: string, code: string, season: number, events: OddsEvent[], now: Date): Promise<number> {
  const teams = (
    await db
      .prepare(
        `SELECT id, name, short_name, tla, odds_name FROM teams
          WHERE id IN (SELECT home_team_id FROM matches WHERE competition_code = ?1 AND season = ?2
                       UNION SELECT away_team_id FROM matches WHERE competition_code = ?1 AND season = ?2)`,
      )
      .bind(code, season)
      .all<{ id: number; name: string; short_name: string | null; tla: string | null; odds_name: string | null }>()
  ).results;
  const pool = prepareTeamPool<Candidate>(
    teams.map((t) => ({
      id: t.id,
      name: t.name,
      odds_name: t.odds_name,
      names: [t.odds_name, t.name, t.short_name, t.tla].filter((n): n is string => !!n),
    })),
  );
  const matches = (
    await db
      .prepare("SELECT id, kickoff_utc, home_team_id, away_team_id, odds_source FROM matches WHERE competition_code = ? AND season = ?")
      .bind(code, season)
      .all<MatchRow>()
  ).results;

  const t = now.toISOString();
  const stmts: D1PreparedStatement[] = [];
  const oddsIdx: number[] = [];
  const named = new Set<number>();

  for (const ev of events) {
    if (typeof ev?.home_team !== "string" || typeof ev?.away_team !== "string") continue;
    const commence = Date.parse(ev.commence_time);
    const home = pool.find(ev.home_team);
    const away = pool.find(ev.away_team);
    const found =
      home && away && !Number.isNaN(commence)
        ? matches.filter(
            (m) =>
              m.home_team_id === home.id && m.away_team_id === away.id && Math.abs(Date.parse(m.kickoff_utc) - commence) <= KICKOFF_TOLERANCE_MS,
          )
        : [];
    const label = `${ev.home_team} - ${ev.away_team}`;
    if (found.length === 0) {
      stmts.push(logStatement(db, job, false, `club inconnu: ${label}`));
      continue;
    }
    if (found.length > 1) {
      stmts.push(logStatement(db, job, false, `ambigu: ${label} (${found.length} matchs)`));
      continue;
    }
    const m = found[0];

    // mémorise le nom The Odds API des clubs, sans écraser une valeur existante (correction admin possible)
    for (const [c, name] of [[home!, ev.home_team], [away!, ev.away_team]] as const) {
      if (c.odds_name === null && !named.has(c.id)) {
        named.add(c.id);
        stmts.push(db.prepare("UPDATE teams SET odds_name = ? WHERE id = ? AND odds_name IS NULL").bind(name, c.id));
      }
    }

    const avg = averageOdds(ev);
    if (!avg || m.odds_source === "admin" || Date.parse(m.kickoff_utc) <= now.getTime()) continue;
    stmts.push(
      db
        .prepare(
          `UPDATE matches SET odds_home = ?, odds_draw = ?, odds_away = ?, odds_source = 'api', odds_updated_at = ?
            WHERE id = ? AND odds_source IS NOT 'admin' AND julianday(kickoff_utc) > julianday(?)`,
        )
        .bind(avg.home, avg.draw, avg.away, t, m.id, t),
    );
    oddsIdx.push(stmts.length - 1);
  }
  if (stmts.length === 0) return 0;
  const results = await db.batch(stmts);
  return oddsIdx.filter((i) => (results[i].meta?.changes ?? 0) > 0).length;
}


async function applyFallback(db: D1Database, code: string, season: number, standingsJson: string | null, now: Date): Promise<number> {
  const from = now.getTime();
  const to = from + FALLBACK_HORIZON_MS;
  const rows = (
    await db
      .prepare(
        `SELECT id, kickoff_utc, home_team_id, away_team_id FROM matches
          WHERE competition_code = ? AND season = ? AND odds_home IS NULL AND odds_source IS NOT 'admin'
            AND kickoff_utc >= ? AND kickoff_utc <= ?`,
      )
      .bind(code, season, new Date(from - 60000).toISOString(), new Date(to + 60000).toISOString())
      .all<{ id: number; kickoff_utc: string; home_team_id: number; away_team_id: number }>()
  ).results.filter((m) => {
    const k = Date.parse(m.kickoff_utc);
    return k > from && k <= to;
  });
  if (rows.length === 0) return 0;

  const standings = new Map<number, { playedGames: number; points: number }>();
  try {
    for (const s of JSON.parse(standingsJson ?? "[]") as { teamId: number; playedGames: number; points: number }[]) {
      standings.set(s.teamId, { playedGames: s.playedGames, points: s.points });
    }
  } catch {
    // classement illisible : cotes par défaut
  }

  // 5 derniers matchs terminés de chaque club (points : 3 victoire, 1 nul), en une seule requête SQL
  const ids = [...new Set(rows.flatMap((m) => [m.home_team_id, m.away_team_id]))];
  const formRows = await db
    .prepare(
      `WITH ids AS (SELECT value AS team_id FROM json_each(?1)),
       played AS (
         SELECT ids.team_id, m.kickoff_utc, m.id,
                CASE WHEN m.home_score = m.away_score THEN 1
                     WHEN (m.home_team_id = ids.team_id) = (m.home_score > m.away_score) THEN 3 ELSE 0 END AS pts
           FROM ids JOIN matches m ON m.home_team_id = ids.team_id OR m.away_team_id = ids.team_id
          WHERE m.competition_code = ?2 AND m.season = ?3 AND m.status = 'FINISHED'
            AND m.home_score IS NOT NULL AND m.away_score IS NOT NULL
       ),
       ranked AS (
         SELECT team_id, pts, ROW_NUMBER() OVER (PARTITION BY team_id ORDER BY kickoff_utc DESC, id DESC) AS rn FROM played
       )
       SELECT team_id, SUM(pts) AS pts, COUNT(*) AS games FROM ranked WHERE rn <= 5 GROUP BY team_id`,
    )
    .bind(JSON.stringify(ids), code, season)
    .all<{ team_id: number; pts: number; games: number }>();
  const last5 = new Map(formRows.results.map((r) => [r.team_id, { pts: r.pts, games: r.games }]));
  const form = (id: number): TeamForm => {
    const s = standings.get(id);
    const l = last5.get(id) ?? { pts: 0, games: 0 };
    return { playedGames: s?.playedGames ?? 0, points: s?.points ?? 0, last5Points: l.pts, last5Games: l.games };
  };

  const t = now.toISOString();
  const stmts = rows.map((m) => {
    const o = homeOdds(form(m.home_team_id), form(m.away_team_id));
    return db
      .prepare(
        `UPDATE matches SET odds_home = ?, odds_draw = ?, odds_away = ?, odds_source = 'maison', odds_updated_at = ?
          WHERE id = ? AND odds_source IS NOT 'admin' AND odds_home IS NULL AND julianday(kickoff_utc) > julianday(?)`,
      )
      .bind(o.home, o.draw, o.away, t, m.id, t);
  });
  const results = await db.batch(stmts);
  return results.filter((r) => (r.meta?.changes ?? 0) > 0).length;
}
