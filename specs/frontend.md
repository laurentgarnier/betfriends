# BetFriends — Frontend & UX

> Ce document décrit **comment le fonctionnel est rendu** à l'utilisateur (écrans, parcours, interactions).
> Il s'appuie sur `specs-fonctionnelles.md` ; aucune règle métier ne doit vivre uniquement ici.
>
> Légende : ✅ décidé (validé le 23/11/2026) · ❓ question ouverte

---

## 1. Principes

- ✅ Application **PWA** (installable sur l'écran d'accueil du téléphone).
- ✅ Conçue d'abord pour le **mobile** (usage principal : saisir ses pronos sur son téléphone) ; utilisable sur ordinateur (colonne centrale de 480 px max).
- ✅ Identité visuelle propre (pas de reprise du nom, du logo ni de l'apparence de Mon Petit Prono).
- ✅ **Thème clair et thème sombre**, qui suivent automatiquement le réglage du téléphone / ordinateur (`prefers-color-scheme`), sans réglage dans l'application.
- ✅ Heures affichées en heure de Paris, format « sam. 29/11 · 21:00 ».
- ✅ Hors ligne : le service worker met en cache l'application et les dernières données consultées ; la saisie de pronos exige d'être en ligne (message explicite sinon).
- ✅ Invitation à installer l'application (« Ajouter à l'écran d'accueil ») après la première connexion, avec les instructions iPhone (Partager → Sur l'écran d'accueil).

## 2. Navigation

✅ Barre d'onglets fixée en bas d'écran, toujours visible (5 onglets, + un 6ᵉ « Admin » en dernier pour l'admin) + en-tête **à plat** (sans bande de couleur) avec le **sélecteur de session** (▾ masqué si une seule session) et l'accès au profil par un avatar rond aux initiales du pseudo (deux premières lettres, en majuscules).

```
┌───────────────────────────────┐
│ Ligue 1                       │   ← compétition, petit et grisé
│ Les potes ▾               (ZI)│   ← session en gras (▾ orange), avatar → profil
├───────────────────────────────┤
│                               │
│          contenu              │
│                               │
├──────┬──────┬──────┬──────┬───┤
│Pronos│Classt│ Stats│Ligue │Club│
│  ⚽  │  🏆  │  📊  │  📅  │ ⭐ │
└──────┴──────┴──────┴──────┴───┘
```
- ✅ L'administration est accessible par l'onglet **Admin** (⚙️, en dernier, visible par l'admin seulement, pastille rouge = demandes de mot de passe en attente). La barre d'onglets reste affichée sur les écrans admin (onglet Admin actif) pour revenir d'un geste aux pronos.

## 3. Parcours parieur

1. Ouvre le lien d'invitation (`…/#/join/<code>`) → écran d'accueil de la session (nom, compétition, enjeu) → bouton « Se connecter ».
2. Connexion : n° de téléphone + mot de passe reçu de l'admin.
3. Première connexion : choisit un nouveau mot de passe, puis son pseudo, puis (facultatif) son club suivi.
4. Arrive sur **Pronos**.
5. Les fois suivantes : l'application s'ouvre directement sur **Pronos** (connexion mémorisée).
6. Mot de passe oublié : lien sur l'écran de connexion → saisit son n° → message « Ta demande a été transmise à l'administrateur, il te communiquera un nouveau mot de passe ».

- ✅ iPhone en mode application : aucun champ de saisie sous 16 px (sinon iOS zoome au focus et le zoom persiste, la page débordant en largeur) ; viewport `maximum-scale=1, viewport-fit=cover` ; pas de défilement horizontal (`overflow-x: clip` sur `#app`).

## 4. Parcours administrateur

1. Crée une session (nom, compétition, journée de début / de fin, nombre de X2, enjeu).
2. Ajoute des parieurs par n° de téléphone (nouveau compte ou compte existant) ; le mot de passe provisoire est affiché une seule fois.
3. Bouton « Copier le message d'invitation » : texte prêt à coller dans un SMS/WhatsApp, par ex. :
   « Rejoins "Les potes" sur BetFriends : <lien>. Connecte-toi avec ton numéro et le mot de passe : K7PX3MQA. Enjeu : le dernier paie l'apéro 🍻 »
4. Voit les demandes de réinitialisation (pastille sur l'onglet Admin) et réinitialise en un clic (même bouton de copie du message).
5. Corrige un score / une cote, choisit le nom affiché des clubs et vérifie leur correspondance, consulte le journal des synchros (qu'il peut vider une fois tout en ordre).
6. Le détail des écrans est en §5.7.

## 5. Écrans

### 5.1 Pronos

✅ **Direction retenue : liste compacte, tout le match sur une ligne** (maquette « Noir & orange sport » validée), de façon à voir presque toute la journée sans défiler.

```
  ╭─────────────────────────────────────────────────╮
  │ ‹      Journée 14 · 6/9 pronos     (X2 2/3)   › │   ← carte arrondie, pastille or
  ╰─────────────────────────────────────────────────╯
  VENDREDI 28 NOVEMBRE
  ╭─────────────────────────────────────────────────╮
  │     ⭐ Lens (5) [écu] [2] – [1] [écu] Lille (9)    │   ← ligne 1
  │ 20:45  ▐1 · 21 pts▌  N · 33 pts  2 · 34 pts  (X2)│   ← ligne 2 : cotes sous les cases, X2 au bout
  ├─────────────────────────────────────────────────┤
  │        Rennes [écu] [–] – [–] [écu] Monaco      │
  │ 21:00  1 · 27 pts  N · 35 pts  2 · 25 pts (┆X2┆)│   ← X2 disponible (pointillés)
  ╰─────────────────────────────────────────────────╯
  SAMEDI 29 NOVEMBRE
  ╭─────────────────────────────────────────────────╮
  │          PSG [écu]   2 – 0   [écu] Nantes       │   ← score réel en gras (rouge en direct)
  │ (63')   🔒 Ton prono 1-0 · +17 pts provisoires  │
  │            voir les pronos des autres           │
  ├─────────────────────────────────────────────────┤
  │          Lyon [écu]  1 – 1   [écu] Marseille    │
  │ Terminé 🔒 Ton prono 1-0 · +0 pts               │
  ╰─────────────────────────────────────────────────╯
```
- **Ligne 1** : `Domicile [écu] [score] – [score] [écu] Extérieur`. Le nom du club qui reçoit est aligné à droite contre son écusson, celui du visiteur à gauche après le sien (nom affiché choisi par l'admin, sinon nom court, à défaut le nom complet, tronqué par « … » s'il est trop long), suivi en petit et en gris de son **rang au classement entre parenthèses**, ex. « OL (3) » (rien si le classement n'est pas connu) ; le bloc des scores est centré. Sous chaque nom, en petit : les pastilles de forme du club (5 derniers matchs, V vert / N gris / D rouge, la plus récente à droite), lues dans le classement de la compétition ; rien si la forme n'est pas connue.
- **Joker X2** en pastille entière **au bout de la ligne 2**, juste après les cotes qu'il double (la ligne 1 garde ainsi toute sa largeur pour les noms), jamais rognée : pastille or « X2 » quand il est posé (toucher pour le retirer) ; pastille « X2 » en pointillés quand il est disponible (toucher pour le poser) ; emplacement invisible de même largeur sinon (verrouillé sans joker, ou joker déjà posé ailleurs), pour garder l'alignement.
- Match non verrouillé : deux cases de score 30×30 aux coins arrondis (vides : fond gris clair et « – » ; remplies : fond orange pâle).
- Match verrouillé : le score réel en gras à la place des cases (rouge en direct), « – » tant qu'il n'y a pas de score.
- **Ligne 2**, sous les scores : à gauche (≈ 44 px) l'heure du coup d'envoi `HH:MM`, ou la pastille rouge du direct avec la minute, ou « Terminé » (grisé) ; puis
  - match non verrouillé : trois cases égales `1 · 21 pts`, `N · 33 pts`, `2 · 34 pts` (cotes en points, « – » si inconnues) ; l'issue de mon prono enregistré s'allume (fond orange pâle, gras) ;
  - match verrouillé : une ligne centrée « 🔒 Ton prono 2-0 · +34 pts » (+ « provisoires » tant que le match n'est pas terminé, « pas de prono » sinon) et le lien « voir les pronos des autres ».
- Compteur « x/9 pronos » dans la barre de journée pour repérer les oublis ; pastille or « X2 restants/total ».
- Club suivi : ligne sur fond jaune pâle + ⭐ devant le club qui reçoit.
- Sous la ligne 2 : « compte aussi pour : … » et les messages d'état (« ✓ enregistré », erreurs).

Rappel des règles d'interaction :
- Saisie par deux champs numériques (clavier numérique), enregistrement automatique à la sortie de la ligne (pas de bouton « Valider » global), confirmation discrète « ✓ enregistré ».
- **Saut automatique** : dès qu'un chiffre est tapé dans une case vide (ou sélectionnée), le curseur passe à la case suivante — extérieur, puis domicile du match ouvert suivant, ce qui enregistre la ligne quittée. Pour un score à deux chiffres, on revient sur la case : le second chiffre ne fait pas sauter. Sur la dernière case de la page, le clavier se ferme et le prono s'enregistre.
- Un match sans saisie affiche des champs vides « – » : rappel « non joué = 0 point ».
- Un seul X2 par journée et par session : une fois posé, les autres emplacements de la journée disparaissent.
- Après verrouillage : 🔒, score en direct ou final, points obtenus, et lien « voir les pronos des autres ».
- Le club suivi est surligné (fond coloré léger).
- ✅ L'écran affiche la **session sélectionnée** dans l'en-tête (sa compétition, sa prochaine journée, ses X2). Un prono saisi ici vaut aussi pour les autres sessions du parieur qui contiennent le même match (mention « compte aussi pour : Les collègues »).

### 5.2 Classement

✅ **Direction retenue : podium**, avec la **lanterne rouge en tête** (c'est l'enjeu).

```
  [ Général | Journée 14 | ● Live ]
  ┌─────────────────────────────────────┐
  │ 🏮 LANTERNE ROUGE · PAIE L'APÉRO     │  ← bandeau rouge, texte = enjeu de la session
  │ Fred — 288 pts                      │
  │ à 13 pts de Nico (28e) · 20 j. à jouer│
  └─────────────────────────────────────┘
        La Pioche   Toto   Juju           ← podium 2 / 1 / 3
          598       612    587
  4  ▼1  Max            571
  5  ▲3  Moi (Lolo)     563               ← ma ligne en évidence (accent doux)
  …
  29  =  Fred 🏮        288               ← dernier en rouge
```
- Ordre : bandeau lanterne rouge → podium → reste du classement. La liste s'ouvre centrée sur ma ligne.
- Ligne : rang, évolution (▲2 / ▼1 / =), pseudo, points ; parieur parti affiché grisé avec la mention « parti » (il n'est pas compté comme lanterne rouge).
- Onglets « Général » / « Journée N » / « ● Live » (classement provisoire pendant les matchs, mention « provisoire »).
- ✅ L'enjeu étant libre, le bandeau affiche le texte de l'enjeu ; s'il vise le premier (« le premier choisit le resto »), le podium porte le message et le bandeau rouge reste pour la lanterne rouge.
- Toucher un pseudo → ses stats.

### 5.3 Mes stats
- Cartes : points / rang, % bonnes issues, scores exacts (par rareté), participation, X2 (utilisés, points rapportés), meilleure journée, plus belle perf.
- Courbe d'évolution du rang par journée.
- Tableau de réussite par club ; répartition 1/N/2 jouée vs réelle.

### 5.4 Compétition (Ligue 1)

Deux sous-onglets : **Journées** et **Classement**.

#### Journées
✅ Affichage **tableau**, une ligne par match, clubs face à face :
```
  ‹            Journée 13             ›
        PSG [écu] [3] – [1] [écu] Lille
  ⭐ Marseille [écu] [1] – [1] [écu] Lens          ← club suivi surligné
        Lyon [écu] [2] – [2] [écu] Rennes   71'   ← direct : score en rouge + minute
       Brest [écu]  dim. 23/11  [écu] Nice        ← pas de score : date et heure
                       17:15
     Auxerre [écu]   REPORTÉ   [écu] Lorient
```
- `[blason] Équipe 1 [score] – [score] Équipe 2 [blason]` ; club qui reçoit à gauche.
- Pas de score (match à venir) : la zone de score est remplacée par **la date et l'heure**.
- Vainqueur en gras, perdant grisé ; match en direct : liseré rouge, scores en rouge et minute sous le score ; match reporté : « REPORTÉ ».
- Navigation ◂ ▸ entre journées ; ouverture sur la journée en cours.
- Toucher un club → fiche club.

#### Classement
✅ **Les 18 clubs affichés en entier** (pas de coupure « … »), colonnes dans l'ordre : **# · Club · Pts · J · Diff · Forme**.
- Forme : 5 pastilles V / N / D (vert / gris / rouge), la plus récente à droite.
- Liseré de couleur à gauche pour les zones : Ligue des champions (bleu), autres coupes d'Europe (orange), relégation (rouge).
- Club suivi surligné en jaune pâle + ⭐.
- Toucher une ligne → fiche club.

### 5.5 Mon club / fiche club
✅ Maquette validée.
- En-tête aux couleurs du club : écusson, nom, rang, points, forme.
- Carte « Prochain match » : adversaire, date, **mon prono et mon X2** s'il y en a, bouton « Modifier mon prono » (ouvre l'écran Pronos sur ce match).
- Derniers résultats (pastille V / N / D, lieu « vs » / « à », score) puis matchs à venir (date, journée, heure ou « horaire à venir »).
- Si aucun club suivi : invitation à en choisir un.
- La même fiche s'ouvre pour n'importe quel club depuis le classement ou les journées.

### 5.6 Profil
✅ Maquette validée. Liste groupée :
- **Mon compte** : pseudo, mot de passe (modifiables).
- **Mes clubs suivis** : un par compétition.
- **Mes sessions** : nom, compétition, période, mon rang ; toucher → sélectionne la session.
- Bouton « Se déconnecter ».

### 5.7 Admin
✅ Maquettes validées. En-tête **gris foncé** (au lieu du vert) pour signaler qu'on est dans l'administration.

**Accueil admin**
- En haut, ce qui demande une action : bandeau rouge « N demandes de nouveau mot de passe » → liste des demandes.
- Sessions : carte par session (nom, état *en cours / à venir / terminée*, compétition, période, nombre de parieurs, X2, enjeu) ; bouton « + Nouvelle session ».
- Outils : tous les parieurs, corriger un score / une cote, noms et correspondance des clubs (pastille si un club n'est pas reconnu), synchros (état de la dernière), export CSV.

**Clubs** : pour chaque club, **nom affiché** (ex. « OL » pour l'Olympique Lyonnais ; vide = nom court officiel, rappelé en indication), nom SportAPI et nom The Odds API (vides = correspondance automatique). En haut, les noms non reconnus par les synchros (direct, cotes) avec un bouton « Tout est OK, effacer ces alertes » qui fait disparaître la pastille.

**Synchronisations** : lancement manuel par tâche, journal des 50 dernières exécutions avec un lien « Vider le journal » (après confirmation ; efface aussi la pastille des clubs), export CSV.

**Nouvelle session** (un seul écran)
- Nom, compétition (liste des championnats), journée de début, journée de fin, enjeu (texte libre), jokers X2 par parieur (boutons − / +).
- Sous les journées, traduction en dates réelles : « Du ven. 28/11/2026 au sam. 22/05/2027 · 21 journées · 189 matchs ».
- Bouton « Créer la session », puis accès aux parieurs de la session.

**Parieurs d'une session**
- Bouton « Copier le lien d'invitation » en haut.
- Liste des parieurs : pseudo (ou « — » + étiquette « jamais connecté »), numéro masqué partiellement, menu ⋯ (renvoyer l'invitation, score de départ, réinitialiser le mot de passe, retirer de la session). Étiquette « départ N pts » sur la carte quand un score de départ est saisi.
- **Score de départ** : volet avec un champ « Points » (virgule ou point acceptés, vide = 0) pour reprendre le score d'un autre site.
- **Renvoyer l'invitation** : les mots de passe n'étant stockés que hachés, celui d'origine ne peut pas être relu. Parieur *jamais connecté* → un nouveau mot de passe provisoire est généré et le volet affiche le message « lien + mot de passe » à copier/partager. Parieur ayant déjà choisi son mot de passe → message avec le lien seul (« connecte-toi avec ton mot de passe habituel »), son mot de passe n'est pas touché.
- Bouton « + Ajouter un parieur » : saisie du numéro (compte créé ou compte existant rattaché).
- **Volet de confirmation** après ajout ou réinitialisation : mot de passe provisoire en gros (affiché une seule fois), message d'invitation complet (lien, identifiant, mot de passe, enjeu), boutons « Copier le message » et « Partager » (menu de partage du téléphone : SMS, WhatsApp…). Pour un compte existant rattaché, le message ne contient pas de mot de passe.

## 6. Rafraîchissement

- Pendant qu'un match de mes sessions est en cours et que l'écran est visible : appel `GET /live` toutes les **60 s** (les données côté serveur changent au plus toutes les 5 min) ; arrêt quand l'application passe en arrière-plan.
- Sinon : données rechargées à l'ouverture de l'écran et par « tirer pour rafraîchir ».

## 7. Charte visuelle

- ✅ **Pas de vert** dans le thème (exception : pastilles de victoire, voir plus bas). Les maquettes validées l'utilisaient (en-têtes, boutons) : seule leur **mise en page** est validée, les couleurs seront remplacées par la palette retenue.
- ✅ Deux variantes de chaque couleur : thème clair et thème sombre.
- ✅ Couleurs « métier » conservées dans les deux thèmes : rouge = direct, lanterne rouge, défaites, alertes ; jaune/or = joker X2, 1re place ; jaune pâle (clair) / ambre sombre (sombre) = club suivi.
- ✅ Police système (`system-ui`), chiffres en gras pour les scores et les points ; écussons ronds des clubs (images `crest` de football-data.org).
- ✅ Administration : en-tête neutre (gris foncé en clair, gris anthracite en sombre).
- ✅ **Palette « Noir & orange sport »**, valeurs de référence (variables CSS de `frontend/src/styles/theme.css`) :

| Rôle | Variable | Thème clair | Thème sombre |
|---|---|---|---|
| Fond de page | `--bg` | `#fafafa` | `#0a0a0a` |
| Carte / barre d'onglets | `--card` | `#ffffff` | `#161616` |
| Texte | `--text` | `#111111` | `#f5f5f5` |
| Texte secondaire | `--muted` | `#6b7280` | `#a3a3a3` |
| Bordures | `--border` | `#ececec` | `#262626` |
| En-tête (à plat, = fond) | `--header` / `--header-text` | `#fafafa` / `#111111` | `#0a0a0a` / `#f5f5f5` |
| Accent (boutons, onglet actif, ▾, points gagnés) | `--accent` / `--accent-btn` | `#ff5a1f` | `#ff7a45` |
| Texte sur l'accent | `--on-accent` | `#ffffff` | `#0a0a0a` |
| Accent doux (avatar, issue de mon prono) | `--accent-soft` / `--accent-soft-text` | `#ffedd5` / `#9a3412` | `#3a1d0f` / `#fdba74` |
| Case de score remplie | `--score-fill` / `--score-fill-text` | `#ffedd5` / `#9a3412` | `#3a1d0f` / `#fdba74` |
| Case vide, petits boutons | `--input` | `#f4f4f5` | `#202020` |
| Club suivi (fond de ligne) | `--fav` | `#fff8e1` | `#221c08` |
| Direct, lanterne rouge, défaite | `--danger` | `#ef4444` | `#ef4444` |
| Joker X2, 1re place (texte `#1a1300`) | `--gold` / `--on-gold` | `#f5b301` | `#f5b301` |

- ✅ Formes : cartes et listes aux coins arrondis 14–16 px, petits boutons et champs 9 px, bordures fines de 1 px ; barre d'onglets à plat sur la couleur de carte, onglet actif en orange.
- ✅ Pastilles de forme et résultats du club : V = vert (`--win` : `#16a34a` clair / `#22c55e` sombre), N = gris, D = rouge. C'est la **seule exception** au « pas de vert » : le vert est réservé à la symbolique de la victoire.
- ✅ Admin : en-tête `#1f2937` (clair) / `#111827` (sombre).
- ✅ Couleur du navigateur (`theme-color`) : `#ff5a1f` en clair, `#0a0a0a` en sombre ; manifeste PWA : `theme_color` `#ff5a1f`, `background_color` `#fafafa`.
- Les maquettes HTML sont conservées dans `.superpowers/brainstorm/` (non versionné) ; ce document en est la référence.

## 7bis. Logo

- ✅ **Logo « tableau de score 2–1 »** : carré arrondi orange, deux chiffres de score « 2 » et « 1 » sur des plaques, couronne au-dessus (le classement). Clair : carré `#ff5a1f`, plaques blanches, chiffres orange, couronne `#111111`. Sombre : carré `#ff7a45`, plaques `#0a0a0a`, chiffres orange, couronne `#f5f5f5`.
- Fichiers : [`assets/logo.svg`](assets/logo.svg) (thème clair) et [`assets/logo-dark.svg`](assets/logo-dark.svg) (thème sombre). Servent d'icône PWA (déclinaisons PNG 192 et 512 px + version « maskable » à générer au build) et de favicon.
- À côté du logo, le nom en gras : « Bet » en couleur de texte, « Friends » en couleur d'accent.

## 8. Questions ouvertes

- ❓ Nom définitif (« BetFriends » est un nom de travail).

