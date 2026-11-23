-- Coups d'envoi normalisés au format de Date.prototype.toISOString (millisecondes sur 3 chiffres, suffixe Z),
-- pour que les comparaisons de chaînes en SQL (kickoff_utc <= ?) soient exactes.
UPDATE matches SET kickoff_utc = strftime('%Y-%m-%dT%H:%M:%fZ', kickoff_utc)
 WHERE strftime('%Y-%m-%dT%H:%M:%fZ', kickoff_utc) IS NOT NULL;
