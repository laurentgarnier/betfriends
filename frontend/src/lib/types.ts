// Types des réponses de l'API, recopiés de backend/src/routes/*.ts et backend/src/services/standings.ts.

export type Role = "player" | "admin";
export type MatchStatus = "SCHEDULED" | "LIVE" | "FINISHED" | "POSTPONED" | "SUSPENDED" | "CANCELLED" | "AWARDED";
export type SessionStatus = "upcoming" | "running" | "closed";
export type Form = "V" | "N" | "D";
export type Rarity = "exact" | "rare" | "tres_rare" | "unique";
export type Outcome = "1" | "N" | "2";

export type Team = { id: number; name: string; shortName: string | null; crest: string | null };
export type Score = { home: number; away: number };

// GET /me, PATCH /me, PUT /me/favorites/:competition, POST /auth/login → { token, user }
export type MeSession = {
  id: number;
  name: string;
  competitionCode: string;
  season: number;
  startMatchday: number;
  endMatchday: number;
  stake: string;
  left: boolean;
  /** Session terminée (clôturée) ; absent sur une API antérieure = considérée en cours. */
  closed?: boolean;
};
export type Me = {
  id: number;
  phone: string;
  pseudo: string | null;
  role: Role;
  mustChangePassword: boolean;
  sessions: MeSession[];
  favorites: { competitionCode: string; teamId: number }[];
};
export type LoginResponse = { token: string; user: Me };

// GET /join/:code
// id absent si l'API (ou sa réponse en cache) est antérieure à son ajout
export type JoinInfo = { id?: number; name: string; competitionCode: string; stake: string };

// GET /sessions/:id
export type SessionInfo = {
  id: number;
  name: string;
  competitionCode: string;
  season: number;
  startMatchday: number;
  endMatchday: number;
  stake: string;
  x2PerPlayer: number;
  inviteCode?: string; // admin seulement
  status: SessionStatus;
  x2Left: number;
  nextMatchday: number;
};

// GET /sessions/:id/matchdays/:n
export type Odds = { home: number; draw: number; away: number; source: string | null };
export type MatchdayMatch = {
  id: number;
  kickoffUtc: string;
  status: MatchStatus;
  liveMinute: string | null;
  home: Team;
  away: Team;
  homeScore: number | null;
  awayScore: number | null;
  odds: Odds | null;
  potential: { home: number; draw: number; away: number } | null;
  myPrediction: Score | null;
  myX2: boolean;
  locked: boolean;
  /** Présent une fois le match commencé : les autres joueurs de la session (avec ou sans prono). */
  others?: {
    pseudo: string | null;
    home: number | null;
    away: number | null;
    /** Points selon le score actuel (provisoires pendant le match) ; absent sur une API antérieure. */
    points?: { total: number; provisional: boolean } | null;
    /** X2 posé sur ce match (révélé une fois le match commencé). */
    x2?: boolean;
  }[];
  myPoints?: { total: number; provisional: boolean };
};
export type MatchdayView = {
  matchday: number;
  matches: MatchdayMatch[];
  predictedCount: number;
  x2Left: number;
};

// GET /sessions/:id/ranking
export type RankingRow = {
  rank: number;
  userId: number;
  pseudo: string | null;
  total: number;
  exacts: number;
  outcomes: number;
  left: boolean;
  evolution: number;
};
export type Lanterne = { userId: number; pseudo: string | null; total: number; gapToNext: number };
export type Ranking = { rows: RankingRow[]; provisional: boolean; lanterne: Lanterne | null };

// GET /sessions/:id/stats/:userId
export type SessionStats = {
  total: number;
  rank: number;
  participation: { predicted: number; offered: number };
  outcomeRate: number;
  exacts: Record<Rarity, number>;
  x2: { used: number; left: number; points: number };
  bestMatchday: { matchday: number; points: number } | null;
  bestPerf: { matchId: number; points: number } | null;
  byTeam: { teamId: number; name: string; outcomeRate: number; count: number }[];
  rankHistory: { matchday: number; rank: number }[];
  tendency: { mine: Record<Outcome, number>; real: Record<Outcome, number> };
};

