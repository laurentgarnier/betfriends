# BetFriends — Spécifications fonctionnelles

> Ce document décrit **ce que fait l'application**, indépendamment de toute interface.
> Chaque fonctionnalité doit pouvoir être exercée via l'API backend seule (sans frontend).
>
> Légende : ✅ décidé (validé le 23/11/2026) · ❓ question ouverte

---

## 0. Contexte et objectifs

- ✅ Application de pronostics sportifs **entre amis, sans argent en jeu**.
- ✅ Compétition de départ : **Ligue 1** (France), 18 clubs, 34 journées de 9 matchs.
- ✅ **Multi-compétitions** : chaque session porte sur une compétition ; plusieurs sessions peuvent porter sur des compétitions différentes ou sur la même.
- ✅ **Championnats uniquement** (compétitions à journées numérotées) : Ligue 1, Premier League, Liga, Serie A, Bundesliga, Eredivisie, Primeira Liga, Championship, Brasileirão (offre gratuite de la source de données).
- ✅ Les **coupes** (Ligue des champions, Coupe du monde, Euro) sont **hors périmètre** de la première version ; évolution possible ensuite (sessions par phases, X2 par tour, score après prolongation).
- ✅ Volume cible : **~30 joueurs** par groupe, plusieurs groupes d'amis.
- ✅ Mécanique de jeu **inspirée de Mon Petit Prono**, en version plus limitée (ligues privées uniquement).
- ✅ L'application a sa **propre identité** (nom, logo, couleurs) : on reprend la mécanique de Mon Petit Prono, pas sa marque ni son apparence. Logo à créer (voir frontend §8).
- ✅ L'application sert aussi de **référence** pour les joueurs sur les compétitions de leurs sessions : calendrier, résultats, classement, scores en direct, focus sur son club.
- ✅ **Hors périmètre (non-objectifs), on ne les fait pas** : challenges publics, chat, gains/lots, pronostics « favoris » de saison (champion, meilleur buteur), direct détaillé (buteurs, événements), coupes.

## 1. Acteurs

| Acteur | Description |
|---|---|
| ✅ Administrateur | **Unique** (super-admin). Crée et paramètre toutes les sessions, crée tous les parieurs, gère tous les mots de passe. Il peut aussi jouer comme parieur. |
| ✅ Parieur | Joueur invité dans une ou plusieurs sessions ; pronostique les scores. |
| ✅ Système | Tâches automatiques : import du calendrier, des résultats, des cotes ; calcul des points et des classements. |

## 2. Sessions de paris (groupes)

