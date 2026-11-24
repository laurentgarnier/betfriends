-- Nom provisoire saisi par l'admin à la création (visible de l'admin seulement, en attendant le pseudo que le
-- joueur choisit à sa première connexion) et date d'envoi de l'invitation pour le mot de passe provisoire en
-- cours (effacée à chaque réinitialisation).
ALTER TABLE users ADD COLUMN label TEXT;
ALTER TABLE users ADD COLUMN invite_sent_at TEXT;
