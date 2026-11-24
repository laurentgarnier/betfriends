import { Hono } from "hono";
import type { AuthUser, Env } from "../env";
import { isLeague } from "../domain/competitions";
import { hashPassword, newToken, tempPassword } from "../lib/crypto";
import { ApiError } from "../lib/http";
import { open as openSecret, seal } from "../lib/secretBox";
import { normalizePhone } from "../lib/phone";
import { requireAdmin } from "../middleware/auth";
import { closeSession, recomputeMatch } from "../services/points";
import { ensureCompetition, syncMatches, syncStandings } from "../sync/footballData";
import { syncOdds } from "../sync/odds";
import { activeCompetitions } from "../sync/scheduler";
import { syncLive } from "../sync/sportApi";
import { readJson } from "./me";
import { sessionStatus, type SessionRow } from "./sessions";

type AppEnv = { Bindings: Env; Variables: { user: AuthUser } };
export const adminRoutes = new Hono<AppEnv>();
adminRoutes.use("*", requireAdmin);

const bad = (code: string, msg: string) => new ApiError(400, code, msg);
const now = () => new Date().toISOString();

function parsePhone(v: unknown): string {
  const p = typeof v === "string" ? normalizePhone(v) : null;
  if (!p) throw bad("invalid_phone", "Numéro de téléphone invalide");
  return p;
}
function parseText(v: unknown, field: string, max: number): string {
  if (typeof v !== "string" || v.trim() === "" || v.trim().length > max) {
    throw bad("invalid_" + field, `Champ ${field} invalide`);
  }
  return v.trim();
}
function parseInteger(v: unknown, field: string, min: number, max: number): number {
  if (typeof v !== "number" || !Number.isInteger(v) || v < min || v > max) {
    throw bad("invalid_" + field, `Champ ${field} invalide`);
  }
  return v;
}
function parsePassword(v: unknown): string | undefined {
  if (v === undefined) return undefined;
  if (typeof v !== "string" || v.length < 8) throw bad("weak_password", "Le mot de passe doit faire au moins 8 caractères");
  return v;
}
function paramId(v: string): number {
  const n = Number(v);
  if (!Number.isInteger(n)) throw new ApiError(404, "not_found", "Introuvable");
  return n;
}

async function insertUser(db: D1Database, phone: string, password: string, secret: string | undefined): Promise<number> {
  const h = await hashPassword(password);
  try {
    const r = await db
      .prepare(
        `INSERT INTO users (phone, password_hash, password_salt, must_change_password, role, created_at, temp_password_enc)
         VALUES (?, ?, ?, 1, 'player', ?, ?)`,
      )
      .bind(phone, h, h.split("$")[2], now(), await seal(secret, password))
      .run();
    return r.meta.last_row_id as number;
  } catch (e) {
    if (String(e).includes("UNIQUE")) throw new ApiError(409, "phone_taken", "Ce numéro existe déjà");
    throw e;
  }
}

/** Nom provisoire (admin seulement) : 30 caractères au plus ; vide ou null = aucun. */
function parseLabel(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  if (typeof v !== "string" || v.trim().length > 30) throw bad("invalid_label", "Nom provisoire invalide (30 caractères au plus)");
  return v.trim() === "" ? null : v.trim();
}

adminRoutes.post("/users", async (c) => {
  const body = await readJson(c.req.raw);
  const phone = parsePhone(body.phone);
  const label = parseLabel(body.label);
  const password = parsePassword(body.password) ?? tempPassword();
  const id = await insertUser(c.env.DB, phone, password, c.env.BOOTSTRAP_SECRET);
  if (label) await c.env.DB.prepare("UPDATE users SET label = ? WHERE id = ?").bind(label, id).run();
  return c.json({ user: { id, phone, label }, password }, 201);
});

/** L'admin a copié ou partagé le message d'invitation du mot de passe provisoire en cours. */
adminRoutes.post("/users/:id/invite-sent", async (c) => {
  const id = paramId(c.req.param("id"));
  const r = await c.env.DB.prepare("UPDATE users SET invite_sent_at = ? WHERE id = ?").bind(now(), id).run();
  if (r.meta.changes === 0) throw new ApiError(404, "not_found", "Utilisateur inconnu");
  return c.body(null, 204);
});