- ✅ L'administrateur crée une session de paris. Une session = **un groupe d'amis** qui joue sur **une compétition** pendant **une période**.
- ✅ Paramètres : **nom**, **compétition**, **journée de début**, **journée de fin** et **enjeu**.
- ✅ **Enjeu** : texte libre décrivant ce qui est en jeu, sans argent (ex. « le dernier paie l'apéro », « le premier choisit le resto »). Il est visible par tous les parieurs de la session.
- ✅ L'enjeu est modifiable par l'admin tant que la session n'a pas commencé.
- ✅ À la création, le système génère un **lien d'invitation** propre à la session, que l'administrateur partage.
- ✅ **Plusieurs sessions** peuvent exister en même temps, sur des compétitions différentes ou identiques.
- ✅ Un parieur peut appartenir à **plusieurs sessions** (plusieurs groupes d'amis).
- ✅ Un parieur est un compte unique (un numéro de téléphone = un compte), rattaché à des sessions. Ajouter à une session un numéro déjà connu le rattache simplement, sans nouveau mot de passe.
- ✅ **Un seul pronostic par match et par parieur**, valable dans toutes ses sessions qui contiennent ce match (comme les ligues de Mon Petit Prono). Les points de rareté, eux, sont calculés au sein de chaque session.
- ✅ Paramètre supplémentaire : **nombre de bonus X2** par parieur pour la session (voir §7.3).
- ✅ Cycle de vie : *à venir* (avant la journée de début) → *en cours* → *terminée*. Une session terminée reste consultable (classement final, stats).
- ✅ Une session est *terminée* quand tous les matchs de ses journées sont terminés, annulés ou attribués. Un match reporté joué plus tard compte toujours (y compris après la dernière journée). L'admin peut **clôturer** une session manuellement : les matchs reportés pas encore joués sont alors traités comme annulés pour cette session.
- ✅ Le classement d'une journée est *définitif* quand tous ses matchs non reportés sont terminés ; un match reporté joué plus tard met à jour ce classement de journée et le classement général.
- ✅ L'administrateur peut **effacer** une session (après un avertissement) pour faire du ménage : classement, points, X2 et membres disparaissent ; les comptes et les pronos restent.
- ✅ Seul l'administrateur crée les sessions (nombre de sessions attendu très limité). Pas d'organisateur par groupe pour l'instant.
- ✅ Évolution possible : désigner un organisateur par session qui gère les invitations et mots de passe de son groupe.

## 3. Parieurs, authentification et accès

### 3.1 Création d'un parieur
- ✅ L'administrateur crée un parieur à partir de son **numéro de téléphone**.
- ✅ À la création, l'administrateur **affecte un mot de passe initial** au parieur.
- ✅ Les comptes se gèrent à un seul endroit (« Tous les parieurs ») : création, invitation, réinitialisation du mot de passe, désactivation. L'admin **affecte** ensuite les comptes aux sessions (avec un score de départ facultatif) ; une fois connecté, le joueur voit ses sessions.
- ✅ L'administrateur transmet au parieur le **lien de l'appli + son mot de passe provisoire + ses sessions** (par ses propres moyens : SMS, WhatsApp…). Il peut renvoyer ce message, avec **le même mot de passe provisoire**, tant que le joueur ne l'a pas changé ; après une réinitialisation, le nouveau mot de passe provisoire peut à son tour être renvoyé.
- ✅ L'administrateur peut fixer le **score de départ** de chaque membre d'une session, pour reprendre le score d'un autre site. Il s'ajoute au total du classement général (et donc au rang, à l'évolution, à la lanterne rouge et aux stats), pas aux classements par journée.
- ✅ Le lien d'invitation d'une session ne suffit pas à y entrer : seuls les numéros ajoutés par l'administrateur à cette session y ont accès.
- ✅ Le mot de passe initial peut être généré automatiquement par le système (8 caractères lisibles, sans 0/O ni 1/l/I) ; l'admin peut le remplacer.
- ✅ Le numéro de téléphone est normalisé (format international, ex. `+33612345678`) et unique.

### 3.2 Connexion
- ✅ Le parieur se connecte avec **numéro de téléphone + mot de passe**.
- ✅ À la **première connexion**, le parieur doit **changer son mot de passe** et choisir son **pseudo** (affiché dans les classements).
- ✅ Une fois connecté, le parieur **n'a pas à se reconnecter** sur cet appareil tant qu'il ne se déconnecte pas.
- ✅ Le parieur peut se déconnecter, et modifier son pseudo et son mot de passe à tout moment.
- ✅ Après plusieurs échecs de connexion consécutifs (ex. 5), le compte est temporairement bloqué (ex. 15 min).
- ✅ Pas de vérification par code SMS : aucune solution gratuite n'existe (voir specs techniques §4).

### 3.3 Réinitialisation du mot de passe
- ✅ Le parieur peut **demander une réinitialisation** depuis la connexion, en donnant son numéro.
- ✅ La demande est enregistrée et **signalée à l'administrateur** (le système n'a aucun moyen d'envoyer lui-même un SMS ou un e-mail gratuitement).
- ✅ L'administrateur peut **réinitialiser le mot de passe** d'un parieur, sur demande ou de sa propre initiative.
- ✅ La réinitialisation produit un nouveau mot de passe provisoire ; le parieur devra le changer à sa prochaine connexion. Toutes ses connexions existantes sont fermées.

## 4. Calendrier et matchs

- ✅ Le système connaît le calendrier des compétitions utilisées : journées, matchs, dates/heures, scores finaux.
- ✅ Le parieur voit la liste des matchs de la **prochaine journée** de chacune de ses sessions en cours.
- ✅ À la fin de la session, le classement final est mis en avant avec le rappel de l'enjeu (qui a gagné, qui paie l'apéro).
- ✅ Le parieur peut aussi consulter les journées passées de la session (ses pronos, les résultats, ses points) et les journées à venir.

### 4.1 Scores en direct
- ✅ Pendant les matchs, les **scores en direct** sont rafraîchis automatiquement, **toutes les 5 minutes** au plus.
- ✅ Le statut du match est connu : à venir, en cours (avec la minute ou « mi-temps »), terminé, reporté, annulé.
- ✅ Pendant le direct, le parieur voit si son prono est actuellement **gagnant** et les points **provisoires** qu'il rapporterait ; un **classement provisoire** (« live ») de la session est calculé.
- ✅ Les points deviennent **définitifs** à la fin du match (statut terminé).
- ✅ Le système suit les matchs reportés : un match reporté reste rattaché à sa journée et se joue à sa nouvelle date.

## 4bis. Référentiel compétitions (consultation)

Accessible à tout parieur connecté, indépendamment des pronostics, pour chaque compétition d'une de ses sessions (Ligue 1 au départ).

- ✅ **Calendrier** complet de la saison, par journée (dates, heures, affiches).
- ✅ **Résultats** de chaque journée (scores finaux).
- ✅ **Classement** de la compétition (rang, points, joués, G/N/P, buts pour/contre, différence, forme sur les derniers matchs).
- ✅ **Club suivi** : le parieur peut choisir un club favori (facultatif, modifiable).
- ✅ Un club suivi par compétition au plus (ex. un club de Ligue 1 et un club de Premier League).
- ✅ Pour le club suivi : **ses résultats** et **son calendrier** (matchs à venir).
- ✅ Le club suivi est mis en avant dans les autres vues (classement, journées, matchs à pronostiquer).
- ✅ Fiche club consultable pour n'importe quel club (résultats, calendrier, position au classement), pas seulement le club suivi.
- ✅ Données rafraîchies automatiquement (voir specs techniques), scores en direct compris (§4.1).

## 5. Pronostics

- ✅ Le parieur pronostique le **score exact** de chaque match.
- ✅ Par défaut, aucun score n'est saisi ; un match sans pronostic est **non joué** et rapporte **0 point**.
- ✅ Un pronostic est modifiable jusqu'au **coup d'envoi du match** ; il est ensuite verrouillé (comme Mon Petit Prono).
- ✅ Les pronostics des autres parieurs sur un match ne sont visibles qu'après son verrouillage.
- ✅ Le score retenu est celui du **temps réglementaire** (90 min + arrêts de jeu).
- ✅ Match annulé ou non joué : aucun point attribué à personne pour ce match.

## 6. Cotes

- ✅ Chaque issue d'un match (victoire domicile / nul / victoire extérieur) a une cote, connue **avant** le match.
- ✅ La cote est **figée** au moment du verrouillage du match : c'est elle qui sert au calcul des points.
- ✅ Source : **API de cotes externe**, avec **calcul maison en secours** si l'API ne fournit pas de cote pour un match (panne, quota, match absent).
- ✅ L'administrateur peut choisir le **nom affiché** de chaque club (ex. « OL » pour l'Olympique Lyonnais) ; il remplace le nom court officiel partout dans l'appli.
- ✅ La cote maison s'appuie sur le classement, la forme récente et l'avantage du terrain ; sa provenance (API / maison / saisie admin) est conservée pour chaque match.
- ✅ Les cotes sont visibles par les parieurs dès qu'elles sont connues, avec les points potentiels de chaque issue.

## 7. Barème et points

### 7.1 Bon résultat (1N2)
- ✅ Trouver la bonne issue (1, N ou 2) rapporte les **points de la cote** de cette issue : `points = arrondi(cote × 10)`. Exemple : victoire de l'outsider à 4,50 → 45 pts ; victoire du favori à 1,40 → 14 pts.
- ✅ Mauvaise issue → 0 point (bonus compris).

### 7.2 Bonus score exact (rareté)
- ✅ Si le score exact est trouvé, un bonus s'ajoute, selon la **part des parieurs de la session ayant le score exact parmi ceux ayant la bonne issue** :

| Rareté | Part | Bonus |
|---|---|---|
| Exact | > 30 % | +20 |
| Rare | 20 à 30 % | +30 |
| Très rare | < 20 % (au moins 2 parieurs) | +50 |
| Unique | seul parieur à l'avoir trouvé | +70 |

- ✅ Adaptation à ~30 joueurs : le barème de Mon Petit Prono a des paliers à 0,5 % et 5 % qui n'ont pas de sens à 30 ; on les remplace par « seul à l'avoir trouvé ».
- ✅ La rareté se calcule sur tous les parieurs de la session qui étaient membres au coup d'envoi et avaient un prono, y compris ceux retirés depuis (voir §9) : un départ ne modifie jamais les points passés des autres.

### 7.3 Bonus X2
- ✅ Chaque parieur dispose d'un nombre limité de **bonus X2** par session (paramétré par l'admin, ex. 3).
- ✅ Les X2 sont propres à chaque session : un X2 posé sur un prono ne vaut que dans la session choisie (le parieur peut poser un X2 sur le même match dans plusieurs sessions s'il lui en reste).
- ✅ Un X2 se pose sur un pronostic avant le verrouillage du match. Si l'issue est bonne, tous les points du match (cote + rareté) sont doublés. Si elle est fausse, le X2 est consommé quand même.
- ✅ Un seul X2 par journée.
- ✅ Un X2 ne peut être posé que sur un match pronostiqué ; effacer le prono retire le X2.
- ✅ Match annulé ou attribué sur tapis vert : le X2 est **rendu** au parieur.

## 8. Classements

- ✅ Un classement des parieurs existe (affiché avec le pseudo).
- ✅ **Classement général de la session** (cumul des points) et **classement de chaque journée**.
- ✅ Départage des ex æquo : nombre de scores exacts, puis nombre de bonnes issues.
- ✅ Le classement est recalculé dès qu'un résultat de match est connu ; un classement provisoire est affiché pendant les matchs (§4.1).
- ✅ Chaque session a ses propres classements ; un parieur dans plusieurs sessions a un rang dans chacune.

## 8ter. Rappels

- ✅ Un parieur peut recevoir une **notification de rappel la veille du 1er match d'une journée, à 12 h** (heure de Paris), **seulement s'il lui manque au moins un prono** sur cette journée (« La journée 14 commence demain à 20h45 : il te manque 5 pronos. »). Toucher la notification ouvre l'écran Pronos sur la journée.
- ✅ Le parieur active ou coupe les rappels lui-même (Profil → Rappels) ; ils sont aussi proposés une fois à la première ouverture de l'appli installée. Le navigateur demande son accord : on ne peut pas les activer à sa place.
- ✅ Sur iPhone, les rappels ne fonctionnent que dans l'appli installée sur l'écran d'accueil (iOS 16.4 ou plus récent).
- ✅ Une journée commune à plusieurs sessions ne donne qu'un seul rappel.

## 8bis. Statistiques personnelles

- ✅ Chaque parieur dispose de **ses propres statistiques**.
- ✅ Contenu proposé (par session, par journée, et tous pronos confondus) :
  - points totaux, rang actuel et **évolution du rang** journée après journée ;
  - nombre de pronos joués / matchs proposés (taux de participation) ;
  - **taux de bonnes issues** et **nombre de scores exacts** (avec répartition par rareté) ;
  - meilleure journée, plus belle « perf » (prono le plus rentable) ;
  - bonus X2 utilisés / restants et points rapportés par les X2 ;
  - réussite **par club** (sur quels clubs il pronostique le mieux / le moins bien), et sur les matchs de son club suivi ;
  - tendance de pronostic : part de 1 / N / 2 joués vs réels.
- ✅ Un parieur peut consulter les statistiques d'un autre parieur de sa session (lecture seule).

## 9. Administration

- ✅ Création / paramétrage de session (nom, compétition, journées de début et de fin, nombre de X2).
- ✅ Création des parieurs (n° de téléphone + mot de passe initial) ; le lien d'invitation est celui de la session (généré à sa création).
- ✅ Ajout / retrait d'un parieur existant dans une session.
- ✅ Clôture manuelle d'une session (voir §2).
- ✅ Réinitialisation du mot de passe d'un parieur.
- ✅ Liste des demandes de réinitialisation en attente.
- ✅ Correction manuelle d'un résultat de match ou d'une cote en cas d'erreur de la source externe (recalcul automatique des points).
- ✅ Retrait d'un parieur d'une session : il ne marque plus de points sur les matchs dont le coup d'envoi est postérieur au retrait ; ses points passés restent et il reste dans les classements (marqué « parti »).
- ✅ Réintégration d'un parieur retiré : sa période d'appartenance recommence à la réintégration (une seule période est mémorisée). Ses pronos sur les matchs dont le coup d'envoi précède la réintégration (pendant son absence, ou avant sa première période) ne comptent pas, y compris lors d'un recalcul ultérieur. Les points déjà calculés de sa première période restent tant que le match concerné n'est pas recalculé (une correction admin d'un tel match les retire).
- ✅ Désactivation d'un compte : il ne peut plus se connecter ; équivaut à un retrait de toutes ses sessions à cette date.
