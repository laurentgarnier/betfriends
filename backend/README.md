# BetFriends — backend

API Cloudflare Worker (Hono 4) + base D1 (SQLite). Tâches planifiées (Cron Triggers) pour la synchronisation des matchs, scores en direct, classements et cotes.

## Prérequis (comptes et clés gratuits)

1. Compte **Cloudflare** : https://dash.cloudflare.com/sign-up
2. Jeton **football-data.org** : https://www.football-data.org/client/register
3. Clé **SportAPI** (offre Free) : https://sportapi.ai
4. Clé **The Odds API** (offre Starter gratuite) : https://the-odds-api.com
5. Node.js récent et npm.

## Installation

```powershell
cd backend
npm install
```

## Base D1 et migrations

```powershell
npx wrangler login
npx wrangler d1 create betfriends
```

Recopier le `database_id` affiché dans `wrangler.toml` : la valeur actuelle (`00000000-0000-0000-0000-000000000000`) est un **placeholder à remplacer**, de même que `ALLOWED_ORIGIN` (`https://<user>.github.io`).

Appliquer les migrations, dans l'ordre :

- `migrations/0001_init.sql` : schéma initial ;
- `migrations/0002_session_excluded_matches.sql` : matchs exclus d'une session clôturée manuellement ;
- `migrations/0003_kickoff_iso.sql` : normalise les `kickoff_utc` existants au format `toISOString` (`2026-08-14T15:00:00.000Z`) ; sans effet sur une base neuve, à appliquer avant le redéploiement sur une base déjà peuplée.

```powershell
npx wrangler d1 migrations apply betfriends --remote
```

`compatibility_date` est fixée à `2026-08-22` dans `wrangler.toml`.

## Secrets

```powershell
npx wrangler secret put FOOTBALL_DATA_TOKEN
npx wrangler secret put SPORTAPI_KEY
npx wrangler secret put ODDS_API_KEY
npx wrangler secret put BOOTSTRAP_SECRET
```

## Déploiement

```powershell
npx wrangler deploy
```

(Vérification à blanc sans publier : `npx wrangler deploy --dry-run`.)

## Créer l'administrateur (bootstrap)

PowerShell (Windows PowerShell 5.1 ou PowerShell 7) :

```powershell
$body = @{ phone = "+336..."; password = "..." } | ConvertTo-Json
Invoke-RestMethod -Method Post -Uri "https://betfriends-api.<compte>.workers.dev/admin/bootstrap" `
  -Headers @{ "X-Bootstrap-Secret" = "<secret>" } -ContentType "application/json" -Body $body
```

Puis, depuis l'admin : créer une session Ligue 1 (déclenche la première synchro) et vérifier la correspondance des clubs.

### Après le premier déploiement

- [ ] Mesurer le temps CPU des tâches planifiées avec `npx wrangler tail` (synchro horaire, cotes, synchro complète du dimanche, création de session / `ensureCompetition`). Si l'une approche la limite de l'offre gratuite (10 ms CPU), la découper par compétition ou par journée.

## Tâches planifiées

Quatre Cron Triggers (`wrangler.toml`) :

| Cron | Tâche |
|---|---|
| `*/5 * * * *` | scores en direct (SportAPI) |
| `0 4 * * *` | référentiel d'**une** compétition active par exécution (la moins récemment synchronisée) : matchs (fenêtre −3 j / +14 j, complète le dimanche) + classement, puis clôture automatique des sessions terminées |
| `30 4 * * *` | cotes de toutes les compétitions actives |
| `0 * * * *` | classement si un match vient de se terminer ; cotes si un match commence dans l'heure |

Une compétition est « active » si une session non clôturée l'utilise. Les exécutions sont journalisées dans `sync_log`.

Outils admin associés : `POST /admin/sync/{live|referentiel|odds|standings}`, `GET /admin/sync-log?limit=50`, `GET /admin/export/{users|sessions|session_members|predictions|match_points|matches}.csv` (CSV UTF-8, fins de ligne CRLF, RFC 4180 ; `users` sans `password_hash` ni `password_salt`).

## Développement local

Secrets locaux dans `backend/.dev.vars` (non commité) :

```
FOOTBALL_DATA_TOKEN=...
SPORTAPI_KEY=...
ODDS_API_KEY=...
BOOTSTRAP_SECRET=...
ALLOWED_ORIGIN=http://localhost:5173
```

```powershell
npx wrangler d1 migrations apply betfriends --local
npx wrangler dev
```

Tester une tâche planifiée :

```powershell
npx wrangler dev --test-scheduled
# dans un autre terminal
Invoke-RestMethod "http://localhost:8787/__scheduled?cron=*/5+*+*+*+*"
```

Le frontend se lance avec `VITE_API_URL=http://localhost:8787`.

## Tests

```powershell
npm test
```

Aucun accès réseau n'est autorisé pendant les tests : les appels sortants sont simulés.
