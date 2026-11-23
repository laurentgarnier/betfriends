import { LEAGUES } from "../domain/competitions";
import { fromFootballData, type MatchStatus } from "../domain/status";
import type { Env } from "../env";
import { recomputeMatches } from "../services/points";
import { logStatement, logSync } from "./log";

export type Fetch = typeof fetch;

const BASE_URL = "https://api.football-data.org/v4";

// Formes de réponse football-data.org v4 (seuls les champs utilisés)
type FdTeam = { id: number | null; name: string | null; shortName?: string | null; tla?: string | null; crest?: string | null };
type FdCompetition = { name?: string; currentSeason: { startDate: string; currentMatchday?: number | null } };
type FdMatch = {
  id: number;
  utcDate: string;
  status: string;
  matchday: number | null;
  homeTeam: FdTeam;
  awayTeam: FdTeam;
  score?: { fullTime?: { home: number | null; away: number | null } };
};
type FdStandingRow = {
  position: number;
  team: { id: number };
  playedGames: number;
  won: number;
  draw: number;
  lost: number;
  points: number;
  goalsFor: number;
  goalsAgainst: number;
  goalDifference: number;
};
type FdStandings = { standings: { type: string; table: FdStandingRow[] }[] };

export type MatchesFilter = { dateFrom?: string; dateTo?: string; matchday?: number };

export class FootballDataHttpError extends Error {
  constructor(readonly status: number, statusText: string, detail?: string) {
    super(`HTTP ${status} ${statusText}`.trim() + (detail ? ` : ${detail}` : ""));
  }
}

/** Message d'erreur renvoyé par football-data ({ message }), tronqué ; absent si le corps n'est pas exploitable. */
async function apiErrorMessage(res: Response): Promise<string | undefined> {
  try {
    const text = await res.text();
    let message: unknown = text;
    try {
      message = (JSON.parse(text) as { message?: unknown }).message;
    } catch {
      // corps non JSON : on garde le texte brut
    }
    if (typeof message !== "string") return undefined;
    const clean = message.replace(/\s+/g, " ").trim();
    return clean ? clean.slice(0, 200) : undefined;
  } catch {
    return undefined;
  }
}

/** Client football-data.org v4. Le fetch par défaut est résolu à l'appel (remplaçable dans les tests). */
export function footballData(token: string, f: Fetch = (input, init) => fetch(input, init)) {
  async function get<T>(path: string, params: Record<string, string | number | undefined> = {}): Promise<T> {
    const url = new URL(BASE_URL + path);
    for (const [k, v] of Object.entries(params)) if (v !== undefined) url.searchParams.set(k, String(v));
    const res = await f(url.toString(), { headers: { "X-Auth-Token": token } });
    if (!res.ok) throw new FootballDataHttpError(res.status, res.statusText, await apiErrorMessage(res));
    return (await res.json()) as T;
  }
  return {
    competition: (code: string) => get<FdCompetition>(`/competitions/${code}`),
    teams: (code: string, season: number) => get<{ teams: FdTeam[] }>(`/competitions/${code}/teams`, { season }),
    matches: (code: string, season: number, opts: MatchesFilter = {}) =>
      get<{ matches: FdMatch[] }>(`/competitions/${code}/matches`, { season, ...opts }),
    standings: (code: string, season: number) => get<FdStandings>(`/competitions/${code}/standings`, { season }),
  };
}

const errorDetail = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Exécute une synchro : journalise le succès ou l'erreur, ne lève jamais. */
async function guarded(db: D1Database, job: string, run: () => Promise<string | undefined>): Promise<void> {
  let detail: string | undefined;
  try {
    detail = await run();
  } catch (e) {
    await logSync(db, job, false, errorDetail(e));
    return;
  }
  await logSync(db, job, true, detail);
}

/** Exécute des requêtes dans l'ordre, par lots. */
async function batchAll(db: D1Database, stmts: D1PreparedStatement[]): Promise<void> {
  for (let i = 0; i < stmts.length; i += 100) await db.batch(stmts.slice(i, i + 100));
}

/** Saison de repli : année du dernier 1er août (UTC). */
export function provisionalSeason(now = new Date()): number {
  const y = now.getUTCFullYear();
  return now.getTime() >= Date.UTC(y, 7, 1) ? y : y - 1;
}

async function upsertCompetition(db: D1Database, code: string, season: number, name: string, currentMatchday: number | null) {
  await db
    .prepare(
      `INSERT INTO competitions (code, season, name, current_matchday, odds_sport_key, enabled) VALUES (?, ?, ?, ?, ?, 1)
       ON CONFLICT (code, season) DO UPDATE SET name = excluded.name, odds_sport_key = excluded.odds_sport_key, enabled = 1,
         current_matchday = COALESCE(excluded.current_matchday, current_matchday)`,
    )
    .bind(code, season, name, currentMatchday, LEAGUES[code]?.oddsSportKey ?? null)
    .run();
}

