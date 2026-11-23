import { fromSportApi, type MatchStatus } from "../domain/status";
import { prepareTeamPool, type TeamPool } from "../domain/teamNames";
import type { Env } from "../env";
import { recomputeMatches } from "../services/points";
import type { Fetch } from "./footballData";
import { logStatement, logSync } from "./log";

const BASE_URL = "https://sportapi.ai/api";
const JOB = "live";
const WINDOW_BEFORE_MS = 150 * 60000; // coup d'envoi jusqu'à 2 h 30 avant maintenant
const WINDOW_AFTER_MS = 5 * 60000; // … ou dans les 5 prochaines minutes
const LIVE_MAX_MS = 6 * 3600000; // un match LIVE/SUSPENDED reste suivi jusqu'à 6 h après le coup d'envoi
const KICKOFF_TOLERANCE_MS = 12 * 3600000;

// Forme d'une fixture SportAPI (seuls les champs utilisés)
export type SaFixture = {
  id: string | number;
  kickoff_utc: string;
  status: string;
  minute?: number | string | null;
  home_team: string;
  away_team: string;
  home_score: number | null;
  away_score: number | null;
};

/** Client SportAPI. Le fetch par défaut est résolu à l'appel (remplaçable dans les tests). */
export function sportApi(key: string, f: Fetch = (input, init) => fetch(input, init)) {
  return {
    async fixturesByDate(date: string): Promise<SaFixture[]> {
      const res = await f(`${BASE_URL}/fixtures/date/${date}`, { headers: { "X-Api-Key": key } });
      if (!res.ok) {
        await res.body?.cancel();
        throw new Error(`SportAPI ${date} : HTTP ${res.status} ${res.statusText}`.trim());
      }
      const body = (await res.json()) as { success?: boolean; data?: unknown };
      if (!body.success || !Array.isArray(body.data)) throw new Error(`SportAPI ${date} : réponse invalide`);
      return body.data as SaFixture[];
    },
  };
}

type WindowMatch = {
  id: number;
  competition_code: string;
  season: number;
  kickoff_utc: string;
  home_team_id: number;
  away_team_id: number;
  status: MatchStatus;
  live_minute: string | null;
  home_score: number | null;
  away_score: number | null;
};
type Candidate = { id: number; name: string; names: string[]; sportapi_name: string | null };

const errorDetail = (e: unknown) => (e instanceof Error ? e.message : String(e));
const utcDate = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/**
 * Direct : met à jour statut, minute et score des matchs « en fenêtre » à partir de SportAPI.
 * N'appelle SportAPI que s'il existe un tel match ; ne lève jamais (erreurs dans sync_log, job "live").
 */
export async function syncLive(env: Env, now: Date, f?: Fetch): Promise<{ called: boolean; updated: number }> {
  const db = env.DB;
  const from = now.getTime() - WINDOW_BEFORE_MS;
  const to = now.getTime() + WINDOW_AFTER_MS;
  const liveFrom = now.getTime() - LIVE_MAX_MS;
  // préfiltre large sur la chaîne (index), filtre exact en JS (formats ISO avec ou sans millisecondes)
  const rows = (
    await db
      .prepare(
        `SELECT id, competition_code, season, kickoff_utc, home_team_id, away_team_id, status, live_minute, home_score, away_score
           FROM matches
          WHERE kickoff_utc >= ? AND kickoff_utc <= ? AND score_source IS NOT 'admin'
            AND EXISTS (SELECT 1 FROM sessions s WHERE s.closed_at IS NULL
                           AND s.competition_code = matches.competition_code AND s.season = matches.season)
            AND status NOT IN ('FINISHED', 'CANCELLED', 'AWARDED', 'POSTPONED')`,
      )
      .bind(new Date(liveFrom - 60000).toISOString(), new Date(to + 60000).toISOString())
      .all<WindowMatch>()
  ).results;
  // fenêtre normale, ou match encore en cours/suspendu au-delà (prolongations, retard, cron manqué) jusqu'à 6 h
  const window = rows.filter((m) => {
    const t = Date.parse(m.kickoff_utc);
    return (t >= from && t <= to) || ((m.status === "LIVE" || m.status === "SUSPENDED") && t > liveFrom && t <= to);
  });
  if (window.length === 0) return { called: false, updated: 0 };

  try {
    const today = utcDate(now.getTime());
    const dates = new Set([today]);
    for (const m of window) dates.add(utcDate(Date.parse(m.kickoff_utc)));
    const client = sportApi(env.SPORTAPI_KEY, f);
    const byId = new Map<string, SaFixture>();
    for (const d of [...dates].sort()) {
      for (const fx of await client.fixturesByDate(d)) byId.set(String(fx.id), fx);
    }
    return { called: true, updated: await applyFixtures(db, window, [...byId.values()]) };
  } catch (e) {
    await logSync(db, JOB, false, errorDetail(e));
    return { called: true, updated: 0 };
  }
}

