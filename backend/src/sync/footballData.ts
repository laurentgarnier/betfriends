import { LEAGUES } from "../domain/competitions";
import type { Env } from "../env";

/** Implémentation provisoire (Task 9 la remplace par la vraie synchro). Renvoie la saison. */
export async function ensureCompetition(env: Env, code: string): Promise<number> {
  const now = new Date();
  const y = now.getUTCFullYear();
  const season = now.getTime() >= Date.UTC(y, 7, 1) ? y : y - 1;
  const league = LEAGUES[code];
  await env.DB.prepare(
    `INSERT INTO competitions (code, season, name, odds_sport_key, enabled) VALUES (?, ?, ?, ?, 1)
     ON CONFLICT (code, season) DO UPDATE SET name = excluded.name, odds_sport_key = excluded.odds_sport_key, enabled = 1`,
  )
    .bind(code, season, league.name, league.oddsSportKey)
    .run();
  return season;
}