/**
 * Prépare la compétition pour une session : saison courante (football-data), ligne competitions activée,
 * puis clubs, calendrier complet et classement. Si football-data est injoignable, repli sur la saison
 * provisoire (la synchro quotidienne réessaiera) : la création de session n'échoue jamais pour ça.
 */
export async function ensureCompetition(env: Env, code: string, f?: Fetch): Promise<number> {
  const db = env.DB;
  const job = `referentiel:${code}`;
  let comp: FdCompetition;
  let season: number;
  try {
    comp = await footballData(env.FOOTBALL_DATA_TOKEN, f).competition(code);
    season = Number(comp.currentSeason?.startDate?.slice(0, 4));
    if (!Number.isInteger(season)) throw new Error(`currentSeason.startDate invalide : ${comp.currentSeason?.startDate}`);
  } catch (e) {
    season = provisionalSeason();
    await upsertCompetition(db, code, season, LEAGUES[code]?.name ?? code, null);
    await logSync(db, job, false, errorDetail(e));
    return season;
  }
  const known = await db
    .prepare(
      `SELECT EXISTS (SELECT 1 FROM competitions WHERE code = ?1 AND season = ?2)
          AND EXISTS (SELECT 1 FROM matches WHERE competition_code = ?1 AND season = ?2) AS ok`,
    )
    .bind(code, season)
    .first<{ ok: number }>();
  await upsertCompetition(db, code, season, comp.name ?? LEAGUES[code]?.name ?? code, comp.currentSeason.currentMatchday ?? null);
  // déjà importée : la synchro quotidienne la tient à jour, pas de synchro complète dans la requête HTTP
  if (known?.ok) return season;
  await syncTeams(env, code, season, f);
  await syncMatches(env, code, season, undefined, f);
  await syncStandings(env, code, season, f);
  await logSync(db, job, true);
  return season;
}

const upsertTeam = (db: D1Database, t: FdTeam) =>
  db
    .prepare(
      `INSERT INTO teams (id, name, short_name, tla, crest_url) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (id) DO UPDATE SET name = excluded.name, short_name = excluded.short_name, tla = excluded.tla, crest_url = excluded.crest_url`,
    )
    .bind(t.id, t.name ?? String(t.id), t.shortName ?? null, t.tla ?? null, t.crest ?? null);

const insertTeamIfMissing = (db: D1Database, t: FdTeam) =>
  db
    .prepare("INSERT INTO teams (id, name, short_name, tla, crest_url) VALUES (?, ?, ?, ?, ?) ON CONFLICT (id) DO NOTHING")
    .bind(t.id, t.name ?? String(t.id), t.shortName ?? null, t.tla ?? null, t.crest ?? null);

/** Clubs de la compétition (nom, nom court, sigle, écusson) ; les correspondances SportAPI/cotes sont conservées. */
export async function syncTeams(env: Env, code: string, season: number, f?: Fetch): Promise<void> {
  const db = env.DB;
  await guarded(db, `football-data:teams:${code}`, async () => {
    const { teams } = await footballData(env.FOOTBALL_DATA_TOKEN, f).teams(code, season);
    const valid = teams.filter((t) => t.id != null);
    await batchAll(db, valid.map((t) => upsertTeam(db, t)));
    return `${valid.length} clubs`;
  });
}

type ExistingMatch = {
  id: number;
  status: MatchStatus;
  kickoff_utc: string;
  matchday: number;
  home_score: number | null;
  away_score: number | null;
  score_source: string | null;
};

/**
 * Calendrier, statuts et scores finaux. Score et statut corrigés par l'admin (score_source = 'admin') conservés,
 * horaire et journée toujours mis à jour. Le score football-data
 * (retardé) ne remplace pas un score final SportAPI : en cas d'écart, alerte dans sync_log.
 * Recalcule les points des matchs dont le score ou le statut a changé.
 */
