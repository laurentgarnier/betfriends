-- Comptes
CREATE TABLE users (
  id INTEGER PRIMARY KEY,
  phone TEXT NOT NULL UNIQUE,              -- E.164, ex. +33612345678
  pseudo TEXT UNIQUE,                       -- NULL tant que non choisi
  password_hash TEXT NOT NULL,              -- PBKDF2, base64
  password_salt TEXT NOT NULL,              -- 16 octets aléatoires, base64
  must_change_password INTEGER NOT NULL DEFAULT 1,
  role TEXT NOT NULL DEFAULT 'player',      -- 'player' | 'admin'
  failed_logins INTEGER NOT NULL DEFAULT 0,
  locked_until TEXT,                        -- UTC
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);
CREATE TABLE auth_tokens (
  token_hash TEXT PRIMARY KEY,              -- SHA-256 du jeton
  user_id INTEGER NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  last_used_at TEXT NOT NULL,
  expires_at TEXT NOT NULL                  -- glissant : +180 j à chaque usage (mis à jour au plus 1×/jour)
);
CREATE TABLE reset_requests (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  requested_at TEXT NOT NULL,
  handled_at TEXT
);

-- Référentiel sportif
CREATE TABLE competitions (                 -- une ligne par compétition ET par saison (les anciennes saisons restent consultables)
  code TEXT NOT NULL,                       -- code football-data : FL1, PL…
  season INTEGER NOT NULL,                  -- année de début, ex. 2026
  name TEXT NOT NULL,
  current_matchday INTEGER,
  odds_sport_key TEXT,                      -- ex. soccer_france_ligue_one
  sportapi_league_id TEXT,                  -- id ou slug SportAPI
  enabled INTEGER NOT NULL DEFAULT 0,       -- synchronisée si utilisée par une session
  standings_json TEXT,                      -- dernier classement reçu (cache brut normalisé)
  standings_updated_at TEXT,
  PRIMARY KEY (code, season)
);
CREATE TABLE teams (
  id INTEGER PRIMARY KEY,                   -- id football-data
  name TEXT NOT NULL, short_name TEXT, tla TEXT, crest_url TEXT,
  sportapi_name TEXT,                       -- correspondance SportAPI (auto + correction admin)
  odds_name TEXT                            -- correspondance The Odds API
);
CREATE TABLE matches (
  id INTEGER PRIMARY KEY,                   -- id football-data
  competition_code TEXT NOT NULL,
  season INTEGER NOT NULL,                  -- (competition_code, season) → competitions
  matchday INTEGER NOT NULL,
  kickoff_utc TEXT NOT NULL,
  home_team_id INTEGER NOT NULL REFERENCES teams(id),
  away_team_id INTEGER NOT NULL REFERENCES teams(id),
  status TEXT NOT NULL,                     -- statut normalisé, voir §6.4
  live_minute TEXT,                         -- '37', 'HT'…
  home_score INTEGER, away_score INTEGER,   -- score temps réglementaire
  score_source TEXT,                        -- 'sportapi' | 'football-data' | 'admin'
  sportapi_fixture_id TEXT,
  odds_home REAL, odds_draw REAL, odds_away REAL,
  odds_source TEXT,                         -- 'api' | 'maison' | 'admin'
  odds_updated_at TEXT,
  admin_locked INTEGER NOT NULL DEFAULT 0,  -- 1 = score/cotes corrigés à la main, plus écrasés par les synchros
  updated_at TEXT NOT NULL
);
CREATE INDEX idx_matches_comp_md ON matches(competition_code, season, matchday);
CREATE INDEX idx_matches_kickoff ON matches(kickoff_utc);

-- Jeu
CREATE TABLE sessions (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  competition_code TEXT NOT NULL,
  season INTEGER NOT NULL,                  -- (competition_code, season) → competitions
  start_matchday INTEGER NOT NULL,
  end_matchday INTEGER NOT NULL,
  stake TEXT NOT NULL,                      -- enjeu, texte libre
  x2_per_player INTEGER NOT NULL DEFAULT 3,
  invite_code TEXT NOT NULL UNIQUE,         -- 10 caractères aléatoires
  closed_at TEXT,                           -- clôture (auto ou manuelle par l'admin)
  created_at TEXT NOT NULL
);
CREATE TABLE session_members (
  session_id INTEGER NOT NULL REFERENCES sessions(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  joined_at TEXT NOT NULL,
  left_at TEXT,                             -- retrait de la session (ou désactivation du compte) ; NULL = membre
  PRIMARY KEY (session_id, user_id)
);
CREATE TABLE predictions (                  -- un prono par parieur et par match, toutes sessions
  user_id INTEGER NOT NULL REFERENCES users(id),
  match_id INTEGER NOT NULL REFERENCES matches(id),
  home INTEGER NOT NULL CHECK (home BETWEEN 0 AND 20),
  away INTEGER NOT NULL CHECK (away BETWEEN 0 AND 20),
  updated_at TEXT NOT NULL,
  PRIMARY KEY (user_id, match_id)
);
CREATE TABLE x2_uses (
  session_id INTEGER NOT NULL REFERENCES sessions(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  match_id INTEGER NOT NULL REFERENCES matches(id),
  matchday INTEGER NOT NULL,
  PRIMARY KEY (session_id, user_id, match_id),
  UNIQUE (session_id, user_id, matchday)    -- un seul X2 par journée et par session
);
CREATE TABLE favorite_teams (
  user_id INTEGER NOT NULL REFERENCES users(id),
  competition_code TEXT NOT NULL,
  team_id INTEGER NOT NULL REFERENCES teams(id),
  PRIMARY KEY (user_id, competition_code)
);
CREATE TABLE match_points (                 -- résultat du calcul, par session (matérialisé pour classements et stats)
  session_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  match_id INTEGER NOT NULL,
  matchday INTEGER NOT NULL,
  outcome_ok INTEGER NOT NULL,              -- bonne issue 1N2
  exact_ok INTEGER NOT NULL,
  rarity TEXT,                              -- 'exact' | 'rare' | 'tres_rare' | 'unique' | NULL
  base_points INTEGER NOT NULL,
  bonus_points INTEGER NOT NULL,
  x2 INTEGER NOT NULL,
  total INTEGER NOT NULL,
  provisional INTEGER NOT NULL,             -- 1 = match en cours
  PRIMARY KEY (session_id, user_id, match_id)
);
CREATE TABLE sync_log (
  id INTEGER PRIMARY KEY, job TEXT NOT NULL, started_at TEXT NOT NULL,
  ok INTEGER NOT NULL, detail TEXT
);
