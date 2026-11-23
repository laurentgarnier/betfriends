export const LEAGUE_NAMES: Record<string, { name: string; short: string }> = {
  FL1: { name: "Ligue 1", short: "Ligue 1" },
  PL: { name: "Premier League", short: "PL" },
  PD: { name: "Liga", short: "Liga" },
  SA: { name: "Serie A", short: "Serie A" },
  BL1: { name: "Bundesliga", short: "Bundesliga" },
  DED: { name: "Eredivisie", short: "Eredivisie" },
  PPL: { name: "Primeira Liga", short: "Primeira" },
  ELC: { name: "Championship", short: "Championship" },
  BSA: { name: "Brasileirão", short: "Brasileirão" },
};

export function leagueName(code: string): string {
  return LEAGUE_NAMES[code]?.name ?? code;
}
export function leagueShort(code: string): string {
  return LEAGUE_NAMES[code]?.short ?? code;
}
