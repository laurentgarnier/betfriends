export const LEAGUES: Record<string, { name: string; oddsSportKey: string }> = {
  FL1: { name: "Ligue 1", oddsSportKey: "soccer_france_ligue_one" },
  PL: { name: "Premier League", oddsSportKey: "soccer_epl" },
  PD: { name: "La Liga", oddsSportKey: "soccer_spain_la_liga" },
  SA: { name: "Serie A", oddsSportKey: "soccer_italy_serie_a" },
  BL1: { name: "Bundesliga", oddsSportKey: "soccer_germany_bundesliga" },
  DED: { name: "Eredivisie", oddsSportKey: "soccer_netherlands_eredivisie" },
  PPL: { name: "Primeira Liga", oddsSportKey: "soccer_portugal_primeira_liga" },
  ELC: { name: "Championship", oddsSportKey: "soccer_efl_champ" },
  BSA: { name: "Brasileirão Série A", oddsSportKey: "soccer_brazil_campeonato" },
};

export function isLeague(code: string): boolean {
  return Object.prototype.hasOwnProperty.call(LEAGUES, code);
}
