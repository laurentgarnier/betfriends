export type MatchStatus = "SCHEDULED" | "LIVE" | "FINISHED" | "POSTPONED" | "SUSPENDED" | "CANCELLED" | "AWARDED";

const FOOTBALL_DATA: Record<string, MatchStatus> = {
  SCHEDULED: "SCHEDULED",
  TIMED: "SCHEDULED",
  IN_PLAY: "LIVE",
  PAUSED: "LIVE",
  EXTRA_TIME: "LIVE",
  PENALTY_SHOOTOUT: "LIVE",
  FINISHED: "FINISHED",
  POSTPONED: "POSTPONED",
  SUSPENDED: "SUSPENDED",
  CANCELLED: "CANCELLED",
  AWARDED: "AWARDED",
};

const SPORT_API: Record<string, MatchStatus> = {
  Scheduled: "SCHEDULED",
  LIVE: "LIVE",
  FT: "FINISHED",
  AET: "FINISHED",
  PENS: "FINISHED",
  Postponed: "POSTPONED",
  Cancelled: "CANCELLED",
  Suspended: "SUSPENDED",
};

function lookup(table: Record<string, MatchStatus>, s: string, source: string): MatchStatus {
  if (Object.prototype.hasOwnProperty.call(table, s)) return table[s];
  throw new Error(`Statut ${source} inconnu : ${s}`);
}

export function fromFootballData(s: string): MatchStatus {
  return lookup(FOOTBALL_DATA, s, "football-data");
}

export function fromSportApi(s: string): MatchStatus {
  return lookup(SPORT_API, s, "SportAPI");
}
