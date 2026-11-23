import type { Odds } from "./scoring";

export type TeamForm = { playedGames: number; points: number; last5Points: number; last5Games: number };

export const DEFAULT_ODDS: Odds = { home: 2.4, draw: 3.2, away: 2.9 };

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
const round2 = (x: number) => Math.round(x * 100) / 100;

const force = (t: TeamForm) => 0.6 * (t.points / t.playedGames) + 0.4 * (t.last5Points / Math.max(1, t.last5Games));
const cote = (p: number) => clamp(round2(1 / (p * 1.05)), 1.05, 15.0);

export function homeOdds(home: TeamForm, away: TeamForm): Odds {
  if (home.playedGames < 3 || away.playedGames < 3) return { ...DEFAULT_ODDS };
  const d = force(home) - force(away) + 0.3;
  const pDraw = clamp(0.28 - 0.05 * Math.abs(d), 0.18, 0.3);
  const pHome = (1 - pDraw) / (1 + Math.exp(-1.5 * d));
  const pAway = 1 - pDraw - pHome;
  return { home: cote(pHome), draw: cote(pDraw), away: cote(pAway) };
}
