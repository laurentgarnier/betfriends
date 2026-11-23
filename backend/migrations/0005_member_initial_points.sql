-- Score de départ d'un membre, saisi par l'admin pour reprendre le score d'un autre site.
-- Ajouté au total du classement général (pas aux classements par journée).
ALTER TABLE session_members ADD COLUMN initial_points REAL NOT NULL DEFAULT 0;