adminRoutes.post("/users/:id/reset-password", async (c) => {
  const id = paramId(c.req.param("id"));
  const db = c.env.DB;
  const u = await db.prepare("SELECT id FROM users WHERE id = ?").bind(id).first();
  if (!u) throw new ApiError(404, "not_found", "Utilisateur inconnu");
  const password = tempPassword();
  const h = await hashPassword(password);
  await db.batch([
    db
      .prepare(
        `UPDATE users SET password_hash = ?, password_salt = ?, must_change_password = 1, failed_logins = 0, locked_until = NULL,
                temp_password_enc = ?, invite_sent_at = NULL WHERE id = ?`,
      )
      .bind(h, h.split("$")[2], await seal(c.env.BOOTSTRAP_SECRET, password), id),
    db.prepare("DELETE FROM auth_tokens WHERE user_id = ?").bind(id),
    db.prepare("UPDATE reset_requests SET handled_at = ? WHERE user_id = ? AND handled_at IS NULL").bind(now(), id),
  ]);
  return c.json({ password });
});

adminRoutes.patch("/users/:id", async (c) => {
  const id = paramId(c.req.param("id"));
  const body = await readJson(c.req.raw);
  if (body.label !== undefined) {
    const label = parseLabel(body.label);
    const r = await c.env.DB.prepare("UPDATE users SET label = ? WHERE id = ?").bind(label, id).run();
    if (r.meta.changes === 0) throw new ApiError(404, "not_found", "Utilisateur inconnu");
    if (body.active === undefined) return c.json({ id, label });
  }
  if (typeof body.active !== "boolean") throw bad("bad_request", "active (booléen) requis");
  if (!body.active && id === c.var.user.id) {
    throw new ApiError(409, "self_deactivation", "Vous ne pouvez pas désactiver votre propre compte");
  }
  const db = c.env.DB;
  const u = await db.prepare("SELECT id FROM users WHERE id = ?").bind(id).first();
  if (!u) throw new ApiError(404, "not_found", "Utilisateur inconnu");
  if (body.active) {
    await db.prepare("UPDATE users SET active = 1 WHERE id = ?").bind(id).run();
  } else {
    await db.batch([
      db.prepare("UPDATE users SET active = 0 WHERE id = ?").bind(id),
      db.prepare("UPDATE session_members SET left_at = ? WHERE user_id = ? AND left_at IS NULL").bind(now(), id),
      db.prepare("DELETE FROM auth_tokens WHERE user_id = ?").bind(id),
    ]);
  }
  return c.json({ id, active: body.active });
});

adminRoutes.get("/users", async (c) => {
  const db = c.env.DB;
  const rows = await db
    .prepare(
      `SELECT u.id, u.phone, u.pseudo, u.label, u.invite_sent_at, u.role, u.active, u.must_change_password,
              u.temp_password_enc IS NOT NULL AS has_temp,
              (SELECT COUNT(*) FROM session_members sm WHERE sm.user_id = u.id AND sm.left_at IS NULL) AS session_count
         FROM users u ORDER BY u.id`,
    )
    .all<{
      id: number;
      phone: string;
      pseudo: string | null;
      label: string | null;
      invite_sent_at: string | null;
      role: string;
      active: number;
      must_change_password: number;
      has_temp: number;
      session_count: number;
    }>();
  // sessions en cours de chaque parieur (membre actif d'une session non clôturée)
  const links = await db
    .prepare(
      `SELECT sm.user_id, s.id, s.name FROM session_members sm JOIN sessions s ON s.id = sm.session_id
        WHERE sm.left_at IS NULL AND s.closed_at IS NULL ORDER BY s.id`,
    )
    .all<{ user_id: number; id: number; name: string }>();
  const byUser = new Map<number, { id: number; name: string }[]>();
  for (const l of links.results) {
    const list = byUser.get(l.user_id) ?? [];
    list.push({ id: l.id, name: l.name });
    byUser.set(l.user_id, list);
  }
  return c.json(
    rows.results.map((u) => ({
      id: u.id,
      phone: u.phone,
      pseudo: u.pseudo,
      label: u.label,
      // invitation envoyée pour le mot de passe provisoire en cours (sans objet une fois le mot de passe choisi)
      inviteSentAt: u.must_change_password === 1 ? u.invite_sent_at : null,
      role: u.role,
      active: u.active === 1,
      mustChangePassword: u.must_change_password === 1,
      sessionCount: u.session_count,
      sessions: byUser.get(u.id) ?? [],
      // invitation (avec le même mot de passe provisoire) possible tant que le joueur ne l'a pas changé
      canInvite: u.must_change_password === 1 && u.has_temp === 1,
    })),
  );
});

