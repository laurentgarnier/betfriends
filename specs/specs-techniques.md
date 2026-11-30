# BetFriends — Spécifications techniques

> Ce document décrit **comment tout fonctionne** et **comment le déployer**, avec assez de détail pour reconstruire l'application à l'identique.
>
> Légende : ✅ décidé (validé le 23/11/2026) · ❓ question ouverte

---

## 1. Contraintes

- ✅ Solutions **100 % gratuites** (offres gratuites des services, aucune carte bancaire requise).
- ✅ Frontend **PWA**, séparé du backend.
- ✅ Frontend hébergé sur **GitHub Pages** (statique).
- ✅ Backend : **Cloudflare Workers** + base **Cloudflare D1** (SQLite) + **Cron Triggers**.
- ✅ Les règles métier vivent dans le backend ; le frontend n'est qu'un client de l'API (cf. specs fonctionnelles).

## 1bis. Approches envisagées pour le backend

| Option | Avantages | Inconvénients | Décision |
|---|---|---|---|
| Google Apps Script + Google Sheets | Connu, données visibles dans un tableur, déclencheurs planifiés | 1 à 3 s par appel, contournements CORS (pas d'en-tête `Authorization`), exécutions simultanées limitées, écritures concurrentes fragiles au coup d'envoi | Écartée |
| **Cloudflare Workers + D1** | ~50 ms, jamais en veille, vraie base SQL, CORS propre, secrets, cron inclus, code versionné et déployé en une commande | Compte Cloudflare ; pas de vue tableur (compensée par l'admin + export CSV) ; **limite de 10 ms de CPU par exécution** en gratuit | ✅ **Retenue** |
| Supabase | Postgres solide | Projet gratuit mis en pause après 7 jours d'inactivité (trêves) | Écartée |
| Firebase | — | Fonctions serveur réservées au forfait payant | Écartée |

## 2. Architecture

```mermaid
flowchart LR
    subgraph Client["Téléphone / navigateur"]
        PWA["PWA (Vite + Preact)<br/>hébergée sur GitHub Pages<br/>https://&lt;user&gt;.github.io/betfriends/"]
    end
    subgraph CF["Cloudflare (offre gratuite)"]
        W["Worker betfriends-api<br/>• API REST (fetch)<br/>• Tâches planifiées (scheduled)"]
        D1[("D1 betfriends<br/>SQLite")]
        CRON(["Cron Triggers<br/>*/5 min · horaire · quotidien"])
    end
    FD["football-data.org<br/>compétitions, calendrier,<br/>journées, clubs, classement"]
    SA["SportAPI<br/>scores en direct"]
    ODDS["The Odds API<br/>cotes 1N2"]

    PWA -- "HTTPS / JSON<br/>Authorization: Bearer" --> W
    W -- SQL --> D1
    CRON --> W
    W -- "X-Auth-Token" --> FD
    W -- "X-Api-Key" --> SA
    W -- "apiKey" --> ODDS
```

Les clés des trois API externes sont des secrets du Worker : le frontend ne les voit jamais.

### 2.1 Choix techniques
- ✅ **Langage** : TypeScript partout (backend et frontend).
- ✅ **Backend** : Worker unique, routeur **Hono**, accès D1 en SQL direct (requêtes préparées, pas d'ORM). Logique métier (barème, rareté, classement, cotes maison) dans des **fonctions pures** testées unitairement (Vitest).
- ✅ **Frontend** : **Vite + Preact + TypeScript**, `vite-plugin-pwa` (manifest + service worker), routage par **hash** (`#/...`, compatible GitHub Pages sans configuration serveur). Pas de framework CSS lourd.
- ✅ **Dépôt** (monorepo) :
```
betfriends/
├── backend/            Worker (src/, migrations/, test/, wrangler.toml)
├── frontend/           PWA (src/, public/, vite.config.ts)
├── specs/              ces spécifications
└── .github/workflows/  déploiement GitHub Pages (+ backend optionnel)
```
- ✅ Le `.gitignore` actuel (modèle .NET) est remplacé par un `.gitignore` Node (`node_modules/`, `dist/`, `.wrangler/`, `.dev.vars`).
- ✅ **Fuseau horaire** : tout est stocké en **UTC** (ISO 8601) ; l'affichage se fait en heure de Paris (`Europe/Paris`).

## 3. Sources de données externes

### 3.1 Calendrier, journées, résultats, classement, clubs, direct

✅ Deux sources complémentaires, chacune utilisée pour ce qu'elle fait le mieux :

| Besoin | Source | Pourquoi |
|---|---|---|
| Compétitions, calendrier, **numéro de journée**, clubs + écussons, classement, scores finaux | **football-data.org** | Champ `matchday` fiable, 12 compétitions gratuites, données structurées par compétition/saison. |
| **Scores en direct** (toutes les 5 min) | **SportAPI** | football-data.org gratuit a des scores **retardés** (délai non documenté) ; SportAPI rafraîchit le direct chaque minute, gratuitement. |

#### football-data.org (référentiel)
- Offre gratuite : 12 compétitions (`FL1`, `PL`, `PD`, `SA`, `BL1`, `DED`, `PPL`, `ELC`, `CL`, `BSA`, `WC`, `EC`), **10 requêtes/minute**, pas de quota journalier documenté. Scores et calendriers « delayed » en gratuit ; direct à partir de 12 €/mois (non retenu).
- Base URL `https://api.football-data.org/v4`, en-tête `X-Auth-Token: <token>`.
- Endpoints : `GET /competitions/{code}/matches?season=&matchday=&status=` (champ `matchday` ; statuts SCHEDULED, TIMED, IN_PLAY, PAUSED, EXTRA_TIME, PENALTY_SHOOTOUT, FINISHED, SUSPENDED, POSTPONED, CANCELLED, AWARDED), `GET /competitions/{code}/standings`, `GET /competitions/{code}/teams` (champ `crest` = URL d'écusson), `GET /teams/{id}/matches`, `GET /matches/{id}`.
- ✅ Rythme : calendrier complet d'une compétition 1×/jour (détecte reports et changements d'horaire) ; classement après les fins de match et 1×/jour ; clubs 1×/semaine.

#### SportAPI (direct)
- Offre gratuite : **1 000 requêtes/jour, 7 000/mois** à partir du 1er décembre 2026 (2 000/14 000 jusqu'au 30/11/2026), remise à zéro à 00:00 UTC. Toutes les ligues incluses, un seul compte gratuit par personne.
- Base URL `https://sportapi.ai/api`, en-tête `X-Api-Key: sk_live_…`. Réponses JSON (`success`, `data`), support `ETag`/`If-None-Match`.
- Endpoint utilisé : `GET /fixtures/date/{YYYY-MM-DD}` → `kickoff_utc`, `status` (Scheduled/LIVE/FT/AET/PENS/Postponed/Cancelled/Suspended), `minute` (ou `HT`), `home_score`, `away_score`, `league_id`, `home_team`, `away_team`. Spécification : https://sportapi.ai/api/openapi.json
- ✅ **Rythme du direct** : une tâche planifiée toutes les **5 minutes**, qui n'appelle SportAPI que s'il existe un match « en fenêtre de direct » (entre coup d'envoi et coup d'envoi + 2 h 30, non terminé). Un seul appel par date couvre tous les matchs du jour, toutes compétitions confondues. Budget : un samedi chargé ≈ 10 h de fenêtre × 12 appels/h ≈ 120 appels, très en dessous du quota.
- ✅ Le score final passe en définitif dès que SportAPI indique `FT` (calcul des points) ; football-data.org sert de **contrôle** une fois ses données à jour (en cas d'écart, alerte admin).

#### Correspondance entre les deux sources
- ✅ Les deux API ont leurs propres identifiants de clubs et de matchs. Une **table de correspondance des clubs** (id football-data ↔ id/nom SportAPI) est construite automatiquement par comparaison des noms normalisés (sans accents, sans « FC », « Olympique »…), avec correction manuelle par l'admin pour les cas ambigus.
- ✅ Un match SportAPI est rattaché au match football-data par **(club domicile, club extérieur, date du coup d'envoi)**.
- ✅ Si SportAPI est indisponible, l'application continue avec les scores (retardés) de football-data.org.

#### Clés API
- ✅ Les clés restent **côté backend** (exigé par les CGU de SportAPI) : jamais dans le frontend ni dans le dépôt.

### 3.2 Cotes
- ✅ Stratégie : **API de cotes + calcul maison en secours**.
- ✅ API : **The Odds API** — offre gratuite (~500 crédits/mois), marché `h2h` (1N2), région `eu`. Un appel par compétition renvoie tous ses matchs à venir (Ligue 1 : `soccer_france_ligue_one` ; autres compétitions : clé de sport correspondante). 1 appel/jour/compétition active + 1 appel avant chaque créneau de matchs suffit pour 1 ou 2 compétitions ; au-delà, surveiller le quota. **odds-api.io** en alternative.
- ✅ Cote retenue : moyenne des bookmakers renvoyés, puis figée au coup d'envoi.
- ✅ Calcul maison (secours) : voir formule §6.5.

## 4. Authentification

- ✅ Pas de code SMS : **Firebase Phone Auth n'a aucun quota SMS gratuit** (offre Spark : non disponible ; offre Blaze : facturé par SMS, compte de facturation obligatoire).
- ✅ Identifiant = numéro de téléphone normalisé (E.164), mot de passe défini par l'admin puis changé par le parieur.
- ✅ Mots de passe stockés **hachés + salés** (jamais en clair). Le mot de passe provisoire est affiché une seule fois à l'admin.
- ✅ Après connexion, le backend renvoie un **jeton de session** opaque (aléatoire, longue durée, ex. 180 jours), stocké côté client (`localStorage`) et envoyé à chaque appel. Le backend stocke son empreinte (hash) pour pouvoir le révoquer (déconnexion, réinitialisation du mot de passe).
- ✅ Rôle admin porté par le compte (`role = admin`), même mécanisme de connexion. Détails de sécurité : §9.

## 5. Stockage (D1)

✅ Schéma (migrations SQL versionnées dans `backend/migrations/`, appliquées avec `wrangler d1 migrations apply`).

```mermaid
erDiagram
    users ||--o{ auth_tokens : "possède"
    users ||--o{ reset_requests : "demande"
    users ||--o{ session_members : "participe"
    sessions ||--o{ session_members : "regroupe"
    competitions ||--o{ sessions : "porte sur"
    competitions ||--o{ matches : "contient"
    teams ||--o{ matches : "domicile / extérieur"
    users ||--o{ predictions : "pronostique"
    matches ||--o{ predictions : "concerne"
    sessions ||--o{ x2_uses : "limite"
    users ||--o{ x2_uses : "pose"
    matches ||--o{ x2_uses : "sur"
    users ||--o{ favorite_teams : "suit"
    teams ||--o{ favorite_teams : "suivi"
    sessions ||--o{ match_points : "calcule"
    users ||--o{ match_points : "marque"
    matches ||--o{ match_points : "rapporte"
    sessions ||--o{ session_excluded_matches : "exclut"
    matches ||--o{ session_excluded_matches : "exclu"

    users {
        int id PK
        text phone UK
        text pseudo UK
        text role
    }
    sessions {
        int id PK
        text competition_code
        int season
        int start_matchday
        int end_matchday
        text stake
        text invite_code UK
    }
    session_members {
        int session_id PK
        int user_id PK
        text joined_at
        text left_at
    }
    competitions {
        text code PK
        int season PK
        text name
    }
    teams {
        int id PK
        text name
        text sportapi_name
        text odds_name
    }
    matches {
        int id PK
        text competition_code
        int season
        int matchday
        text kickoff_utc
        text status
    }
    predictions {
        int user_id PK
        int match_id PK
        int home
        int away
    }
    x2_uses {
        int session_id PK
        int user_id PK
        int match_id PK
        int matchday
    }
    match_points {
        int session_id PK
        int user_id PK
        int match_id PK
        int total
        int provisional
    }
    favorite_teams {
        int user_id PK
        text competition_code PK
        int team_id
    }
    auth_tokens {
        text token_hash PK
        int user_id
    }
    reset_requests {
        int id PK
        int user_id
    }
    session_excluded_matches {
        int session_id PK
        int match_id PK
    }
```

Détail complet :

```sql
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
  odds_name TEXT,                           -- correspondance The Odds API
  display_name TEXT                         -- nom affiché choisi par l'admin (migration 0004), prioritaire sur short_name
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
  admin_locked INTEGER NOT NULL DEFAULT 0,  -- OBSOLÈTE (plus lu ni écrit) : voir score_source / odds_source = 'admin'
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
  initial_points REAL NOT NULL DEFAULT 0,   -- score de départ saisi par l'admin (migration 0005), ajouté au classement général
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

-- Migration 0008 : nom provisoire saisi par l'admin (admin seulement) et date d'envoi de l'invitation
-- du mot de passe provisoire en cours (remise à NULL par la réinitialisation).
ALTER TABLE users ADD COLUMN label TEXT;
ALTER TABLE users ADD COLUMN invite_sent_at TEXT;

-- Migration 0007 : mot de passe provisoire conservé chiffré (AES-GCM 256, clé dérivée par HKDF-SHA-256 de BOOTSTRAP_SECRET),
-- pour renvoyer la même invitation ; écrit à la création et à la réinitialisation, effacé quand le joueur choisit le sien.
ALTER TABLE users ADD COLUMN temp_password_enc TEXT;

-- Migration 0006 : rappels par notification (Web Push), un abonnement par appareil.
-- L'endpoint (URL d'envoi, secrète) identifie aussi l'appareil quand il demande le texte du rappel.
CREATE TABLE push_subscriptions (
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id),
  endpoint TEXT NOT NULL UNIQUE, p256dh TEXT NOT NULL, auth TEXT NOT NULL, created_at TEXT NOT NULL
);
-- Rappels déjà envoyés : (journée « FL1:2026:14 », appareil) → jamais deux fois le même rappel.
CREATE TABLE push_deliveries (
  reminder_key TEXT NOT NULL, subscription_id INTEGER NOT NULL, sent_at TEXT NOT NULL, status INTEGER,
  PRIMARY KEY (reminder_key, subscription_id)
);

-- Migration 0002 : matchs non terminés à la clôture manuelle d'une session ; ils ne comptent plus jamais pour elle (§6.2, point 7)
CREATE TABLE session_excluded_matches (
  session_id INTEGER NOT NULL REFERENCES sessions(id),
  match_id INTEGER NOT NULL REFERENCES matches(id),
  PRIMARY KEY (session_id, match_id)
);
```

Migrations (`backend/migrations/`, appliquées dans l'ordre) :

| Fichier | Contenu |
|---|---|
| `0001_init.sql` | Schéma initial ci-dessus (hors `session_excluded_matches`). |
| `0002_session_excluded_matches.sql` | Table `session_excluded_matches`. |
| `0003_kickoff_iso.sql` | Normalise `matches.kickoff_utc` au format `toISOString` (`YYYY-MM-DDTHH:MM:SS.sssZ`) ; les synchros écrivent désormais toujours ce format, ce qui rend exactes les comparaisons de chaînes en SQL. |

Corrections admin (`PATCH /admin/matches/{id}`) :
- Score ou statut corrigé → `score_source = 'admin'` : les synchros SportAPI et football-data n'écrivent plus le score ni le statut de ce match (football-data met toujours à jour horaire et journée).
- Cotes corrigées → `odds_source = 'admin'` : The Odds API et les cotes maison n'écrivent plus les cotes de ce match.
- Les deux sont indépendants : corriger les cotes n'arrête pas le direct, corriger le score n'arrête pas les cotes.
- `matches.admin_locked` est **obsolète** : la colonne reste (pas de migration destructive) mais n'est plus lue ni écrite.

## 6. Règles de calcul (implémentation)

### 6.0 Cycles de vie

```mermaid
stateDiagram-v2
    direction LR
    state "Match" as M {
        [*] --> SCHEDULED
        SCHEDULED --> LIVE : coup d'envoi
        SCHEDULED --> POSTPONED : report
        POSTPONED --> SCHEDULED : nouvelle date
        LIVE --> SUSPENDED
        SUSPENDED --> LIVE
        LIVE --> FINISHED : coup de sifflet final
        SCHEDULED --> CANCELLED
        POSTPONED --> CANCELLED
        FINISHED --> AWARDED : tapis vert
        FINISHED --> [*]
    }
```

```mermaid
stateDiagram-v2
    direction LR
    [*] --> A_venir : création par l'admin
    A_venir --> En_cours : 1er coup d'envoi de la journée de début
    En_cours --> Terminee : tous les matchs terminés / annulés / attribués
    En_cours --> Terminee : clôture manuelle (reportés = annulés)
    Terminee --> [*]
```

### 6.1 Verrouillage
- Un prono, un X2 ou un retrait de X2 est refusé (HTTP 409) si `now_utc >= kickoff_utc` du match (heure lue en base au moment de la requête).
- Les pronos des autres parieurs d'un match ne sont renvoyés par l'API qu'après ce même instant.
- Les cotes d'un match ne sont plus mises à jour après le coup d'envoi : la dernière valeur enregistrée est la cote figée.
- Match reporté (`POSTPONED`) : il reste dans sa journée ; ses pronos restent modifiables jusqu'au nouveau coup d'envoi.

### 6.2 Points d'un parieur sur un match, dans une session
Calculés pour chaque parieur **membre de la session au coup d'envoi** (`joined_at ≤ kickoff` et `left_at` nul ou `> kickoff`), pour chaque match de la compétition et de la saison de la session dont `matchday ∈ [start, end]`, dès qu'un score existe (en cours ou terminé). Ainsi un recalcul (correction admin) donne toujours le même résultat qu'à l'origine, même après un départ.
1. Pas de prono → aucune ligne (0 point).
2. `issue(score) = 1 / N / 2`. Si `issue(prono) ≠ issue(score)` → 0 point (X2 consommé).
3. `base = round(cote_de_l_issue × 10)`.
4. Rareté, sur les membres de la session au coup d'envoi (même définition) ayant un prono sur ce match : `n_issue` = nombre avec la bonne issue, `n_exact` = nombre avec le score exact. Si `n_exact = 1` (et `n_issue ≥ 2`) → **unique** +70 ; sinon `part = n_exact / n_issue` : `> 30 %` → +20, `20–30 %` → +30, `< 20 %` → +50. Si `n_issue = 1` et score exact → **unique** +70.
5. `total = (base + bonus) × (2 si X2 posé dans cette session, sinon 1)`.
6. `provisional = 1` tant que le match n'est pas `FINISHED`.
7. Match `CANCELLED` ou `AWARDED` (sur tapis vert) → 0 point pour tous, et les X2 posés dessus sont rendus (supprimés de `x2_uses`). Idem pour les matchs reportés non joués d'une session clôturée manuellement (pour cette session seulement).
8. Un X2 exige un prono existant ; `DELETE /predictions/{match_id}` supprime aussi les X2 de ce match (toutes sessions).
- Recalcul : à chaque changement de score d'un match, toutes les lignes `match_points` de ce match sont recalculées (toutes sessions concernées), dans une transaction D1 (`batch`). Les synchros recalculent tous les matchs modifiés d'une exécution ensemble (`recomputeMatches` : deux lectures et un `batch`, quel que soit le nombre de matchs) et écrivent leurs lignes `sync_log` dans un `batch`, pour rester sous la limite de requêtes D1 par invocation (50 sur l'offre gratuite).

### 6.3 Classements
- Général de session : somme des `total` par parieur. Départage : nombre de `exact_ok`, puis nombre de `outcome_ok`, puis égalité (même rang).
- Journée : même règle restreinte à `matchday = N`.
- « Live » : même calcul incluant les lignes `provisional = 1` ; sinon seules les lignes définitives comptent.
- Évolution du rang : rang général « après la journée N » = classement calculé sur les matchs des journées ≤ N, à la volée (un match reporté joué plus tard est donc compté dans sa journée d'origine).
- Les parieurs partis restent dans les classements avec leurs points (drapeau `left`).
- Fin de session automatique : `closed_at` renseigné par la tâche quotidienne quand chaque journée de `[start, end]` a au moins un match importé et que tous ces matchs sont `FINISHED`, `CANCELLED` ou `AWARDED`.
- Prochaine journée (`GET /sessions/{id}` → `nextMatchday`, journée par défaut de `GET /competitions/{code}/matches`) : journée du premier match (`kickoff_utc`, puis `id`) `SCHEDULED` ou `LIVE` (dans la plage de la session) ; à défaut la dernière journée (`end_matchday`, ou la plus grande journée du championnat). Un match reporté ne la bloque pas.

### 6.4 Statuts de match normalisés
`SCHEDULED` (à venir) · `LIVE` (en cours, `live_minute` renseignée) · `FINISHED` · `POSTPONED` · `SUSPENDED` · `CANCELLED` · `AWARDED`.
Correspondances : football-data `SCHEDULED/TIMED → SCHEDULED`, `IN_PLAY/PAUSED/EXTRA_TIME/PENALTY_SHOOTOUT → LIVE` ; SportAPI `Scheduled → SCHEDULED`, `LIVE → LIVE`, `FT → FINISHED` (championnats : pas de prolongation), `Postponed/Cancelled/Suspended` → idem.
- ✅ Championnats uniquement : pas de prolongation, le score final est le score du temps réglementaire. Les codes de coupe (`CL`, `WC`, `EC`) ne sont pas proposés à la création de session.

### 6.5 Cotes maison (secours)
✅ Calculée pour tout match commençant dans les **48 h** sans cote API (tâche quotidienne), puis remplacée si l'API en fournit une avant le coup d'envoi.
```
force(club) = 0,6 × pts_par_match_saison + 0,4 × pts_par_match_5_derniers
d = force(dom) − force(ext) + 0,30                 # avantage du terrain
p_nul = clamp(0,28 − 0,05 × |d|, 0,18, 0,30)
p_dom = (1 − p_nul) × 1 / (1 + e^(−1,5 × d))
p_ext = 1 − p_nul − p_dom
cote = clamp(round(1 / (p × 1,05), 2), 1,05, 15,00)
```
- Moins de 3 matchs joués par l'un des clubs : cotes par défaut 2,40 / 3,20 / 2,90.

## 7. API REST du backend

Base : `https://betfriends-api.<compte>.workers.dev`. JSON en entrée et en sortie. Authentification : `Authorization: Bearer <jeton>` sauf routes publiques. Erreurs : `{ "error": { "code": "...", "message": "..." } }` avec statut HTTP 400/401/403/404/409/423/429.

| Méthode & route | Rôle | Description |
|---|---|---|
| `POST /auth/login` | public | `{phone, password}` → `{token, user}`. Échecs comptés ; 5 échecs → `423` pendant 15 min. |
| `POST /auth/logout` | joueur | Révoque le jeton courant. |
| `POST /auth/reset-request` | public | `{phone}` → toujours `204` (ne révèle pas si le numéro existe). Max 3 demandes / 24 h / numéro. |
| `GET /sessions/{id}/matchdays/{n}` (match commencé) | membre | `others` : tous les membres de la session au coup d'envoi sauf moi, `{pseudo, home, away, points: {total, provisional} | null, x2}` — sans prono : `home`/`away` nuls ; points lus dans `match_points` (provisoires pendant le match). |
| `GET /me` | joueur | Profil, sessions, clubs suivis, `must_change_password`. Chaque session porte `left` (quittée) et `closed` (terminée). |
| `PATCH /me` | joueur | `{pseudo?, password?, current_password?}`. Le changement initial de mot de passe ne demande pas l'ancien si `must_change_password = 1`. |
| `PUT /me/favorites/{competition}` | joueur | `{team_id}` ou `null`. |
| `GET /me/stats` | joueur | Statistiques « tous pronos confondus » (toutes sessions, sans points) : `{predicted, finished, outcomeRate, exacts}` — `predicted` = nombre total de pronos, `finished` = pronos sur des matchs `FINISHED` avec score, `outcomeRate` = part de bonnes issues parmi eux (3 décimales), `exacts` = scores exacts. |
| `GET /join/{invite_code}` | public | `{id, name, competitionCode, stake}` : identifiant, nom de la session, compétition, enjeu (pour l'écran d'accueil du lien et la sélection de la session). |
| `GET /sessions/{id}` | membre | Paramètres, enjeu, état, X2 restants du parieur. |
| `GET /sessions/{id}/matchdays/{n}` | membre | Matchs de la journée + cotes + points potentiels + mon prono + mon X2 + (après verrouillage) pronos des autres + points. |
| `PUT /predictions/{match_id}` | joueur | `{home, away}` ; `DELETE` pour effacer. Vérifie que le joueur est membre d'une session couvrant ce match. |
| `PUT /sessions/{id}/x2/{match_id}` / `DELETE` | membre | Pose / retire un X2. |
| `GET /sessions/{id}/ranking?matchday=&live=` | membre | Classement général ou de journée. |
| `GET /sessions/{id}/stats/{user_id}` | membre | Statistiques d'un parieur (soi ou autre membre). Pour un autre membre, `x2.used` / `x2.left` ne comptent que les X2 posés sur des matchs déjà commencés (un X2 à venir n'est pas révélé). |
| `GET /competitions/{code}/matches?matchday=` | joueur | Calendrier / résultats (chaque match porte sa journée, `matchday`). |
| `GET /competitions/{code}/standings` | joueur | Classement du championnat. |
| `GET /teams/{id}` | joueur | Fiche club : résultats, calendrier, rang (les matchs `next` / `last` portent leur journée, `matchday`). |
| `GET /live` | joueur | Matchs en cours ou du jour pour mes sessions, avec mes points provisoires (appelé toutes les 60 s par le frontend pendant le direct ; réponse servie depuis D1, aucun appel externe). |
| `POST /admin/users` | admin | `{phone, password?, label?}` → crée (mot de passe généré si absent ; `label` = nom provisoire, 30 car. max). |
| `POST /admin/users/{id}/invite-sent` | admin | Note l'envoi de l'invitation (`invite_sent_at = now`), après copie ou partage du message. |
| `POST /admin/users/{id}/reset-password` | admin | Nouveau mot de passe provisoire (renvoyé une fois), révoque les jetons, clôt les demandes. |
| `PATCH /admin/users/{id}` | admin | Activer / désactiver (désactiver = `left_at = now` dans toutes ses sessions + révocation des jetons). Se désactiver soi-même → `409 self_deactivation`. |
| `GET /admin/users` | admin | Liste des comptes : `[{id, phone, pseudo, role, active, mustChangePassword, sessionCount}]` (`sessionCount` = sessions dont il est membre actif, `left_at` nul). Plus `sessions` (sessions en cours : `{id, name}`) et `canInvite` (mot de passe provisoire conservé et pas encore changé). |
| `GET /admin/users/{id}/invite` | admin | `{phone, password, sessions:[{name, competitionCode}]}` : le **même** mot de passe provisoire (déchiffré) pour renvoyer l'invitation. 409 `password_changed` si le joueur a choisi le sien, 409 `no_temp_password` s'il n'a pas été conservé. |
| `GET /admin/reset-requests` | admin | Demandes en attente. |
| `GET /admin/sessions` | admin | Liste des sessions : `[{id, name, competitionCode, season, startMatchday, endMatchday, stake, x2PerPlayer, status, memberCount, inviteCode}]` (`status` : `upcoming` / `running` / `closed` ; `memberCount` = membres actifs). |
| `GET /admin/sessions/{id}/members` | admin | Membres (partis compris) : `[{userId, phone, pseudo, joinedAt, leftAt, neverLoggedIn}]` (`neverLoggedIn` = `must_change_password = 1`). |
| `POST /admin/sessions` · `PATCH /admin/sessions/{id}` | admin | Création / modification (enjeu modifiable avant le début). Active la synchro de la compétition. |
| `POST /admin/sessions/{id}/close` | admin | Clôture manuelle (matchs reportés non joués = annulés pour la session). |
| `POST /admin/sessions/{id}/members` · `DELETE …/members/{user_id}` | admin | Ajout `{ user_id, initial_points? }` (compte existant et actif, sinon 404 / 409 `user_inactive`) — ou `{ phone }` (crée le compte au besoin) ; retrait = `left_at = now`. Réintégration d'un membre retiré : `joined_at = now`, `left_at = NULL`. |
| `DELETE /admin/sessions/{id}` | admin | Efface la session : `match_points`, `x2_uses`, `session_excluded_matches`, `session_members`, `sessions` (un seul lot). Comptes et pronos conservés. |
| `PATCH /admin/matches/{id}` | admin | `{homeScore?, awayScore?, status?, odds?: {home, draw, away}}` → `score_source = 'admin'` (score / statut) et/ou `odds_source = 'admin'` (cotes), puis recalcul (§5). Aucun de ces champs → `400 empty_patch`. |
| `GET /admin/teams/mapping` · `PATCH /admin/teams/{id}` | admin | Nom affiché (`display_name`, 30 car. max, vide → nom court) et correspondances SportAPI / Odds API. Les API publiques renvoient `shortName = COALESCE(display_name, short_name)`. |
| `PATCH /admin/sessions/{id}/members/{userId}` | admin | `{ initial_points }` : score de départ (nombre, ±100 000, arrondi au centième). |
| `DELETE /admin/teams/unmatched` | admin | Efface du `sync_log` les alertes « match non trouvé » / « club inconnu » (pastille clubs). |
| `GET /admin/sync-log?limit=` · `DELETE /admin/sync-log` | admin | Journal des synchros (50 par défaut, 200 max) ; DELETE le vide entièrement. |
| `POST /admin/sync/{job}` | admin | Lance une synchro à la main. |
| `GET /push/config` | public | `{ publicKey }` VAPID (null si rappels non configurés). |
| `POST /push/subscriptions` · `DELETE /push/subscriptions` | connecté | Abonne / désabonne cet appareil `{ endpoint, keys: { p256dh, auth } }` (un endpoint déjà connu est rattaché au joueur courant). |
| `POST /push/message` | endpoint | `{ endpoint }` → `{ title, body, path, tag }` : texte du rappel pour le propriétaire de l'appareil (404 si inconnu). |
| `GET /admin/export/{table}.csv` | admin | Export CSV. |
| `POST /admin/bootstrap` | public, à usage unique | Crée le premier admin si aucun utilisateur n'existe ; exige l'en-tête `X-Bootstrap-Secret` = secret `BOOTSTRAP_SECRET`. |

### 7.1 Connexion et première connexion

```mermaid
sequenceDiagram
    actor P as Parieur
    participant F as PWA
    participant W as Worker
    participant DB as D1
    P->>F: n° + mot de passe provisoire
    F->>W: POST /auth/login
    W->>DB: users (phone), vérif PBKDF2, compteur d'échecs
    W->>DB: INSERT auth_tokens (SHA-256 du jeton)
    W-->>F: { token, user.must_change_password = true }
    F->>F: localStorage.token = token
    P->>F: nouveau mot de passe + pseudo
    F->>W: PATCH /me (Bearer token)
    W->>DB: UPDATE users (hash, pseudo, must_change_password = 0)
    W-->>F: 200
    Note over F,W: Ouvertures suivantes : le jeton en mémoire suffit (expiration glissante 180 j)
```

- Tant que `must_change_password = 1`, seules `GET /me`, `PATCH /me` et `POST /auth/logout` sont permises ; toute autre route authentifiée (admin compris) renvoie `403` avec le code `must_change_password`.

### 7.2 Saisie d'un prono

```mermaid
sequenceDiagram
    actor P as Parieur
    participant F as PWA
    participant W as Worker
    participant DB as D1
    P->>F: saisit 2 – 1
    F->>W: PUT /predictions/{match_id} {home:2, away:1}
    W->>DB: match.kickoff_utc, appartenance à une session couvrant le match
    alt now >= kickoff_utc
        W-->>F: 409 verrouillé
    else
        W->>DB: UPSERT predictions
        W-->>F: 200 ✓ enregistré
    end
```

- CORS : origine autorisée = variable `ALLOWED_ORIGIN` (`https://<user>.github.io`), méthodes `GET, POST, PUT, PATCH, DELETE, OPTIONS`, en-têtes `Authorization, Content-Type`.

## 8. Tâches planifiées (Cron Triggers)

| Cron (UTC) | Tâche |
|---|---|
| `*/5 * * * *` | **Direct** : s'il existe un match non terminé, d'une compétition utilisée par une session non clôturée et dont le score n'a pas été corrigé par l'admin, avec `kickoff_utc ∈ [now − 2 h 30, now + 5 min]`, appel SportAPI `fixtures/date/{jour}` (et la veille si minuit est franchi), mise à jour scores/statuts, recalcul des points des matchs modifiés. Sinon : aucune requête externe. |
| `0 4 * * *` | **Référentiel** : pour chaque compétition active, football-data `matches` (saison entière) + `standings` ; contrôle des scores finaux (écart → `sync_log` + alerte dans l'admin) ; détection reports/horaires. |
| `30 4 * * *` | **Cotes** : The Odds API pour chaque compétition active ; puis cotes maison pour les matchs des 48 h sans cote API. |
| `0 * * * *` | **Classement + cotes avant créneau** : classement football-data des compétitions ayant eu un match terminé dans l'heure ; cotes API si un match commence dans l'heure suivante et que les dernières cotes ont plus de 6 h. **Rappels** (à partir de 12 h, heure de Paris) : journées pas commencées dont le 1er match est le lendemain (date de Paris) → un signal Web Push à chaque appareil des joueurs à qui il manque des pronos, pas encore prévenu pour cette journée ; 30 envois au plus par exécution (limite de 50 sous-requêtes), le reste part les heures suivantes jusqu'à minuit. 404/410 → abonnement supprimé. Journal `rappels` dans `sync_log` quand quelque chose est parti. |

```mermaid
sequenceDiagram
    participant C as Cron */5 min
    participant W as Worker
    participant DB as D1
    participant SA as SportAPI
    participant F as PWA (parieurs)
    C->>W: scheduled()
    W->>DB: matchs non terminés avec kickoff ∈ [now − 2h30, now + 5 min] ?
    alt aucun match en fenêtre
        W-->>C: fin (aucun appel externe)
    else matchs en cours
        W->>SA: GET /fixtures/date/{jour}
        SA-->>W: scores, statuts, minute
        W->>DB: UPDATE matches (via table de correspondance des clubs)
        W->>DB: recalcul match_points des matchs modifiés (SQL, batch)
    end
    loop toutes les 60 s tant que l'écran est visible
        F->>W: GET /live
        W->>DB: lecture (aucun appel externe)
        W-->>F: scores + points provisoires
    end
```

- ✅ Limite de **10 ms de CPU** par exécution (offre gratuite ; l'attente réseau et D1 ne comptent pas). Le gratuit étant une exigence, le découpage est prévu **dès le départ** :
  - synchro du référentiel : une compétition par exécution, matchs demandés par plage de dates (`dateFrom/dateTo` sur 14 jours glissants) sauf une synchro complète hebdomadaire découpée par journée (curseur stocké dans `sync_log`) ;
  - recalcul des points : agrégations faites **en SQL** dans D1 (comptages de rareté, sommes de classement), le Worker ne fait qu'écrire le résultat ; un match par lot ;
  - classements et stats calculés en SQL à la lecture.
  - À mesurer dès les premiers tests (`wrangler tail` affiche le CPU consommé). Le forfait Workers payant (5 $/mois) n'est **pas** une solution prévue.
- Correspondance de noms d'équipes : normalisation (minuscules, sans accents, suppression de `fc`, `sc`, `ac`, `as`, `olympique`, `stade`, `racing`, ponctuation) puis égalité ou inclusion ; non trouvée → `sync_log` + écran admin.

## 8bis. Rappels par notification (Web Push)

- **Envoi sans contenu** (RFC 8030 + VAPID RFC 8292) : `POST <endpoint>` avec `TTL: 43200`, `Content-Length: 0` et `Authorization: vapid t=<JWT ES256>, k=<clé publique>`. Rien n'est chiffré : une seule signature WebCrypto par service d'envoi (Google, Apple, Mozilla) et par exécution, ce qui tient dans les 10 ms de CPU gratuits (chiffrer un message par appareil, RFC 8291, ne tiendrait pas).
- **Texte du rappel** : le service worker réveillé (`public/push-sw.js`, chargé par `importScripts` dans le service worker Workbox) appelle `POST /push/message { endpoint }` ; l'adresse de l'API lui est transmise par le cache `bf-config` écrit par l'appli. Il affiche **toujours** une notification (texte générique si l'API est injoignable), sans quoi iOS retire l'autorisation. Le clic ouvre `#/pronos?matchday=N`.
- **Clés VAPID** : secrets `VAPID_PUBLIC_KEY` (point P-256 non compressé, base64url) et `VAPID_PRIVATE_KEY` (scalaire `d`, base64url), générés par `npm run vapid`. Sans eux, `GET /push/config` renvoie `publicKey: null` et la tâche n'envoie rien. `sub` du JWT : `<ALLOWED_ORIGIN>/betfriends/`.
- **Abonnement** : l'appli demande l'autorisation (geste du joueur), `pushManager.subscribe({ userVisibleOnly: true, applicationServerKey })`, puis `POST /push/subscriptions` ; à chaque démarrage connecté, l'abonnement existant est renvoyé (rattachement au joueur courant).

## 9. Sécurité

- Mots de passe : **PBKDF2-SHA-256** via WebCrypto, sel de 16 octets, ✅ **20 000 itérations** (compromis avec la limite CPU de 10 ms ; compensé par le blocage après 5 échecs). Nombre d'itérations stocké avec le haché (format `pbkdf2$20000$sel$haché`) pour pouvoir l'ajuster après mesure. Mot de passe utilisateur : 8 caractères minimum. Mot de passe provisoire généré : 8 caractères sans ambiguïté (pas de 0/O, 1/l/I).
- Jetons : 32 octets aléatoires (`crypto.getRandomValues`), base64url ; seul le SHA-256 est stocké.
- Comparaisons de hachés à temps constant.
- Toutes les requêtes SQL préparées (`.bind()`).
- Clés API et secrets uniquement en **secrets Wrangler** : `FOOTBALL_DATA_TOKEN`, `SPORTAPI_KEY`, `ODDS_API_KEY`, `BOOTSTRAP_SECRET`.
- Le frontend stocke le jeton dans `localStorage` (risque XSS accepté : pas de contenu HTML tiers rendu, pseudos et enjeu échappés).

## 10. Tests

- Vitest pour les fonctions pures : barème, rareté (cas limites 0/1/2 parieurs, 30 %, 20 %), X2, départage, cotes maison, normalisation téléphone et noms d'équipes, mapping des statuts.
- Tests d'API avec `@cloudflare/vitest-pool-workers` (D1 local) : connexion, verrouillage au coup d'envoi, appartenance aux sessions, droits admin.
- Fixtures JSON enregistrées pour les trois API externes (pas d'appel réseau en test).

## 11. Déploiement (pas à pas)

### 11.1 Comptes et clés (gratuits)
1. Compte **Cloudflare** (https://dash.cloudflare.com/sign-up).
2. Jeton **football-data.org** (https://www.football-data.org/client/register).
3. Clé **SportAPI** (https://sportapi.ai, offre Free).
4. Clé **The Odds API** (https://the-odds-api.com, offre Starter gratuite).
5. Dépôt GitHub `betfriends` avec GitHub Pages activé (source : GitHub Actions).

### 11.2 Backend
```powershell
cd backend
npm install
npx wrangler login
npx wrangler d1 create betfriends          # recopier database_id dans wrangler.toml
npx wrangler d1 migrations apply betfriends --remote
npx wrangler secret put FOOTBALL_DATA_TOKEN
npx wrangler secret put SPORTAPI_KEY
npx wrangler secret put ODDS_API_KEY
npx wrangler secret put BOOTSTRAP_SECRET
npm run vapid                              # clés des rappels : génère et enregistre les 2 secrets VAPID
npx wrangler deploy
```
`wrangler.toml` (extrait) :
```toml
name = "betfriends-api"
main = "src/index.ts"
compatibility_date = "2026-11-01"
[vars]
ALLOWED_ORIGIN = "https://<user>.github.io"
[[d1_databases]]
binding = "DB"
database_name = "betfriends"
database_id = "<id>"
[triggers]
crons = ["*/5 * * * *", "0 4 * * *", "30 4 * * *", "0 * * * *"]
```
Créer l'admin :
```powershell
curl -X POST https://betfriends-api.<compte>.workers.dev/admin/bootstrap -H "X-Bootstrap-Secret: <secret>" -H "Content-Type: application/json" -d '{"phone":"+336...","password":"..."}'
```
Puis, depuis l'admin : créer une session Ligue 1 (déclenche la première synchro), vérifier la correspondance des clubs.

### 11.3 Frontend
- `frontend/.env.production` : `VITE_API_URL=https://betfriends-api.<compte>.workers.dev` (pas un secret).
- `vite.config.ts` : `base: '/betfriends/'`.
- Workflow `.github/workflows/pages.yml` : sur push de `main` touchant `frontend/**` → `npm ci && npm run build` → `actions/upload-pages-artifact` (`frontend/dist`) → `actions/deploy-pages`.
- ✅ Backend : déploiement manuel `npx wrangler deploy` (optionnel : workflow avec `CLOUDFLARE_API_TOKEN` en secret GitHub).

### 11.4 Développement local
- `cd backend && npx wrangler dev` (D1 local, secrets dans `backend/.dev.vars`, non commité) ; `npx wrangler dev --test-scheduled` puis `curl "http://localhost:8787/__scheduled?cron=*/5+*+*+*+*"` pour tester une tâche planifiée.
- `cd frontend && npm run dev` avec `VITE_API_URL=http://localhost:8787`.

## 12. Limites des offres gratuites (à surveiller)

| Service | Limite | Usage estimé |
|---|---|---|
| Workers | 100 000 requêtes/jour, 10 ms CPU/exécution, 50 sous-requêtes/exécution (→ rappels envoyés sans contenu, 30 par exécution) | ~30 joueurs × appels `/live` toutes les 60 s pendant le direct : quelques milliers/jour |
| D1 | 5 M lignes lues/jour, 100 000 écrites/jour, 5 Go | Très faible |
| Cron Triggers | 5 par compte (offre gratuite) | 4 utilisés |
| football-data.org | 10 req/min | < 20/jour |
| SportAPI | 1 000/jour, 7 000/mois | ≤ 150/jour de match |
| The Odds API | 500 crédits/mois | ~40-60/mois par compétition active |

## Sources consultées

- Règles Mon Petit Prono (barème de rareté, X2) : https://ligue1.com/fr/articles/l1_article_5224-
- Tarifs Firebase (Phone Auth) : https://firebase.google.com/pricing · https://firebase.google.com/docs/auth/limits
- SportAPI : https://sportapi.ai/pricing · https://sportapi.ai/docs · https://sportapi.ai/terms
- football-data.org : https://www.football-data.org/pricing · https://docs.football-data.org/general/v4/index.html
