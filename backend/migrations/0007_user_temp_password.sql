-- Mot de passe provisoire chiffré (AES-GCM, clé dérivée d'un secret Cloudflare), conservé tant que le joueur
-- ne l'a pas changé : l'admin peut renvoyer la même invitation. Effacé dès que le joueur choisit le sien ;
-- une réinitialisation en enregistre un nouveau.
ALTER TABLE users ADD COLUMN temp_password_enc TEXT;
