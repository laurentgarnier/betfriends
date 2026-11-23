-- Nom d'affichage d'un club choisi par l'admin (ex. « OL ») ; prioritaire sur short_name, que les synchros réécrivent.
ALTER TABLE teams ADD COLUMN display_name TEXT;
