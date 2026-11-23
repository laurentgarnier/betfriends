import { Hono } from "hono";
import type { AuthUser, Env } from "../env";
import { ApiError } from "../lib/http";
import { requireUser } from "../middleware/auth";

type AppEnv = { Bindings: Env; Variables: { user: AuthUser } };
type Team = { id: number; name: string; shortName: string | null; crest: string | null };
type Form = "V" | "N" | "D";

type MatchRow = {
  id: number;
  kickoff_utc: string;
  status: string;
  live_minute: string | null;
  matchday: number | null;
  home_score: number | null;
  away_score: number | null;
  h_id: number;
  h_name: string;
  h_short: string | null;
  h_crest: string | null;
  a_id: number;
  a_name: string;
  a_short: string | null;
  a_crest: string | null;
};

type StandingEntry = {
  position: number;
  teamId: number;
  playedGames: number;
  won: number;
  draw: number;
  lost: number;
  points: number;
  goalsFor: number;
  goalsAgainst: number;
  goalDifference: number;
};

const MATCH_SELECT = `SELECT m.id, m.kickoff_utc, m.status, m.live_minute, m.matchday, m.home_score, m.away_score,
         h.id AS h_id, h.name AS h_name, COALESCE(h.display_name, h.short_name) AS h_short, h.crest_url AS h_crest,
         a.id AS a_id, a.name AS a_name, COALESCE(a.display_name, a.short_name) AS a_short, a.crest_url AS a_crest
    FROM matches m
    JOIN teams h ON h.id = m.home_team_id
    JOIN teams a ON a.id = m.away_team_id`;

const toMatch = (r: MatchRow) => ({
  id: r.id,
  kickoffUtc: r.kickoff_utc,
  status: r.status,
  liveMinute: r.live_minute,
  matchday: r.matchday,
  home: { id: r.h_id, name: r.h_name, shortName: r.h_short, crest: r.h_crest } satisfies Team,
  away: { id: r.a_id, name: r.a_name, shortName: r.a_short, crest: r.a_crest } satisfies Team,
  homeScore: r.home_score,
  awayScore: r.away_score,
});

const resultFor = (teamId: number, r: Pick<MatchRow, "h_id" | "home_score" | "away_score">): Form => {
  const own = r.h_id === teamId ? r.home_score : r.away_score;
  const other = r.h_id === teamId ? r.away_score : r.home_score;
  return (own ?? 0) > (other ?? 0) ? "V" : (own ?? 0) < (other ?? 0) ? "D" : "N";
};

async function currentSeason(db: D1Database, code: string): Promise<{ season: number; standings_json: string | null; standings_updated_at: string | null }> {
  const row = await db
    .prepare("SELECT season, standings_json, standings_updated_at FROM competitions WHERE code = ? ORDER BY season DESC LIMIT 1")
    .bind(code)
    .first<{ season: number; standings_json: string | null; standings_updated_at: string | null }>();
  if (!row) throw new ApiError(404, "not_found", "Compétition introuvable");
  return row;
}

function parseStandings(json: string | null): StandingEntry[] {
  if (!json) return [];
  try {
    const v = JSON.parse(json);
    return Array.isArray(v) ? (v as StandingEntry[]) : [];
  } catch {
    return [];
  }
}

export const competitionRoutes = new Hono<AppEnv>();
competitionRoutes.use("*", requireUser);

competitionRoutes.get("/:code/matches", async (c) => {
  const db = c.env.DB;
  const code = c.req.param("code");
  const { season } = await currentSeason(db, code);
  const raw = c.req.query("matchday");
  let matchday: number | null;
  if (raw !== undefined) {
    if (!/^\d+$/.test(raw) || Number(raw) < 1) throw new ApiError(400, "invalid_matchday", "Journée invalide");
    matchday = Number(raw);
  } else {
    // journée du prochain match à jouer (le plus tôt parmi SCHEDULED / LIVE) : un reporté ne bloque pas
    const open = await db
      .prepare(
        `SELECT matchday AS md FROM matches
          WHERE competition_code = ? AND season = ? AND status IN ('SCHEDULED','LIVE')
          ORDER BY kickoff_utc, id LIMIT 1`,
      )
      .bind(code, season)
      .first<{ md: number | null }>();
    matchday = open?.md ?? null;
    if (matchday === null) {
      const last = await db
        .prepare("SELECT MAX(matchday) AS md FROM matches WHERE competition_code = ? AND season = ?")
        .bind(code, season)
        .first<{ md: number | null }>();
      matchday = last?.md ?? null;
    }
  }
  if (matchday === null) return c.json({ matchday: null, matches: [] });
  const rows = await db
    .prepare(`${MATCH_SELECT} WHERE m.competition_code = ? AND m.season = ? AND m.matchday = ? ORDER BY m.kickoff_utc, m.id`)
    .bind(code, season, matchday)
    .all<MatchRow>();
  return c.json({ matchday, matches: rows.results.map(toMatch) });
});

