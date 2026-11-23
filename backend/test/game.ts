import { env } from "cloudflare:test";
import { api, loginAs, nowPlus } from "./helpers";

export const send = (method: string, path: string, body: unknown, token?: string) =>
  api(path, { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }, token);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const json = async (r: Response): Promise<any> => r.json();

export async function resetDb() {
  for (const t of [
    "sync_log", "session_excluded_matches", "x2_uses", "match_points", "predictions", "matches", "session_members", "sessions", "competitions",
    "push_deliveries", "push_subscriptions", "favorite_teams", "reset_requests", "auth_tokens", "teams", "users",
  ]) {
    await env.DB.prepare(`DELETE FROM ${t}`).run();
  }
}

export async function createSession(admin: string, start = 1, end = 10, name = "Les potes"): Promise<{ id: number; season: number }> {
  const r = await send("POST", "/admin/sessions", { name, competition_code: "FL1", start_matchday: start, end_matchday: end, stake: "Un resto" }, admin);
  const s = (await json(r)).session;
  return { id: s.id, season: s.season };
}

/** Ajoute un membre (inscrit depuis longtemps) et renvoie son id et son jeton. */
export async function addMember(admin: string, sessionId: number, phone: string, pseudo: string) {
  const r = await json(await send("POST", `/admin/sessions/${sessionId}/members`, { phone }, admin));
  await env.DB.prepare("UPDATE users SET pseudo = ?, must_change_password = 0 WHERE id = ?").bind(pseudo, r.userId).run();
  await env.DB.prepare("UPDATE session_members SET joined_at = ? WHERE user_id = ?").bind(nowPlus(-100000), r.userId).run();
  const token = r.password ? await loginAs(`+33${phone.slice(1)}`, r.password) : "";
  return { id: r.userId as number, token };
}

export async function pred(userId: number, matchId: number, home: number, away: number) {
  await env.DB.prepare("INSERT INTO predictions (user_id, match_id, home, away, updated_at) VALUES (?, ?, ?, ?, ?)")
    .bind(userId, matchId, home, away, nowPlus(-100000))
    .run();
}

export async function x2(sessionId: number, userId: number, matchId: number) {
  const m = await env.DB.prepare("SELECT matchday FROM matches WHERE id = ?").bind(matchId).first<{ matchday: number }>();
  await env.DB.prepare("INSERT INTO x2_uses (session_id, user_id, match_id, matchday) VALUES (?, ?, ?, ?)")
    .bind(sessionId, userId, matchId, m?.matchday)
    .run();
}

export async function setOdds(matchId: number, home: number, draw: number, away: number) {
  await env.DB.prepare("UPDATE matches SET odds_home = ?, odds_draw = ?, odds_away = ? WHERE id = ?").bind(home, draw, away, matchId).run();
}

export const score = (admin: string, matchId: number, homeScore: number, awayScore: number, status = "FINISHED") =>
  send("PATCH", `/admin/matches/${matchId}`, { homeScore, awayScore, status }, admin);

export type PointsRow = {
  session_id: number;
  user_id: number;
  match_id: number;
  matchday: number;
  outcome_ok: number;
  exact_ok: number;
  rarity: string | null;
  base_points: number;
  bonus_points: number;
  x2: number;
  total: number;
  provisional: number;
};

export async function pointsOf(matchId: number): Promise<PointsRow[]> {
  return (
    await env.DB.prepare("SELECT * FROM match_points WHERE match_id = ? ORDER BY session_id, user_id").bind(matchId).all<PointsRow>()
  ).results;
}
