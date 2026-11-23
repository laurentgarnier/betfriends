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

✅ Barre d'onglets en bas d'écran (5 onglets) + en-tête avec le **sélecteur de session** (masqué si une seule session) et l'accès au profil.

```
┌───────────────────────────────┐
│ Ligue 1 · Les potes ▾     👤  │   ← sélecteur de session, accès profil
├───────────────────────────────┤
│                               │
│          contenu              │
│                               │
├──────┬──────┬──────┬──────┬───┤
│Pronos│Classt│ Stats│Ligue │Club│
│  ⚽  │  🏆  │  📊  │  📅  │ ⭐ │
└──────┴──────┴──────┴──────┴───┘
```
- ✅ L'administration est accessible depuis le menu profil (même barre d'onglets pour tous).

## 3. Parcours parieur

1. Ouvre le lien d'invitation (`…/#/join/<code>`) → écran d'accueil de la session (nom, compétition, enjeu) → bouton « Se connecter ».
2. Connexion : n° de téléphone + mot de passe reçu de l'admin.
3. Première connexion : choisit un nouveau mot de passe, puis son pseudo, puis (facultatif) son club suivi.
4. Arrive sur **Pronos**.
5. Les fois suivantes : l'application s'ouvre directement sur **Pronos** (connexion mémorisée).
6. Mot de passe oublié : lien sur l'écran de connexion → saisit son n° → message « Ta demande a été transmise à l'administrateur, il te communiquera un nouveau mot de passe ».

## 4. Parcours administrateur

1. Crée une session (nom, compétition, journée de début / de fin, nombre de X2, enjeu).
2. Ajoute des parieurs par n° de téléphone (nouveau compte ou compte existant) ; le mot de passe provisoire est affiché une seule fois.
3. Bouton « Copier le message d'invitation » : texte prêt à coller dans un SMS/WhatsApp, par ex. :
   « Rejoins "Les potes" sur BetFriends : <lien>. Connecte-toi avec ton numéro et le mot de passe : K7PX3MQA. Enjeu : le dernier paie l'apéro 🍻 »
4. Voit les demandes de réinitialisation (badge sur le menu Admin) et réinitialise en un clic (même bouton de copie du message).
5. Corrige un score / une cote, vérifie la correspondance des clubs, consulte le journal des synchros.
6. Le détail des écrans est en §5.7.

## 5. Écrans

### 5.1 Pronos

✅ **Direction retenue : liste compacte** (maquette validée), une ligne par match, de façon à voir presque toute la journée sans défiler.

```
  ‹  Journée 14 · 6/9 pronos            X2 : 2/3  ›
  VENDREDI 28 NOVEMBRE
  ┃X2┃ 20:45 ⭐ │ [écu] Lens       │ [2] │ 1  21 │  ← cote 1 en face du club qui reçoit
  ┃  ┃          │                  │     │ N  33 │  ← cote N entre les deux
  ┃  ┃          │ [écu] Lyon       │ [1] │ 2  34 │  ← cote 2 en face du visiteur
  SAMEDI 29 NOVEMBRE
  │  │ ● 63'    │ [écu] PSG        │  2  │ prono 1-0
  │  │          │ [écu] Nantes     │  0  │ +17 pts
  ┆X2┆ 21:00    │ [écu] Marseille  │ [ ] │ 1  24
  ┆  ┆          │                  │     │ N  34
  ┆  ┆          │ [écu] Lille      │ [ ] │ 2  29
```
- Ligne : bord gauche joker, heure (ou pastille rouge avec la minute en direct), les deux clubs l'un sous l'autre avec écusson, deux cases de score empilées (case verte quand remplie, vide sinon), puis la **colonne des cotes à la verticale** (en points) au bout des scores : **1 en haut** au niveau du club qui reçoit, **2 en bas** au niveau du visiteur, **N entre les deux**. L'issue correspondant au prono saisi s'allume en vert.
- **Joker X2 sur le bord gauche** de la ligne : bande jaune « X2 » quand il est posé ; emplacement en pointillés quand il est disponible (toucher pour le poser ou le retirer) ; rien une fois le match verrouillé sans joker.
- Compteur « x/9 pronos » dans la barre de journée pour repérer les oublis ; compteur « X2 : restants/total ».
- Club suivi : ligne sur fond jaune pâle + ⭐.
- Match en direct ou terminé : les cotes sont remplacées par le rappel du prono et les points (provisoires ou définitifs).