competitionRoutes.get("/:code/standings", async (c) => {
  const db = c.env.DB;
  const code = c.req.param("code");
  const comp = await currentSeason(db, code);
  const entries = parseStandings(comp.standings_json);
  if (entries.length === 0) return c.json({ updatedAt: comp.standings_updated_at, table: [] });

  const teams = new Map<number, Team>();
  const teamRows = await db
    .prepare("SELECT id, name, COALESCE(display_name, short_name) AS short_name, crest_url FROM teams WHERE id IN (SELECT value FROM json_each(?))")
    .bind(JSON.stringify(entries.map((e) => e.teamId)))
    .all<{ id: number; name: string; short_name: string | null; crest_url: string | null }>();
  for (const t of teamRows.results) teams.set(t.id, { id: t.id, name: t.name, shortName: t.short_name, crest: t.crest_url });

  // forme calculée en SQL : 5 derniers FINISHED par équipe (rang 1 = le plus récent)
  const formRows = await db
    .prepare(
      `WITH sides AS (
         SELECT home_team_id AS team_id, kickoff_utc, id,
                CASE WHEN COALESCE(home_score,0) > COALESCE(away_score,0) THEN 'V'
                     WHEN COALESCE(home_score,0) < COALESCE(away_score,0) THEN 'D' ELSE 'N' END AS r
           FROM matches WHERE competition_code = ?1 AND season = ?2 AND status = 'FINISHED'
         UNION ALL
         SELECT away_team_id, kickoff_utc, id,
                CASE WHEN COALESCE(away_score,0) > COALESCE(home_score,0) THEN 'V'
                     WHEN COALESCE(away_score,0) < COALESCE(home_score,0) THEN 'D' ELSE 'N' END
           FROM matches WHERE competition_code = ?1 AND season = ?2 AND status = 'FINISHED'
       ), ranked AS (
         SELECT team_id, r, ROW_NUMBER() OVER (PARTITION BY team_id ORDER BY kickoff_utc DESC, id DESC) AS rn FROM sides
       )
       SELECT team_id, r FROM ranked WHERE rn <= 5 ORDER BY team_id, rn DESC`,
    )
    .bind(code, comp.season)
    .all<{ team_id: number; r: Form }>();
  const forms = new Map<number, Form[]>();
  for (const f of formRows.results) {
    let list = forms.get(f.team_id);
    if (!list) forms.set(f.team_id, (list = []));
    list.push(f.r);
  }

  return c.json({
    updatedAt: comp.standings_updated_at,
    table: entries.map((e) => ({
      position: e.position,
      team: teams.get(e.teamId) ?? { id: e.teamId, name: String(e.teamId), shortName: null, crest: null },
      points: e.points,
      playedGames: e.playedGames,
      goalDifference: e.goalDifference,
      won: e.won,
      draw: e.draw,
      lost: e.lost,
      form: (forms.get(e.teamId) ?? []).slice(-5),
    })),
  });
});

export const teamRoutes = new Hono<AppEnv>();
teamRoutes.use("*", requireUser);

teamRoutes.get("/:id", async (c) => {
  const db = c.env.DB;
  const raw = c.req.param("id");
  if (!/^\d+$/.test(raw)) throw new ApiError(404, "not_found", "Équipe introuvable");
  const id = Number(raw);
  const t = await db
    .prepare("SELECT id, name, COALESCE(display_name, short_name) AS short_name, crest_url FROM teams WHERE id = ?")
    .bind(id)
    .first<{ id: number; name: string; short_name: string | null; crest_url: string | null }>();
  if (!t) throw new ApiError(404, "not_found", "Équipe introuvable");
  const team: Team = { id: t.id, name: t.name, shortName: t.short_name, crest: t.crest_url };

  const latest = await db
    .prepare(
      `SELECT competition_code, season FROM matches WHERE home_team_id = ?1 OR away_team_id = ?1
        ORDER BY kickoff_utc DESC, id DESC LIMIT 1`,
    )
    .bind(id)
    .first<{ competition_code: string; season: number }>();
  if (!latest) return c.json({ team, competitionCode: null, position: null, points: null, form: [], next: [], last: [] });

  const comp = await db
    .prepare("SELECT standings_json FROM competitions WHERE code = ? AND season = ?")
    .bind(latest.competition_code, latest.season)
    .first<{ standings_json: string | null }>();
  const entry = parseStandings(comp?.standings_json ?? null).find((e) => e.teamId === id);

  const lastRows = await db
    .prepare(
      `${MATCH_SELECT} WHERE (m.home_team_id = ?1 OR m.away_team_id = ?1) AND m.competition_code = ?2 AND m.season = ?3
         AND m.status = 'FINISHED' ORDER BY m.kickoff_utc DESC, m.id DESC LIMIT 5`,
    )
    .bind(id, latest.competition_code, latest.season)
    .all<MatchRow>();
  const nowIso = new Date().toISOString();
  const threeHoursAgo = new Date(Date.now() - 3 * 3600000).toISOString();
  const nextRows = await db
    .prepare(
      `${MATCH_SELECT} WHERE (m.home_team_id = ?1 OR m.away_team_id = ?1)
         AND ((m.status IN ('SCHEDULED','POSTPONED','LIVE') AND m.kickoff_utc >= ?2)
              OR (m.status = 'SCHEDULED' AND m.kickoff_utc >= ?3))
        ORDER BY m.kickoff_utc, m.id LIMIT 5`,
    )
    .bind(id, threeHoursAgo, nowIso)
    .all<MatchRow>();

  return c.json({
    team,
    competitionCode: latest.competition_code,
    position: entry?.position ?? null,
    points: entry?.points ?? null,
    form: lastRows.results.map((r) => resultFor(id, r)).reverse(),
    next: nextRows.results.map(toMatch),
    last: lastRows.results.map(toMatch),
  });
});