export async function syncMatches(env: Env, code: string, season: number, opts?: MatchesFilter, f?: Fetch): Promise<void> {
  const db = env.DB;
  const job = `football-data:matches:${code}`;
  await guarded(db, job, async () => {
    const { matches } = await footballData(env.FOOTBALL_DATA_TOKEN, f).matches(code, season, opts);
    const existing = new Map(
      (
        await db
          .prepare(
            `SELECT id, status, kickoff_utc, matchday, home_score, away_score, score_source
               FROM matches WHERE id IN (SELECT value FROM json_each(?))`,
          )
          .bind(JSON.stringify(matches.map((m) => m.id)))
          .all<ExistingMatch>()
      ).results.map((r) => [r.id, r]),
    );
    const now = new Date().toISOString();
    const teamStmts: D1PreparedStatement[] = [];
    const seenTeams = new Set<number>();
    const matchStmts: D1PreparedStatement[] = [];
    const changed: number[] = [];
    const logStmts: D1PreparedStatement[] = []; // alertes écrites avec le reste, sans requête par ligne

    for (const m of matches) {
      let status: MatchStatus;
      try {
        status = fromFootballData(m.status);
      } catch {
        logStmts.push(logStatement(db, job, false, `statut inconnu « ${m.status} » match ${m.id}`));
        continue;
      }
      const kickoffMs = Date.parse(m.utcDate);
      if (m.homeTeam?.id == null || m.awayTeam?.id == null || m.matchday == null || Number.isNaN(kickoffMs)) {
        logStmts.push(logStatement(db, job, false, `match ${m.id} incomplet (clubs, journée ou date inconnus)`));
        continue;
      }
      // format unique en base (toISOString) : les comparaisons de chaînes en SQL restent exactes
      const kickoff = new Date(kickoffMs).toISOString();
      for (const t of [m.homeTeam, m.awayTeam]) {
        if (!seenTeams.has(t.id!)) {
          seenTeams.add(t.id!);
          teamStmts.push(insertTeamIfMissing(db, t));
        }
      }
      const fh = m.score?.fullTime?.home ?? null;
      const fa = m.score?.fullTime?.away ?? null;
      const hasScore = fh !== null && fa !== null;
      const ex = existing.get(m.id);

      if (!ex) {
        matchStmts.push(
          db
            .prepare(
              `INSERT INTO matches (id, competition_code, season, matchday, kickoff_utc, home_team_id, away_team_id, status,
                                    home_score, away_score, score_source, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            )
            .bind(m.id, code, season, m.matchday, kickoff, m.homeTeam.id, m.awayTeam.id, status,
              hasScore ? fh : null, hasScore ? fa : null, hasScore ? "football-data" : null, now),
        );
        continue;
      }
      let newStatus = status;
      let home = ex.home_score;
      let away = ex.away_score;
      let source = ex.score_source;
      if (ex.score_source === "admin") {
        // score / statut corrigés par l'admin : seuls l'horaire et la journée suivent football-data
        newStatus = ex.status;
      } else if (ex.score_source === "sportapi" && ex.status === "FINISHED") {
        // score final SportAPI : football-data (retardé) ne sert que de contrôle
        newStatus = ex.status;
        if (status === "FINISHED" && hasScore && (fh !== ex.home_score || fa !== ex.away_score)) {
          logStmts.push(logStatement(db, job, false, `écart de score match ${m.id}`));
        }
      } else if (ex.score_source === "sportapi" && ex.status === "LIVE" && status !== "FINISHED") {
        // direct SportAPI en cours : football-data, en retard, ne le fait pas reculer
        newStatus = ex.status;
      } else if (hasScore) {
        home = fh;
        away = fa;
        source = "football-data";
      }

      const scoreOrStatusChanged = newStatus !== ex.status || home !== ex.home_score || away !== ex.away_score;
      if (!scoreOrStatusChanged && kickoff === ex.kickoff_utc && m.matchday === ex.matchday && source === ex.score_source) continue;
      matchStmts.push(
        db
          .prepare(
            // une correction admin arrivée entre la lecture et l'écriture garde son score et son statut
            `UPDATE matches SET matchday = ?1, kickoff_utc = ?2,
                    status = CASE WHEN score_source IS 'admin' THEN status ELSE ?3 END,
                    home_score = CASE WHEN score_source IS 'admin' THEN home_score ELSE ?4 END,
                    away_score = CASE WHEN score_source IS 'admin' THEN away_score ELSE ?5 END,
                    score_source = CASE WHEN score_source IS 'admin' THEN score_source ELSE ?6 END,
                    updated_at = ?7
              WHERE id = ?8`,
          )
          .bind(m.matchday, kickoff, newStatus, home, away, source, now, m.id),
      );
      if (scoreOrStatusChanged) changed.push(m.id);
    }

    await batchAll(db, [...teamStmts, ...matchStmts, ...logStmts]);
    await recomputeMatches(db, changed);
    return `${matches.length} matchs reçus, ${changed.length} recalculés`;
  });
}

/** Classement général (standings type TOTAL), stocké normalisé dans competitions.standings_json. */
export async function syncStandings(env: Env, code: string, season: number, f?: Fetch): Promise<void> {
  const db = env.DB;
  await guarded(db, `football-data:standings:${code}`, async () => {
    const data = await footballData(env.FOOTBALL_DATA_TOKEN, f).standings(code, season);
    const total = data.standings?.find((s) => s.type === "TOTAL");
    if (!total) throw new Error("classement TOTAL absent de la réponse");
    const rows = total.table.map((r) => ({
      position: r.position,
      teamId: r.team.id,
      playedGames: r.playedGames,
      won: r.won,
      draw: r.draw,
      lost: r.lost,
      points: r.points,
      goalsFor: r.goalsFor,
      goalsAgainst: r.goalsAgainst,
      goalDifference: r.goalDifference,
    }));
    await db
      .prepare("UPDATE competitions SET standings_json = ?, standings_updated_at = ? WHERE code = ? AND season = ?")
      .bind(JSON.stringify(rows), new Date().toISOString(), code, season)
      .run();
    return `${rows.length} lignes`;
  });
}
