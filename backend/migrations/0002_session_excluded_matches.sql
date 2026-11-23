-- Matchs non terminés à la clôture d'une session : ils ne comptent plus jamais pour elle (specs §6.2, point 7).
CREATE TABLE session_excluded_matches (
  session_id INTEGER NOT NULL REFERENCES sessions(id),
  match_id INTEGER NOT NULL REFERENCES matches(id),
  PRIMARY KEY (session_id, match_id)
);
