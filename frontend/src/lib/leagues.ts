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

export type Zones = { cl: [number, number]; europe: [number, number]; relegation: [number, number] };
export type ZoneKey = keyof Zones;

/** Zones du classement (rangs inclus). Les autres championnats : voir zonesFor. */
export const ZONES: Record<string, Zones> = {
  FL1: { cl: [1, 4], europe: [5, 6], relegation: [16, 18] },
};

/** Zones d'un championnat ; par défaut C1 1-4, Europe 5-6, relégation = 3 derniers. */
export function zonesFor(code: string, size: number): Zones {
  return ZONES[code] ?? { cl: [1, 4], europe: [5, 6], relegation: [Math.max(1, size - 2), size] };
}

export function zoneOf(zones: Zones, position: number): ZoneKey | null {
  for (const k of ["cl", "europe", "relegation"] as const) {
    if (position >= zones[k][0] && position <= zones[k][1]) return k;
  }
  return null;
}

export function leagueName(code: string): string {
  return LEAGUE_NAMES[code]?.name ?? code;
}
export function leagueShort(code: string): string {
  return LEAGUE_NAMES[code]?.short ?? code;
}

/** Nombre de journées d'une saison, par championnat. */
export const MATCHDAYS: Record<string, number> = {
  FL1: 34,
  PL: 38,
  PD: 38,
  SA: 38,
  BL1: 34,
  DED: 34,
  PPL: 34,
  ELC: 46,
  BSA: 38,
};

/** Nombre de journées d'un championnat (38 par défaut). */
export function matchdaysOf(code: string | null | undefined): number {
  return (code ? MATCHDAYS[code] : undefined) ?? 38;
}