/**
 * Invitation d'un parieur : son numéro, son mot de passe provisoire (le même qu'à la création ou à la dernière
 * réinitialisation) et ses sessions en cours. 409 s'il a déjà choisi son mot de passe : réinitialiser d'abord.
 */
adminRoutes.get("/users/:id/invite", async (c) => {
  const id = paramId(c.req.param("id"));
  const db = c.env.DB;
  const u = await db
    .prepare("SELECT phone, must_change_password, temp_password_enc FROM users WHERE id = ?")
    .bind(id)
    .first<{ phone: string; must_change_password: number; temp_password_enc: string | null }>();
  if (!u) throw new ApiError(404, "not_found", "Utilisateur inconnu");
  if (u.must_change_password !== 1) {
    throw new ApiError(409, "password_changed", "Mot de passe déjà personnalisé : réinitialise-le pour renvoyer une invitation");
  }
  const password = await openSecret(c.env.BOOTSTRAP_SECRET, u.temp_password_enc);
  if (!password) {
    throw new ApiError(409, "no_temp_password", "Mot de passe provisoire non conservé : réinitialise-le pour renvoyer une invitation");
  }
  const sessions = await db
    .prepare(
      `SELECT s.name, s.competition_code FROM session_members sm JOIN sessions s ON s.id = sm.session_id
        WHERE sm.user_id = ? AND sm.left_at IS NULL AND s.closed_at IS NULL ORDER BY s.id`,
    )
    .bind(id)
    .all<{ name: string; competition_code: string }>();
  return c.json({
    phone: u.phone,
    password,
    sessions: sessions.results.map((r) => ({ name: r.name, competitionCode: r.competition_code })),
  });
});

adminRoutes.get("/reset-requests", async (c) => {
  const rows = await c.env.DB.prepare(
    `SELECT r.id, r.user_id, u.phone, u.pseudo, r.requested_at FROM reset_requests r
       JOIN users u ON u.id = r.user_id WHERE r.handled_at IS NULL ORDER BY r.id`,
  ).all<{ id: number; user_id: number; phone: string; pseudo: string | null; requested_at: string }>();
  return c.json({
    requests: rows.results.map((r) => ({
      id: r.id,
      userId: r.user_id,
      phone: r.phone,
      pseudo: r.pseudo,
      requestedAt: r.requested_at,
    })),
  });
});

function sessionJson(s: SessionRow, status: string) {
  return {
    id: s.id,
    name: s.name,
    competitionCode: s.competition_code,
    season: s.season,
    startMatchday: s.start_matchday,
    endMatchday: s.end_matchday,
    stake: s.stake,
    x2PerPlayer: s.x2_per_player,
    inviteCode: s.invite_code,
    status,
  };
}

async function loadSession(db: D1Database, id: number): Promise<SessionRow> {
  const s = await db.prepare("SELECT * FROM sessions WHERE id = ?").bind(id).first<SessionRow>();
  if (!s) throw new ApiError(404, "not_found", "Session inconnue");
  return s;
}

adminRoutes.get("/sessions", async (c) => {
  // état calculé en SQL (même règle que sessionStatus) : clôturée, commencée (un coup d'envoi passé), ou à venir
  const rows = await c.env.DB.prepare(
    `SELECT s.*,
            (SELECT COUNT(*) FROM session_members sm WHERE sm.session_id = s.id AND sm.left_at IS NULL) AS member_count,
            CASE WHEN s.closed_at IS NOT NULL THEN 'closed'
                 WHEN EXISTS (SELECT 1 FROM matches m WHERE m.competition_code = s.competition_code AND m.season = s.season
                                 AND m.matchday BETWEEN s.start_matchday AND s.end_matchday AND m.kickoff_utc <= ?)
                 THEN 'running' ELSE 'upcoming' END AS status
       FROM sessions s ORDER BY s.id`,
  )
    .bind(now())
    .all<SessionRow & { member_count: number; status: string }>();
  return c.json(rows.results.map((s) => ({ ...sessionJson(s, s.status), memberCount: s.member_count })));
});