// GET /me/stats
export type MeStats = { predicted: number; finished: number; outcomeRate: number; exacts: number };

// PUT /predictions/:matchId, PUT /sessions/:id/x2/:matchId
export type PredictionSaved = { matchId: number; home: number; away: number };
export type X2Saved = { matchId: number; x2: true };

// GET /live → { matches }
export type LiveMatch = {
  id: number;
  competitionCode: string;
  matchday: number;
  kickoffUtc: string;
  status: MatchStatus;
  liveMinute: string | null;
  home: Team;
  away: Team;
  homeScore: number | null;
  awayScore: number | null;
  myPrediction: Score | null;
  myPoints: { sessionId: number; total: number; provisional: boolean }[];
};
export type LiveResponse = { matches: LiveMatch[] };

// GET /competitions/:code/matches
export type Fixture = {
  id: number;
  matchday: number;
  kickoffUtc: string;
  status: MatchStatus;
  liveMinute: string | null;
  home: Team;
  away: Team;
  homeScore: number | null;
  awayScore: number | null;
};
export type CompetitionMatches = { matchday: number | null; matches: Fixture[] };

// GET /competitions/:code/standings
export type StandingRow = {
  position: number;
  team: Team;
  points: number;
  playedGames: number;
  goalDifference: number;
  won: number;
  draw: number;
  lost: number;
  form: Form[];
};
export type Standings = { updatedAt: string | null; table: StandingRow[] };

// GET /teams/:id
export type TeamPage = {
  team: Team;
  competitionCode: string | null;
  position: number | null;
  points: number | null;
  form: Form[];
  next: Fixture[];
  last: Fixture[];
};

// Admin
export type AdminSession = {
  id: number;
  name: string;
  competitionCode: string;
  season: number;
  startMatchday: number;
  endMatchday: number;
  stake: string;
  x2PerPlayer: number;
  inviteCode: string;
  status: SessionStatus;
  memberCount?: number; // GET /admin/sessions seulement
};
export type AdminSessionResponse = { session: AdminSession };
export type AdminMember = {
  userId: number;
  phone: string;
  pseudo: string | null;
  /** Nom provisoire saisi par l'admin (en attendant le pseudo). */
  label?: string | null;
  joinedAt: string;
  leftAt: string | null;
  neverLoggedIn: boolean;
  /** Score de départ (reprise d'un autre site), ajouté au classement général. */
  initialPoints: number;
};
export type AddMemberResponse = { userId: number; phone: string; created: boolean; password?: string };
export type AdminUser = {
  id: number;
  phone: string;
  pseudo: string | null;
  role: Role;
  active: boolean;
  mustChangePassword: boolean;
  sessionCount: number;
  /** Sessions en cours du parieur ; absent sur une API antérieure. */
  sessions?: { id: number; name: string }[];
  /** Invitation possible (mot de passe provisoire conservé, pas encore changé). */
  canInvite?: boolean;
  /** Nom provisoire saisi par l'admin (en attendant le pseudo). */
  label?: string | null;
  /** Invitation envoyée (copiée ou partagée) pour le mot de passe provisoire en cours ; null sinon. */
  inviteSentAt?: string | null;
};
/** GET /admin/users/:id/invite */
export type UserInvite = { phone: string; password: string; sessions: { name: string; competitionCode: string }[] };
export type CreateUserResponse = { user: { id: number; phone: string; label?: string | null }; password: string };
export type ResetPasswordResponse = { password: string };
export type ResetRequest = { id: number; userId: number; phone: string; pseudo: string | null; requestedAt: string };
export type ResetRequests = { requests: ResetRequest[] };
export type SyncEntry = { id: number; job: string; startedAt: string; ok: boolean; detail: string | null };
export type SyncLog = { entries: SyncEntry[] };
export type TeamMapping = {
  id: number;
  name: string;
  /** Nom court fourni par football-data (synchronisé). */
  shortName: string | null;
  /** Nom d'affichage choisi par l'admin, prioritaire sur shortName. */
  displayName: string | null;
  sportapiName: string | null;
  oddsName: string | null;
};
export type TeamMappings = { teams: TeamMapping[]; unmatched: string[] };
