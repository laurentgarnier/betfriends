import type { Env } from "../env";
import { closeSession } from "../services/points";
import { syncMatches, syncStandings, type Fetch } from "./footballData";
import { runReminders } from "../push/reminders";
import { logSync } from "./log";
import { syncOdds } from "./odds";
import { syncLive } from "./sportApi";

export type ActiveCompetition = { code: string; season: number };

const DAY = 86400000;
const HOUR = 3600000;
const ymd = (d: Date) => d.toISOString().slice(0, 10);
const errorDetail = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Compétitions (code, saison) utilisées par au moins une session non clôturée, par ordre de code. */
export async function activeCompetitions(db: D1Database): Promise<ActiveCompetition[]> {
  const r = await db
    .prepare(
      "SELECT DISTINCT competition_code AS code, season FROM sessions WHERE closed_at IS NULL ORDER BY competition_code, season",
    )
    .all<ActiveCompetition>();
  return r.results;
}

/** Fenêtre glissante de la synchro quotidienne et de la synchro manuelle : [now − 3 j, now + 14 j]. */
export function referentielWindow(now: Date): { dateFrom: string; dateTo: string } {
  return { dateFrom: ymd(new Date(now.getTime() - 3 * DAY)), dateTo: ymd(new Date(now.getTime() + 14 * DAY)) };
}

/**
 * Clôture les sessions dont toutes les journées sont importées (au moins un match par journée de la plage)
 * et dont tous les matchs sont terminés, annulés ou attribués.
 */
export async function autoCloseSessions(db: D1Database): Promise<number[]> {
  const inRange = `m.competition_code = s.competition_code AND m.season = s.season AND m.matchday BETWEEN s.start_matchday AND s.end_matchday`;
  const r = await db
    .prepare(
      `SELECT s.id FROM sessions s
        WHERE s.closed_at IS NULL
          AND (SELECT COUNT(DISTINCT m.matchday) FROM matches m WHERE ${inRange}) = s.end_matchday - s.start_matchday + 1
          AND NOT EXISTS (SELECT 1 FROM matches m WHERE ${inRange} AND m.status NOT IN ('FINISHED', 'CANCELLED', 'AWARDED'))
        ORDER BY s.id`,
    )
    .all<{ id: number }>();
  for (const s of r.results) await closeSession(db, s.id);
  return r.results.map((s) => s.id);
}

async function referentielRotation(env: Env, now: Date, f?: Fetch): Promise<void> {
  const db = env.DB;
  let pick: ActiveCompetition | undefined;
  let oldest = Infinity;
  const seen = new Set<string>();
  for (const c of await activeCompetitions(db)) {
    if (seen.has(c.code)) continue;
    seen.add(c.code);
    const last = await db
      .prepare("SELECT MAX(id) AS id FROM sync_log WHERE job = ?")
      .bind(`referentiel:${c.code}`)
      .first<{ id: number | null }>();
    const rank = last?.id ?? 0; // 0 = jamais synchronisée
    if (rank < oldest) {
      pick = c;
      oldest = rank;
    }
  }
  try {
    if (pick) {
      let failure: string | undefined;
      try {
        const opts = now.getUTCDay() === 0 ? undefined : referentielWindow(now);
        await syncMatches(env, pick.code, pick.season, opts, f);
        await syncStandings(env, pick.code, pick.season, f);
      } catch (e) {
        failure = errorDetail(e);
      }
      // toujours journalisé (succès ou échec) pour que la rotation avance
      await logSync(db, `referentiel:${pick.code}`, failure === undefined, failure);
    }
  } finally {
    try {
      await autoCloseSessions(db);
    } catch (e) {
      console.error(e);
      await logSync(db, "auto-close", false, errorDetail(e)).catch(() => undefined);
    }
  }
}

async function hourly(env: Env, now: Date, f?: Fetch): Promise<void> {
  const db = env.DB;
  const since = new Date(now.getTime() - HOUR).toISOString();
  const nowIso = now.toISOString();
  const soon = new Date(now.getTime() + HOUR).toISOString();
  const stale = new Date(now.getTime() - 6 * HOUR).toISOString();
  for (const c of await activeCompetitions(db)) {
    const fin = await db
      .prepare(
        "SELECT 1 AS x FROM matches WHERE competition_code = ? AND season = ? AND status = 'FINISHED' AND updated_at >= ? LIMIT 1",
      )
      .bind(c.code, c.season, since)
      .first();
    if (fin) await syncStandings(env, c.code, c.season, f);
    const upcoming = await db
      .prepare(
        `SELECT 1 AS x FROM matches WHERE competition_code = ? AND season = ? AND kickoff_utc > ? AND kickoff_utc <= ?
            AND (odds_updated_at IS NULL OR odds_updated_at < ?) LIMIT 1`,
      )
      .bind(c.code, c.season, nowIso, soon, stale)
      .first();
    if (upcoming) await syncOdds(env, c.code, now, f);
  }
  // rappels de la veille (à partir de 12 h, heure de Paris) ; un échec n'empêche pas la synchro ci-dessus
  try {
    const r = await runReminders(env, now, f);
    if (r.sent + r.gone + r.failed > 0) {
      await logSync(db, "rappels", r.failed === 0, `${r.sent} envoyé(s), ${r.gone} expiré(s), ${r.failed} échec(s)`);
    }
  } catch (e) {
    await logSync(db, "rappels", false, errorDetail(e));
  }
}

/** Exécute la tâche planifiée correspondant à l'expression cron. Ne lève jamais. */
export async function runCron(cron: string, env: Env, now: Date, f?: Fetch): Promise<void> {
  try {
    switch (cron) {
      case "*/5 * * * *":
        await syncLive(env, now, f);
        break;
      case "0 4 * * *":
        await referentielRotation(env, now, f);
        break;
      case "30 4 * * *":
        for (const c of await activeCompetitions(env.DB)) await syncOdds(env, c.code, now, f);
        break;
      case "0 * * * *":
        await hourly(env, now, f);
        break;
      default:
        await logSync(env.DB, "cron", false, `cron inconnu: ${cron}`);
    }
  } catch (e) {
    console.error(e);
    try {
      await logSync(env.DB, "cron", false, `${cron} : ${errorDetail(e)}`);
    } catch {
      /* journal indisponible */
    }
  }
}