adminRoutes.get("/sessions/:id/members", async (c) => {
  const id = paramId(c.req.param("id"));
  const db = c.env.DB;
  await loadSession(db, id);
  const rows = await db
    .prepare(
      `SELECT sm.user_id, u.phone, u.pseudo, u.label, sm.joined_at, sm.left_at, u.must_change_password, sm.initial_points
         FROM session_members sm JOIN users u ON u.id = sm.user_id
        WHERE sm.session_id = ? ORDER BY sm.joined_at, sm.user_id`,
    )
    .bind(id)
    .all<{ user_id: number; phone: string; pseudo: string | null; joined_at: string; left_at: string | null; must_change_password: number; initial_points: number; label: string | null }>();
  return c.json(
    rows.results.map((m) => ({
      userId: m.user_id,
      phone: m.phone,
      pseudo: m.pseudo,
      label: m.label,
      joinedAt: m.joined_at,
      leftAt: m.left_at,
      neverLoggedIn: m.must_change_password === 1,
      initialPoints: m.initial_points,
    })),
  );
});

adminRoutes.post("/sessions", async (c) => {
  const body = await readJson(c.req.raw);
  const name = parseText(body.name, "name", 60);
  if (typeof body.competition_code !== "string" || !isLeague(body.competition_code)) {
    throw bad("invalid_competition", "Championnat invalide");
  }
  const start = parseInteger(body.start_matchday, "start_matchday", 1, 60);
  const end = parseInteger(body.end_matchday, "end_matchday", 1, 60);
  if (start > end) throw bad("invalid_matchdays", "Journées incohérentes");
  const stake = parseText(body.stake, "stake", 200);
  const x2 = body.x2_per_player === undefined ? 3 : parseInteger(body.x2_per_player, "x2_per_player", 0, 10);
  const season = await ensureCompetition(c.env, body.competition_code);
  const invite = newToken().slice(0, 10);
  const db = c.env.DB;
  const r = await db
    .prepare(
      `INSERT INTO sessions (name, competition_code, season, start_matchday, end_matchday, stake, x2_per_player, invite_code, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(name, body.competition_code, season, start, end, stake, x2, invite, now())
    .run();
  const s = await loadSession(db, r.meta.last_row_id as number);
  return c.json({ session: sessionJson(s, await sessionStatus(db, s)) }, 201);
});

adminRoutes.patch("/sessions/:id", async (c) => {
  const id = paramId(c.req.param("id"));
  const body = await readJson(c.req.raw);
  const db = c.env.DB;
  const s = await loadSession(db, id);
  const name = body.name !== undefined ? parseText(body.name, "name", 60) : undefined;
  const stake = body.stake !== undefined ? parseText(body.stake, "stake", 200) : undefined;
  const x2 = body.x2_per_player !== undefined ? parseInteger(body.x2_per_player, "x2_per_player", 0, 10) : undefined;
  if ((stake !== undefined || x2 !== undefined) && (await sessionStatus(db, s)) !== "upcoming") {
    throw new ApiError(409, "session_started", "La session a déjà commencé");
  }
  await db
    .prepare("UPDATE sessions SET name = ?, stake = ?, x2_per_player = ? WHERE id = ?")
    .bind(name ?? s.name, stake ?? s.stake, x2 ?? s.x2_per_player, id)
    .run();
  const u = await loadSession(db, id);
  return c.json({ session: sessionJson(u, await sessionStatus(db, u)) });
});

/**
 * Ajoute un parieur à la session : par son compte (user_id, cas normal) ou par numéro (crée le compte au
 * besoin). initial_points (facultatif) : score de départ, pour une reprise d'un autre site.
 */
adminRoutes.post("/sessions/:id/members", async (c) => {
  const id = paramId(c.req.param("id"));
  const body = await readJson(c.req.raw);
  const db = c.env.DB;
  await loadSession(db, id);
  const initialPoints = body.initial_points === undefined ? undefined : parseInitialPoints(body.initial_points);
  let user: { id: number } | null;
  let phone: string;
  let password: string | undefined;
  if (body.user_id !== undefined) {
    if (typeof body.user_id !== "number" || !Number.isInteger(body.user_id)) throw bad("invalid_user", "Parieur invalide");
    const u = await db
      .prepare("SELECT id, phone, active FROM users WHERE id = ?")
      .bind(body.user_id)
      .first<{ id: number; phone: string; active: number }>();
    if (!u) throw new ApiError(404, "not_found", "Utilisateur inconnu");
    if (u.active !== 1) throw new ApiError(409, "user_inactive", "Compte désactivé : réactive-le d'abord");
    user = { id: u.id };
    phone = u.phone;
  } else {
    phone = parsePhone(body.phone);
    user = await db.prepare("SELECT id FROM users WHERE phone = ?").bind(phone).first<{ id: number }>();
    if (!user) {
      password = tempPassword();
      user = { id: await insertUser(db, phone, password, c.env.BOOTSTRAP_SECRET) };
    }
  }
  const m = await db
    .prepare("SELECT left_at FROM session_members WHERE session_id = ? AND user_id = ?")
    .bind(id, user.id)
    .first<{ left_at: string | null }>();
  const status: 200 | 201 = password !== undefined ? 201 : 200;
  if (!m) {
    await db
      .prepare("INSERT INTO session_members (session_id, user_id, joined_at) VALUES (?, ?, ?)")
      .bind(id, user.id, now())
      .run();
  } else if (m.left_at !== null) {
    // réintégration : nouvelle période d'appartenance à partir de maintenant (les matchs joués pendant
    // l'absence, ou avant la première période, ne comptent pas pour lui)
    await db
      .prepare("UPDATE session_members SET joined_at = ?, left_at = NULL WHERE session_id = ? AND user_id = ?")
      .bind(now(), id, user.id)
      .run();
  }
  if (initialPoints !== undefined) {
    await db
      .prepare("UPDATE session_members SET initial_points = ? WHERE session_id = ? AND user_id = ?")
      .bind(initialPoints, id, user.id)
      .run();
  }
  return c.json({ userId: user.id, phone, created: password !== undefined, ...(password ? { password } : {}) }, status);
});

/**
 * Efface définitivement une session : membres, points, X2, matchs exclus. Les comptes et les pronos restent
 * (un prono vaut pour toutes les sessions qui partagent le match).
 */
adminRoutes.delete("/sessions/:id", async (c) => {
  const id = paramId(c.req.param("id"));
  const db = c.env.DB;
  await loadSession(db, id);
  await db.batch([
    db.prepare("DELETE FROM match_points WHERE session_id = ?").bind(id),
    db.prepare("DELETE FROM x2_uses WHERE session_id = ?").bind(id),
    db.prepare("DELETE FROM session_excluded_matches WHERE session_id = ?").bind(id),
    db.prepare("DELETE FROM session_members WHERE session_id = ?").bind(id),
    db.prepare("DELETE FROM sessions WHERE id = ?").bind(id),
  ]);
  return c.body(null, 204);
});

adminRoutes.post("/sessions/:id/close", async (c) => {
  const id = paramId(c.req.param("id"));
  const db = c.env.DB;
  const s = await loadSession(db, id);
  if (s.closed_at !== null) throw new ApiError(409, "session_closed", "La session est déjà clôturée");
  const live = await db
    .prepare(
      `SELECT 1 AS x FROM matches WHERE competition_code = ? AND season = ? AND matchday BETWEEN ? AND ? AND status = 'LIVE' LIMIT 1`,
    )
    .bind(s.competition_code, s.season, s.start_matchday, s.end_matchday)
    .first();
  if (live) throw new ApiError(409, "matches_live", "Un match de la session est en cours");
  await closeSession(db, id);
  const u = await loadSession(db, id);
  return c.json({ session: sessionJson(u, await sessionStatus(db, u)) });
});

const MATCH_STATUSES = new Set(["SCHEDULED", "LIVE", "FINISHED", "POSTPONED", "SUSPENDED", "CANCELLED", "AWARDED"]);
const camel = (k: string) => k.replace(/_([a-z])/g, (_, ch: string) => ch.toUpperCase());

function parseOdd(v: unknown): number {
  if (typeof v !== "number" || !Number.isFinite(v) || v < 1.01) throw bad("invalid_odds", "Cotes invalides (≥ 1,01)");
  return v;
}

adminRoutes.patch("/matches/:id", async (c) => {
  const id = paramId(c.req.param("id"));
  const body = await readJson(c.req.raw);
  if (!["homeScore", "awayScore", "status", "odds"].some((k) => body[k] !== undefined)) {
    throw bad("empty_patch", "Aucun champ à corriger (homeScore, awayScore, status, odds)");
  }
  const homeScore = body.homeScore !== undefined ? parseInteger(body.homeScore, "score", 0, 20) : undefined;
  const awayScore = body.awayScore !== undefined ? parseInteger(body.awayScore, "score", 0, 20) : undefined;
  if (body.status !== undefined && (typeof body.status !== "string" || !MATCH_STATUSES.has(body.status))) {
    throw bad("invalid_status", "Statut invalide");
  }
  const status = body.status as string | undefined;
  let odds: { home: number; draw: number; away: number } | undefined;
  if (body.odds !== undefined) {
    const o = body.odds as Record<string, unknown> | null;
    if (typeof o !== "object" || o === null) throw bad("invalid_odds", "Cotes invalides (≥ 1,01)");
    odds = { home: parseOdd(o.home), draw: parseOdd(o.draw), away: parseOdd(o.away) };
  }
  const db = c.env.DB;
  const exists = await db.prepare("SELECT id FROM matches WHERE id = ?").bind(id).first();
  if (!exists) throw new ApiError(404, "not_found", "Match inconnu");
  const t = now();
  // score ou statut corrigé : score_source = 'admin' (les synchros n'y touchent plus) ; cotes : odds_source = 'admin'
  const scoresGiven = homeScore !== undefined || awayScore !== undefined || status !== undefined;
  await db
    .prepare(
      `UPDATE matches SET updated_at = ?1,
              home_score = COALESCE(?2, home_score), away_score = COALESCE(?3, away_score),
              score_source = CASE WHEN ?4 THEN 'admin' ELSE score_source END,
              status = COALESCE(?5, status),
              odds_home = COALESCE(?6, odds_home), odds_draw = COALESCE(?7, odds_draw), odds_away = COALESCE(?8, odds_away),
              odds_source = CASE WHEN ?9 THEN 'admin' ELSE odds_source END,
              odds_updated_at = CASE WHEN ?9 THEN ?1 ELSE odds_updated_at END
        WHERE id = ?10`,
    )
    .bind(t, homeScore ?? null, awayScore ?? null, scoresGiven ? 1 : 0, status ?? null,
      odds?.home ?? null, odds?.draw ?? null, odds?.away ?? null, odds ? 1 : 0, id)
    .run();
  await recomputeMatch(db, id);
  const row = await db.prepare("SELECT * FROM matches WHERE id = ?").bind(id).first<Record<string, unknown>>();
  return c.json(Object.fromEntries(Object.entries(row ?? {}).map(([k, v]) => [camel(k), v])));
});

/** Score de départ d'un membre (reprise d'un autre site) : nombre fini, ±100 000, arrondi au centième. */
function parseInitialPoints(v: unknown): number {
  if (typeof v !== "number" || !Number.isFinite(v) || Math.abs(v) > 100_000) {
    throw bad("invalid_initial_points", "Score de départ invalide");
  }
  return Math.round(v * 100) / 100;
}

adminRoutes.patch("/sessions/:id/members/:userId", async (c) => {
  const id = paramId(c.req.param("id"));
  const userId = paramId(c.req.param("userId"));
  const body = await readJson(c.req.raw);
  const points = parseInitialPoints(body.initial_points);
  const r = await c.env.DB.prepare("UPDATE session_members SET initial_points = ? WHERE session_id = ? AND user_id = ?")
    .bind(points, id, userId)
    .run();
  if (r.meta.changes === 0) throw new ApiError(404, "not_found", "Membre inconnu");
  return c.json({ userId, initialPoints: points });
});

adminRoutes.delete("/sessions/:id/members/:userId", async (c) => {
  const id = paramId(c.req.param("id"));
  const userId = paramId(c.req.param("userId"));
  const r = await c.env.DB.prepare(
    "UPDATE session_members SET left_at = ? WHERE session_id = ? AND user_id = ? AND left_at IS NULL",
  )
    .bind(now(), id, userId)
    .run();
  if (r.meta.changes === 0) throw new ApiError(404, "not_found", "Membre inconnu");
  return c.body(null, 204);
});

const SYNC_JOBS = new Set(["live", "referentiel", "odds", "standings"]);

adminRoutes.post("/sync/:job", async (c) => {
  const job = c.req.param("job");
  if (!SYNC_JOBS.has(job)) throw bad("invalid_job", "Tâche inconnue (live, referentiel, odds, standings)");
  const env = c.env;
  const at = new Date();
  if (job === "live") return c.json({ job, results: await syncLive(env, at) });
  const results: Record<string, unknown>[] = [];
  for (const { code, season } of await activeCompetitions(env.DB)) {
    if (job === "referentiel") {
      // Lancée à la main : saison entière, pour rattraper un import initial incomplet.
      await syncMatches(env, code, season);
      await syncStandings(env, code, season);
      results.push({ code, season });
    } else if (job === "odds") {
      results.push({ code, season, ...(await syncOdds(env, code, at)) });
    } else {
      await syncStandings(env, code, season);
      results.push({ code, season });
    }
  }
  return c.json({ job, results });
});

adminRoutes.get("/sync-log", async (c) => {
  const raw = c.req.query("limit");
  let limit = 50;
  if (raw !== undefined) {
    limit = Number(raw);
    if (!/^\d+$/.test(raw) || limit < 1) throw bad("invalid_limit", "limit invalide (entier ≥ 1)");
  }
  limit = Math.min(limit, 200);
  const rows = await c.env.DB.prepare("SELECT id, job, started_at, ok, detail FROM sync_log ORDER BY id DESC LIMIT ?")
    .bind(limit)
    .all<{ id: number; job: string; started_at: string; ok: number; detail: string | null }>();
  return c.json({
    entries: rows.results.map((r) => ({ id: r.id, job: r.job, startedAt: r.started_at, ok: r.ok === 1, detail: r.detail })),
  });
});

/** Vide le journal des synchronisations (et donc la pastille « clubs », qui en dérive). */
adminRoutes.delete("/sync-log", async (c) => {
  const r = await c.env.DB.prepare("DELETE FROM sync_log").run();
  return c.json({ deleted: r.meta.changes ?? 0 });
});

const EXPORTS: Record<string, string> = {
  users: "SELECT id, phone, pseudo, must_change_password, role, failed_logins, locked_until, active, created_at FROM users",
  sessions: "SELECT * FROM sessions",
  session_members: "SELECT * FROM session_members",
  predictions: "SELECT * FROM predictions",
  match_points: "SELECT * FROM match_points",
  matches: "SELECT * FROM matches",
};

/** RFC 4180 : champ entre guillemets s'il contient virgule, guillemet, CR ou LF ; guillemets doublés ; null → vide. */
function csvField(v: unknown): string {
  if (v === null || v === undefined) return "";
  let s = String(v);
  // anti-injection de formule tableur : les chaînes (pas les nombres) commençant par = + - @ TAB CR sont préfixées d'une apostrophe
  if (typeof v === "string" && /^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

adminRoutes.get("/export/:file", async (c) => {
  const m = /^([a-z_]+)\.csv$/.exec(c.req.param("file"));
  const sql = m && Object.hasOwn(EXPORTS, m[1]!) ? EXPORTS[m[1]!] : undefined;
  if (!sql) throw new ApiError(404, "not_found", "Table inconnue");
  const raw = await c.env.DB.prepare(sql).raw<unknown[]>({ columnNames: true });
  const [cols, ...rows] = raw as [string[], ...unknown[][]];
  // Lignes séparées et terminées par CRLF (RFC 4180).
  const lines = [cols!.map(csvField).join(","), ...rows.map((r) => r.map(csvField).join(","))];
  return c.body(lines.join("\r\n") + "\r\n", 200, { "Content-Type": "text/csv; charset=utf-8" });
});

type TeamMappingRow = {
  id: number;
  name: string;
  short_name: string | null;
  display_name: string | null;
  sportapi_name: string | null;
  odds_name: string | null;
};
const teamMappingJson = (t: TeamMappingRow) => ({
  id: t.id,
  name: t.name,
  shortName: t.short_name,
  displayName: t.display_name,
  sportapiName: t.sportapi_name,
  oddsName: t.odds_name,
});
const TEAM_MAPPING_COLS = "id, name, short_name, display_name, sportapi_name, odds_name";
/** Échecs de correspondance des synchros (direct SportAPI, cotes) : la pastille « clubs » de l'admin. */
const UNMATCHED_WHERE = "ok = 0 AND (detail LIKE 'match non trouvé%' OR detail LIKE 'club inconnu%')";

adminRoutes.get("/teams/mapping", async (c) => {
  const db = c.env.DB;
  const teams = await db.prepare(`SELECT ${TEAM_MAPPING_COLS} FROM teams ORDER BY name`).all<TeamMappingRow>();
  const failures = await db
    .prepare(
      `SELECT detail, MAX(id) AS last FROM sync_log
        WHERE ${UNMATCHED_WHERE}
        GROUP BY detail ORDER BY last DESC LIMIT 50`,
    )
    .all<{ detail: string }>();
  return c.json({ teams: teams.results.map(teamMappingJson), unmatched: failures.results.map((r) => r.detail) });
});

function parseMappingName(v: unknown, field: string): string | null {
  if (v === null) return null;
  if (typeof v !== "string" || v.trim().length > 100) throw bad("invalid_" + field, `Champ ${field} invalide`);
  return v.trim() === "" ? null : v.trim();
}

/** Nom d'affichage : 30 caractères au plus ; vide ou null = nom court fourni par football-data. */
function parseDisplayName(v: unknown): string | null {
  if (v === null) return null;
  if (typeof v !== "string" || v.trim().length > 30) throw bad("invalid_display_name", "Nom d'affichage invalide (30 caractères au plus)");
  return v.trim() === "" ? null : v.trim();
}

/** Efface les alertes de correspondance (pastille « clubs ») une fois les noms corrigés. */
adminRoutes.delete("/teams/unmatched", async (c) => {
  const r = await c.env.DB.prepare(`DELETE FROM sync_log WHERE ${UNMATCHED_WHERE}`).run();
  return c.json({ deleted: r.meta.changes ?? 0 });
});

adminRoutes.patch("/teams/:id", async (c) => {
  const id = paramId(c.req.param("id"));
  const body = await readJson(c.req.raw);
  const sportapi = body.sportapi_name !== undefined ? parseMappingName(body.sportapi_name, "sportapi_name") : undefined;
  const odds = body.odds_name !== undefined ? parseMappingName(body.odds_name, "odds_name") : undefined;
  const display = body.display_name !== undefined ? parseDisplayName(body.display_name) : undefined;
  const db = c.env.DB;
  const t = await db.prepare(`SELECT ${TEAM_MAPPING_COLS} FROM teams WHERE id = ?`).bind(id).first<TeamMappingRow>();
  if (!t) throw new ApiError(404, "not_found", "Club inconnu");
  const updated: TeamMappingRow = {
    ...t,
    sportapi_name: sportapi !== undefined ? sportapi : t.sportapi_name,
    odds_name: odds !== undefined ? odds : t.odds_name,
    display_name: display !== undefined ? display : t.display_name,
  };
  await db
    .prepare("UPDATE teams SET sportapi_name = ?, odds_name = ?, display_name = ? WHERE id = ?")
    .bind(updated.sportapi_name, updated.odds_name, updated.display_name, id)
    .run();
  return c.json(teamMappingJson(updated));
});
