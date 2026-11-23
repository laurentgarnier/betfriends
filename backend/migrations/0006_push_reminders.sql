-- Rappels par notification (Web Push) la veille du 1er match d'une journée, à 12 h (Paris).
-- Un abonnement par appareil ; l'URL d'envoi (endpoint) est secrète et sert aussi d'identifiant de l'appareil.
CREATE TABLE push_subscriptions (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX push_subscriptions_user ON push_subscriptions (user_id);
-- Rappels déjà envoyés : une ligne par (journée, appareil), pour ne jamais envoyer deux fois le même rappel.
CREATE TABLE push_deliveries (
  reminder_key TEXT NOT NULL,               -- "FL1:2026:14"
  subscription_id INTEGER NOT NULL,
  sent_at TEXT NOT NULL,
  status INTEGER,                           -- code HTTP du service d'envoi (NULL : erreur réseau)
  PRIMARY KEY (reminder_key, subscription_id)
);