Rappel des règles d'interaction :
- Saisie par deux champs numériques (clavier numérique), enregistrement automatique à la sortie du champ (pas de bouton « Valider » global), confirmation discrète « ✓ enregistré ».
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
  5  ▲3  Moi (Lolo)     563               ← ma ligne en vert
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
- **Administration** (visible par l'admin seulement) : « Espace admin » avec pastille rouge = nombre de demandes de mot de passe + alertes en attente.
- Bouton « Se déconnecter ».

### 5.7 Admin
✅ Maquettes validées. En-tête **gris foncé** (au lieu du vert) pour signaler qu'on est dans l'administration.

**Accueil admin**
- En haut, ce qui demande une action : bandeau rouge « N demandes de nouveau mot de passe » → liste des demandes.
- Sessions : carte par session (nom, état *en cours / à venir / terminée*, compétition, période, nombre de parieurs, X2, enjeu) ; bouton « + Nouvelle session ».
- Outils : tous les parieurs, corriger un score / une cote, correspondance des clubs (pastille si un club n'est pas reconnu), synchros (état de la dernière), export CSV.

**Nouvelle session** (un seul écran)
- Nom, compétition (liste des championnats), journée de début, journée de fin, enjeu (texte libre), jokers X2 par parieur (boutons − / +).
- Sous les journées, traduction en dates réelles : « Du ven. 28/11/2026 au sam. 22/05/2027 · 21 journées · 189 matchs ».
- Bouton « Créer la session », puis accès aux parieurs de la session.

**Parieurs d'une session**
- Bouton « Copier le lien d'invitation » en haut.
- Liste des parieurs : pseudo (ou « — » + étiquette « jamais connecté »), numéro masqué partiellement, menu ⋯ (réinitialiser le mot de passe, retirer de la session).
- Bouton « + Ajouter un parieur » : saisie du numéro (compte créé ou compte existant rattaché).
- **Volet de confirmation** après ajout ou réinitialisation : mot de passe provisoire en gros (affiché une seule fois), message d'invitation complet (lien, identifiant, mot de passe, enjeu), boutons « Copier le message » et « Partager » (menu de partage du téléphone : SMS, WhatsApp…). Pour un compte existant rattaché, le message ne contient pas de mot de passe.

## 6. Rafraîchissement

- Pendant qu'un match de mes sessions est en cours et que l'écran est visible : appel `GET /live` toutes les **60 s** (les données côté serveur changent au plus toutes les 5 min) ; arrêt quand l'application passe en arrière-plan.
- Sinon : données rechargées à l'ouverture de l'écran et par « tirer pour rafraîchir ».

## 7. Charte visuelle

- ✅ **Pas de vert** dans le thème. Les maquettes validées l'utilisaient (en-têtes, boutons) : seule leur **mise en page** est validée, les couleurs seront remplacées par la palette retenue.
- ✅ Deux variantes de chaque couleur : thème clair et thème sombre.
- ✅ Couleurs « métier » conservées dans les deux thèmes : rouge = direct, lanterne rouge, défaites, alertes ; jaune/or = joker X2, 1re place ; jaune pâle (clair) / ambre sombre (sombre) = club suivi.
- ✅ Police système (`system-ui`), chiffres en gras pour les scores et les points ; écussons ronds des clubs (images `crest` de football-data.org).
- ✅ Administration : en-tête neutre (gris foncé en clair, gris anthracite en sombre).
- ✅ **Palette « Indigo & ambre »** (palette B), valeurs de référence :

| Rôle | Thème clair | Thème sombre |
|---|---|---|
| Fond de page | `#f5f5fb` | `#0f0e1a` |
| Carte / barre d'onglets | `#ffffff` | `#1a1830` |
| Texte | `#1e1b3a` | `#ecebfa` |
| Texte secondaire | `#6b6890` | `#9a97bf` |
| Bordures | `#e7e6f3` | `#2b2850` |
| En-tête | `#4f46e5` (texte blanc) | `#1a1830` (texte blanc) |
| Couleur d'accent (boutons, onglet actif, points gagnés) | `#4f46e5` / bouton `#f59e0b` | `#a5b4fc` |
| Accent doux (badges, issue de mon prono) | `#fef3c7` / texte `#92400e` | `#2a2752` / texte `#c7d2fe` |
| Case de score remplie | `#e0e7ff` / texte `#3730a3` | `#312e81` / texte `#e0e7ff` |
| Club suivi (fond de ligne) | `#fffbea` | `#2a2410` |
| Direct, lanterne rouge, défaite | `#d92d20` | `#d92d20` |
| Joker X2, 1re place | `#f2b705` | `#f2b705` |

- ✅ Pastilles de forme : V = accent indigo, N = gris, D = rouge (pas de vert).
- ✅ Admin : en-tête `#1f2937` (clair) / `#111827` (sombre).
- Les maquettes HTML sont conservées dans `.superpowers/brainstorm/` (non versionné) ; ce document en est la référence.

## 7bis. Logo

- ✅ **Logo « tableau de score 2–1 »** : carré arrondi indigo, deux chiffres de score blancs « 2 » et « 1 », couronne ambre au-dessus (le classement).
- Fichiers : [`assets/logo.svg`](assets/logo.svg) (thème clair) et [`assets/logo-dark.svg`](assets/logo-dark.svg) (thème sombre). Servent d'icône PWA (déclinaisons PNG 192 et 512 px + version « maskable » à générer au build) et de favicon.
- À côté du logo, le nom en gras : « Bet » en couleur de texte, « Friends » en couleur d'accent.

## 8. Questions ouvertes

- ❓ Nom définitif (« BetFriends » est un nom de travail).

