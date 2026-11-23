import type { Env } from "../env";
import { activeCompetitions } from "../sync/scheduler";
import { type Fetch, pushSender } from "./webpush";

/**
 * Rappel la veille du 1er match d'une journée, à partir de 12 h (heure de Paris), aux joueurs à qui il
 * manque au moins un prono sur cette journée. Une journée commune à plusieurs sessions ne donne qu'un rappel.
 * La tâche horaire rattrape jusqu'à minuit ce qui n'a pas pu partir (limite d'envois par exécution).
 */
export const REMINDER_HOUR = 12;
/** Envois par exécution : l'offre gratuite limite à 50 sous-requêtes par exécution. */
export const MAX_PUSH_PER_RUN = 30;
const HOUR = 3600000;

const parisFmt = new Intl.DateTimeFormat("fr-FR", {
  timeZone: "Europe/Paris",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** Date (AAAA-MM-JJ), heure et « HHhMM » à Paris. */
export function paris(d: Date): { date: string; hour: number; hm: string } {
  const p = Object.fromEntries(parisFmt.formatToParts(d).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour), hm: `${p.hour}h${p.minute}` };
}

function nextDay(date: string): string {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
}

type Upcoming = { code: string; season: number; matchday: number; first: string };

/** Journées pas encore commencées (aucun match en cours ni joué) dont le 1er match est dans les 48 h. */
async function upcomingMatchdays(db: D1Database, code: string, season: number, now: Date): Promise<Upcoming[]> {
  const r = await db
    .prepare(
      `SELECT matchday, MIN(CASE WHEN status = 'SCHEDULED' THEN kickoff_utc END) AS first
         FROM matches WHERE competition_code = ? AND season = ?
        GROUP BY matchday
       HAVING SUM(status IN ('LIVE', 'FINISHED', 'SUSPENDED', 'AWARDED')) = 0 AND first > ? AND first <= ?
        ORDER BY first`,
    )
    .bind(code, season, now.toISOString(), new Date(now.getTime() + 48 * HOUR).toISOString())
    .all<{ matchday: number; first: string }>();
  return r.results.map((x) => ({ code, season, matchday: x.matchday, first: x.first }));
}

/**
 * Joueurs à qui il manque des pronos sur une journée : membres actifs d'une session non clôturée qui la
 * couvre, comptés sur les matchs encore pronostiquables (programmés, pas commencés).
 * Paramètres : ?1 compétition, ?2 saison, ?3 journée, ?4 maintenant (ISO).
 */
const MISSING_SQL = `
  SELECT u.user_id, COUNT(m.id) - COUNT(p.match_id) AS missing
    FROM (SELECT DISTINCT sm.user_id FROM session_members sm
            JOIN sessions s ON s.id = sm.session_id
            JOIN users us ON us.id = sm.user_id AND us.active = 1
           WHERE s.closed_at IS NULL AND sm.left_at IS NULL AND s.competition_code = ?1 AND s.season = ?2
             AND ?3 BETWEEN s.start_matchday AND s.end_matchday) u
    JOIN matches m ON m.competition_code = ?1 AND m.season = ?2 AND m.matchday = ?3
                  AND m.status = 'SCHEDULED' AND m.kickoff_utc > ?4
    LEFT JOIN predictions p ON p.user_id = u.user_id AND p.match_id = m.id
   GROUP BY u.user_id
  HAVING missing > 0`;

export function reminderKey(u: { code: string; season: number; matchday: number }): string {
  return `${u.code}:${u.season}:${u.matchday}`;
}

export type ReminderRun = { sent: number; gone: number; failed: number };

export async function runReminders(env: Env, now: Date, f?: Fetch): Promise<ReminderRun> {
  const out: ReminderRun = { sent: 0, gone: 0, failed: 0 };
  if (!env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY) return out;
  const p = paris(now);
  if (p.hour < REMINDER_HOUR) return out;
  const tomorrow = nextDay(p.date);
  const db = env.DB;
  const send = pushSender(
    { publicKey: env.VAPID_PUBLIC_KEY, privateKey: env.VAPID_PRIVATE_KEY, subject: `${env.ALLOWED_ORIGIN}/betfriends/` },
    now,
    f,
  );
  let budget = MAX_PUSH_PER_RUN;
  const seen = new Set<string>();
  for (const c of await activeCompetitions(db)) {
    if (seen.has(`${c.code}:${c.season}`)) continue;
    seen.add(`${c.code}:${c.season}`);
    for (const md of await upcomingMatchdays(db, c.code, c.season, now)) {
      if (paris(new Date(md.first)).date !== tomorrow) continue;
      const key = reminderKey(md);
      const subs = await db
        .prepare(
          `WITH missing AS (${MISSING_SQL})
           SELECT ps.id, ps.endpoint FROM push_subscriptions ps JOIN missing ON missing.user_id = ps.user_id
            WHERE NOT EXISTS (SELECT 1 FROM push_deliveries d WHERE d.reminder_key = ?5 AND d.subscription_id = ps.id)
            ORDER BY ps.id LIMIT ?6`,
        )
        .bind(md.code, md.season, md.matchday, now.toISOString(), key, budget)
        .all<{ id: number; endpoint: string }>();
      if (subs.results.length === 0) continue;
      const results = await Promise.all(subs.results.map(async (s) => ({ s, status: await send(s.endpoint) })));
      const sentAt = now.toISOString();
      const stmts: D1PreparedStatement[] = [];
      for (const { s, status } of results) {
        stmts.push(
          db
            .prepare("INSERT OR IGNORE INTO push_deliveries (reminder_key, subscription_id, sent_at, status) VALUES (?, ?, ?, ?)")
            .bind(key, s.id, sentAt, status),
        );
        if (status === 404 || status === 410) {
          // abonnement expiré ou révoqué par le téléphone
          stmts.push(db.prepare("DELETE FROM push_subscriptions WHERE id = ?").bind(s.id));
          out.gone++;
        } else if (status !== null && status >= 200 && status < 300) out.sent++;
        else out.failed++;
      }
      await db.batch(stmts);
      budget -= subs.results.length;
      if (budget <= 0) return out;
    }
  }
  return out;
}

export type PushMessage = { title: string; body: string; path: string; tag: string };

/**
 * Texte du rappel pour l'appareil qui le demande (identifié par son endpoint, secret) : la prochaine
 * journée (dans les 48 h) où il manque des pronos à son propriétaire. null si l'endpoint est inconnu.
 */
export async function messageFor(db: D1Database, endpoint: string, now: Date): Promise<PushMessage | null> {
  const sub = await db
    .prepare("SELECT user_id FROM push_subscriptions WHERE endpoint = ?")
    .bind(endpoint)
    .first<{ user_id: number }>();
  if (!sub) return null;
  const comps = await db
    .prepare(
      `SELECT DISTINCT s.competition_code AS code, s.season FROM session_members sm JOIN sessions s ON s.id = sm.session_id
        WHERE sm.user_id = ? AND sm.left_at IS NULL AND s.closed_at IS NULL ORDER BY s.competition_code, s.season`,
    )
    .bind(sub.user_id)
    .all<{ code: string; season: number }>();
  const candidates: (Upcoming & { missing: number })[] = [];
  for (const c of comps.results) {
    for (const md of await upcomingMatchdays(db, c.code, c.season, now)) {
      const r = await db
        .prepare(`WITH missing AS (${MISSING_SQL}) SELECT missing FROM missing WHERE user_id = ?5`)
        .bind(md.code, md.season, md.matchday, now.toISOString(), sub.user_id)
        .first<{ missing: number }>();
      if (r && r.missing > 0) candidates.push({ ...md, missing: r.missing });
    }
  }
  candidates.sort((a, b) => a.first.localeCompare(b.first));
  const md = candidates[0];
  if (!md) return { title: "BetFriends", body: "Tes pronos sont à jour 👍", path: "#/pronos", tag: "bf-reminder" };
  const k = paris(new Date(md.first));
  const today = paris(now).date;
  const day = k.date === today ? "aujourd'hui" : k.date === nextDay(today) ? "demain" : `le ${k.date.slice(8)}/${k.date.slice(5, 7)}`;
  const n = md.missing;
  return {
    title: "BetFriends",
    body: `La journée ${md.matchday} commence ${day} à ${k.hm} : il te manque ${n} prono${n > 1 ? "s" : ""}.`,
    path: `#/pronos?matchday=${md.matchday}`,
    tag: reminderKey(md),
  };
}