type Pool = { candidates: Map<number, Candidate>; teams: TeamPool<Candidate> };

async function applyFixtures(db: D1Database, window: WindowMatch[], allFixtures: SaFixture[]): Promise<number> {
  // fixtures hors de la plage globale de la fenêtre (± tolérance) écartées avant toute comparaison de noms
  const kickoffs = window.map((m) => Date.parse(m.kickoff_utc));
  const rangeFrom = Math.min(...kickoffs) - KICKOFF_TOLERANCE_MS;
  const rangeTo = Math.max(...kickoffs) + KICKOFF_TOLERANCE_MS;
  const fixtures = allFixtures
    .filter((fx) => typeof fx?.home_team === "string" && typeof fx.away_team === "string")
    .map((fx) => ({ fx, at: Date.parse(fx.kickoff_utc) }))
    .filter(({ at }) => at >= rangeFrom && at <= rangeTo);

  const pools = new Map<string, Pool>();
  async function poolOf(code: string, season: number): Promise<Pool> {
    const k = `${code}:${season}`;
    let pool = pools.get(k);
    if (!pool) {
      const teams = (
        await db
          .prepare(
            `SELECT id, name, short_name, tla, sportapi_name FROM teams
              WHERE id IN (SELECT home_team_id FROM matches WHERE competition_code = ?1 AND season = ?2
                           UNION SELECT away_team_id FROM matches WHERE competition_code = ?1 AND season = ?2)`,
          )
          .bind(code, season)
          .all<{ id: number; name: string; short_name: string | null; tla: string | null; sportapi_name: string | null }>()
      ).results;
      const candidates = teams.map((t) => ({
        id: t.id,
        name: t.name,
        sportapi_name: t.sportapi_name,
        names: [t.sportapi_name, t.name, t.short_name, t.tla].filter((n): n is string => !!n),
      }));
      pool = { candidates: new Map(candidates.map((c) => [c.id, c])), teams: prepareTeamPool(candidates) };
      pools.set(k, pool);
    }
    return pool;
  }

  const t = new Date().toISOString();
  const stmts: D1PreparedStatement[] = [];
  const changed: number[] = [];
  const named = new Set<number>();
  let updated = 0;

  for (const m of window) {
    const pool = await poolOf(m.competition_code, m.season);
    const kickoff = Date.parse(m.kickoff_utc);
    const label = `${pool.candidates.get(m.home_team_id)?.name ?? m.home_team_id} - ${
      pool.candidates.get(m.away_team_id)?.name ?? m.away_team_id
    }`;
    const found = fixtures
      .filter(
        ({ fx, at }) =>
          Math.abs(at - kickoff) <= KICKOFF_TOLERANCE_MS &&
          pool.teams.find(fx.home_team)?.id === m.home_team_id &&
          pool.teams.find(fx.away_team)?.id === m.away_team_id,
      )
      .map(({ fx }) => fx);
    if (found.length === 0) {
      stmts.push(logStatement(db, JOB, false, `match non trouvé: ${label}`));
      continue;
    }
    if (found.length > 1) {
      stmts.push(logStatement(db, JOB, false, `ambigu: ${label} (${found.length} fixtures)`));
      continue;
    }
    const fx = found[0];

    // mémorise le nom SportAPI des clubs, sans écraser une valeur existante (correction admin possible)
    for (const [teamId, name] of [[m.home_team_id, fx.home_team], [m.away_team_id, fx.away_team]] as const) {
      const c = pool.candidates.get(teamId);
      if (c && c.sportapi_name === null && !named.has(teamId)) {
        named.add(teamId);
        stmts.push(db.prepare("UPDATE teams SET sportapi_name = ? WHERE id = ? AND sportapi_name IS NULL").bind(name, teamId));
      }
    }

    let status: MatchStatus;
    try {
      status = fromSportApi(fx.status);
    } catch (e) {
      stmts.push(logStatement(db, JOB, false, `${errorDetail(e)} (${label})`));
      continue;
    }
    const rawMinute = fx.minute == null ? "" : String(fx.minute).trim();
    const minute = status === "LIVE" && rawMinute !== "" ? rawMinute : null;
    const home = fx.home_score ?? null;
    const away = fx.away_score ?? null;
    const scoreOrStatusChanged = status !== m.status || home !== m.home_score || away !== m.away_score;
    if (!scoreOrStatusChanged && minute === m.live_minute) continue;

    stmts.push(
      db
        .prepare(
          `UPDATE matches SET status = ?, live_minute = ?, home_score = ?, away_score = ?, sportapi_fixture_id = ?,
                              score_source = 'sportapi', updated_at = ?
            WHERE id = ? AND score_source IS NOT 'admin'`,
        )
        .bind(status, minute, home, away, String(fx.id), t, m.id),
    );
    updated++;
    if (scoreOrStatusChanged) changed.push(m.id);
  }

  if (stmts.length > 0) await db.batch(stmts);
  await recomputeMatches(db, changed);
  return updated;
}
