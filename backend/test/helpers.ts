import { env, SELF } from "cloudflare:test";

export function api(path: string, init: RequestInit = {}, token?: string): Promise<Response> {
  const headers = new Headers(init.headers);
  if (token) headers.set("Authorization", `Bearer ${token}`);
  if (init.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  return SELF.fetch("https://api.test" + path, { ...init, headers });
}

export async function loginAs(phone: string, password: string): Promise<string> {
  const res = await api("/auth/login", { method: "POST", body: JSON.stringify({ phone, password }) });
  if (res.status !== 200) throw new Error(`login failed: ${res.status}`);
  return ((await res.json()) as { token: string }).token;
}

export async function createAdmin(): Promise<string> {
  const res = await api("/admin/bootstrap", {
    method: "POST",
    body: JSON.stringify({ phone: "+33600000001", password: "adminpass" }),
    headers: { "X-Bootstrap-Secret": "boot" },
  });
  if (res.status !== 201 && res.status !== 409) throw new Error(`bootstrap failed: ${res.status}`);
  return loginAs("+33600000001", "adminpass");
}

export function nowPlus(minutes: number): string {
  return new Date(Date.now() + minutes * 60000).toISOString();
}

let matchCounter = 1000;

export async function seedMatch(m: {
  competition: string;
  season: number;
  matchday: number;
  kickoffUtc: string;
  home: number;
  away: number;
  status?: string;
}): Promise<number> {
  const id = ++matchCounter;
  await env.DB.prepare("INSERT OR IGNORE INTO competitions (code, season, name) VALUES (?, ?, ?)")
    .bind(m.competition, m.season, m.competition)
    .run();
  await env.DB.prepare("INSERT OR IGNORE INTO teams (id, name, short_name) VALUES (?, ?, ?), (?, ?, ?)")
    .bind(m.home, `Equipe ${m.home}`, `E${m.home}`, m.away, `Equipe ${m.away}`, `E${m.away}`)
    .run();
  await env.DB.prepare(
    `INSERT INTO matches (id, competition_code, season, matchday, kickoff_utc, home_team_id, away_team_id, status, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(id, m.competition, m.season, m.matchday, m.kickoffUtc, m.home, m.away, m.status ?? "SCHEDULED", m.kickoffUtc)
    .run();
  return id;
}
