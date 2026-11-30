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
- ✅ **Aide à l'installation** adaptée au téléphone (aucun navigateur ne permet d'installer sans geste du joueur) :
  - Android (Chrome & co) : bouton « Installer BetFriends » qui ouvre la fenêtre d'installation du navigateur ; sans elle, les gestes du menu ⋮ (« Installer l'application » / « Ajouter à l'écran d'accueil ») ;
  - iPhone dans Safari : 3 gestes numérotés avec les icônes de Safari (Partager → « Sur l'écran d'accueil » → « Ajouter ») et une flèche animée vers le bouton Partager en bas de l'écran ;
  - lien ouvert dans une appli (WhatsApp, Messenger, Instagram…) ou un autre navigateur iPhone : carte rouge « Ouvre ce lien dans Safari » (« dans Chrome » sur Android) avec bouton « Copier le lien » ;
  - où : en haut de la **page du lien d'invitation**, avant la connexion ; sinon une fois après la première connexion (si elle n'a pas été vue sur l'invitation) ; et à tout moment depuis **Profil → Appli → « Installer l'appli sur ce téléphone »**. Rien quand l'appli est déjà installée ; « Plus tard » la masque.

## 2. Navigation

✅ Barre d'onglets fixée en bas d'écran, toujours visible (5 onglets, + un 6ᵉ « Admin » en dernier pour l'admin) + en-tête **à plat** (sans bande de couleur) avec le **sélecteur de session** (▾ masqué si une seule session) et l'accès au profil par un avatar rond aux initiales du pseudo (deux premières lettres, en majuscules).
- ✅ **Haut de page** : chaque changement d'écran, de journée ou d'onglet ramène en haut de la page (en-tête, onglets visibles).
- ✅ **Sélecteur de session** (en-tête, volet affiché au-dessus de la barre d'onglets) : seules les sessions **en cours** sont proposées (ni terminées, ni quittées), sauf aux écrans **Classement** et **Stats** qui proposent aussi les sessions **terminées** (étiquette « terminée », et « · terminée » sous le nom dans l'en-tête). Une session terminée choisie au Classement n'est pas reprise ailleurs : les autres écrans affichent la session en cours la plus récente.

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

✅ **Direction retenue : une carte par match, gros blasons** (maquette v3 validée, remplace la liste compacte sur une ligne).

```
  Ligue 1                               ╭───────╮
  Les potes ▾                           │  X2   │ (ZI)   ← compteur X2 dans l'en-tête (Pronos seulement)
                                        │reste 2/3│
  ╭─────────────────────────────────────────────────╮
  │ ‹          Journée 14 · 6/9 pronos            › │
  ╰─────────────────────────────────────────────────╯
  VENDREDI 28 NOVEMBRE
  ╭─────────────────────────────────────────────────╮
  │ (X2)    [ÉCU]     ┌──┐   ┌──┐     [ÉCU]          │   ← blasons 46 px, cases 44×46
  │                   │ 2│ – │ 1│                    │
  │         ●●●●● (5)  ▐ 1 ▌  N    2   ●●●●● (9)       │   ← forme + (rang), issues 1 / N / 2
  │ 20:45   ⭐ Lens  ▐21 pts▌ 33 pts 34 pts  Lille     │   ← noms 17 px, cotes sous leur issue
  ╰─────────────────────────────────────────────────╯
     (petit espace entre les cartes)
  ╭─────────────────────────────────────────────────╮
  │ (67')    [ÉCU]       2 – 0        [ÉCU]           │   ← score réel (rouge en direct)
  │          ●●●●● (1)               ●●●●● (17)       │
  │          PSG  🔒 Ton prono 2-0 · +34 pts  Nantes  │
  │               voir les pronos des autres          │
  ╰─────────────────────────────────────────────────╯
```
- **Journée passée** (antérieure à la prochaine à jouer, ou tous ses matchs terminés / annulés / reportés) : le match du club suivi passe en tête, sous l'en-tête « ⭐ TON CLUB · <jour> », puis les autres matchs par jour comme d'habitude. Journée en cours ou à venir : ordre chronologique (saisie des pronos et saut automatique entre les cases).
- **Carte** par match (fond carte, bordure fine, coins 14 px, 8 px entre deux cartes) ; club suivi : fond jaune pâle + ⭐ devant le nom du club suivi (qu'il reçoive ou se déplace).
- **Colonne de gauche** (≈ 38 px) : le **joker X2** en haut (pastille 36×28 : or « X2 » quand il est posé — toucher pour le retirer ; **or pâle** (fond jaune pâle, pointillés) tant qu'il est seulement disponible — toucher pour le poser ; emplacement invisible sinon, pour garder l'alignement), et dessous, centrée dans la hauteur restante, l'heure `HH:MM`, la pastille rouge du direct avec la minute, ou « Terminé ».
- **Ligne 1** : blason du club qui reçoit (46 px), au centre les deux cases de score de même hauteur (44×46, chiffre 20 px ; vides : fond gris et « – » ; remplies : fond orange pâle), blason du visiteur. Match verrouillé : le score réel en gros à la place des cases (rouge en direct).
- **Ligne 2**, sous chaque blason : pastilles de forme (5 derniers matchs, V vert / N gris / D rouge, la plus récente à droite) puis **rang au classement entre parenthèses**, ex. « (3) » ; rien si inconnus. Au centre, sur cette même ligne : les issues **1 / N / 2**, chacune au-dessus de sa cote.
- **Ligne 3** : nom de chaque club sous son blason (17 px, gras ; nom affiché choisi par l'admin, sinon nom court, tronqué par « … ») et, au centre sous les cases :
  - match non verrouillé : les cotes en points `21 pts` · `33 pts` · `34 pts` (« – » si inconnues), chacune sous son issue 1 / N / 2 de la ligne 2 ; l'issue de mon prono enregistré s'allume (issue et cote sur un même fond orange pâle, gras) ;
  - match verrouillé : **mon prono au centre**, sous le score réel : « TON PRONO », le score dans une case orange, puis ses points (« +34 pts », « provisoires » tant que le match n'est pas terminé, « 0 pt ») ; « pas de prono » sinon. Sous la carte, sur toute sa largeur, le bouton **« 👥 Voir les pronos des autres (N) › »**.
- **Pronos des autres** (volet) : score en cours (et minute), puis un tableau Joueur / Prono / Points de tous les joueurs de la session (moi compris, marqué « toi »), triés du plus au moins de points ; **points selon le score actuel** (« Points provisoires selon le score actuel » pendant le match), pastille **X2** pour ceux qui l'ont posé sur ce match (révélé une fois le match commencé), joueurs sans prono en bas (« pas de prono »).
- Sous la ligne 3 : « compte aussi pour : … » et les messages d'état (« ✓ enregistré », erreurs).
- Barre de journée : « Journée 14 · x/9 pronos » pour repérer les oublis, flèches ‹ ›.
- **Compteur de bonus X2** dans l'en-tête, collé à l'avatar, sur l'écran Pronos seulement : bloc or « X2 » / « reste 2/3 » ; bloc gris à contour quand il n'en reste plus (« reste 0/3 »).

Rappel des règles d'interaction :
- **Navigation entre journées** : flèches ‹ › ou **glissement horizontal** (vers la gauche : journée suivante ; vers la droite : précédente). Un geste nettement vertical, trop court (< 60 px) ou commencé sur une case de score est ignoré. Même geste sur l'onglet Journée du Classement et sur l'onglet Journées de l'écran Ligue 1 (jusqu'à la dernière journée du championnat).
- **Rafraîchissement** : à l'heure exacte du coup d'envoi, la ligne se verrouille sur le téléphone (plus de saisie) et la journée est rechargée ; au retour dans l'appli (arrière-plan, veille), rechargement immédiat si les données ont plus de 30 s ; pendant le direct, rechargement toutes les 60 s et « Mis à jour à HH:MM · scores du direct toutes les 5 min » sous la barre de journée ; tirer pour rafraîchir. Le cache hors ligne ne sert que si le réseau échoue (jamais par lenteur).
- Saisie par deux champs numériques (clavier numérique), enregistrement automatique à la sortie de la ligne (pas de bouton « Valider » global), confirmation discrète « ✓ enregistré ».
- **Effacer un prono** : vider une case (ou les deux) d'un prono enregistré puis quitter la ligne supprime le prono (« ✓ prono effacé ») ; le match ne compte plus dans « x/9 pronos ». Retaper la case sans quitter la ligne n'est qu'une modification.
- **Saut automatique** : dès qu'un chiffre est tapé dans une case vide (ou sélectionnée), le curseur passe à la case suivante — extérieur, puis domicile du match ouvert suivant, ce qui enregistre la ligne quittée. Pour un score à deux chiffres, on revient sur la case et on la touche une 2e fois : le second chiffre s'ajoute et ne fait pas sauter.
- **Case déjà remplie** : y entrer (toucher ou saut automatique) sélectionne sa valeur, la frappe suivante la remplace ; un 2e toucher place le curseur en fin de valeur. Sur la dernière case de la page, le clavier se ferme et le prono s'enregistre.
- Un match sans saisie affiche des champs vides « – » : rappel « non joué = 0 point ».
- Un seul X2 par journée et par session : une fois posé, les autres emplacements de la journée disparaissent.
- Après verrouillage : 🔒, score en direct ou final, points obtenus, et lien « voir les pronos des autres ».
- Le club suivi est surligné (fond coloré léger).
- ✅ L'écran affiche la **session sélectionnée** dans l'en-tête (sa compétition, sa prochaine journée, ses X2). Un prono saisi ici vaut aussi pour les autres sessions du parieur qui contiennent le même match (mention « compte aussi pour : Les collègues »).

### 5.2 Classement

✅ **Direction retenue : tableau de classement** (remplace le podium), avec la **lanterne rouge en tête** (c'est l'enjeu).

```
  [ Général | Journée 14 | ● Live ]
  ┌─────────────────────────────────────┐
  │ 🏮 LANTERNE ROUGE · PAIE L'APÉRO     │  ← bandeau rouge, texte = enjeu de la session
  │ Tonio — 231 pts                     │
  │ à 56 pts de Seb · 20 j. à jouer      │
  └─────────────────────────────────────┘
  #     Joueur          Pts  Exacts 1N2  Écart
  [1] =  Bob            412     9    58    —      ← pastille or du 1er
  2  ▲1  Léa            398     7    61   -14
 ┃3  ▼1  Zizou (toi)    371     8    52   -41 ┃   ← ma ligne : cadre orange + « toi »
  …
  8   =  🏮 Tonio       231     1    38  -181     ← lanterne rouge : fond rouge pâle
  8      Paul parti     120     1    40  -292     ← parti : grisé
```
- Bandeau lanterne rouge : tout son contenu centré.
- Ordre : bandeau lanterne rouge → tableau. L'écran s'ouvre en haut (onglets et bandeau visibles).
- Colonnes : rang (pastille or pour le 1er ; ex æquo au même rang), évolution depuis la dernière journée complète (▲2 / ▼1 / =), joueur, **Pts**, **Exacts** (scores exacts), **1N2** (nombre de bons résultats), **Écart** (points de retard sur le 1er). Légende sous le tableau.
- Noms des parieurs en 16 px gras (plus gros que les chiffres), tronqués par « … » s'ils sont trop longs.
- **Ma ligne** : cadre orange, pseudo en gras et pastille « toi », sans fond. **Lanterne rouge** : fond rouge pâle, 🏮 devant le pseudo, pseudo et points en rouge. Si je suis la lanterne rouge, les deux se cumulent.
- Joueur qui n'a pas encore choisi son pseudo : son **nom provisoire** (donné par l'admin) est affiché à la place de « — », dans le tableau comme dans le bandeau de la lanterne rouge.
- Parieur parti affiché grisé avec la mention « parti » (il n'est pas compté comme lanterne rouge).
- Onglets « Général » / « Journée N » (sans évolution ni écart) / « ● Live » (classement provisoire pendant les matchs, mention « provisoire »).
- ✅ L'enjeu étant libre, le bandeau affiche le texte de l'enjeu.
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
- **Rappels** : interrupteur « Me rappeler la veille de chaque journée » (« À 12 h, seulement s'il me manque des pronos. ») ; à l'activation, le navigateur demande l'autorisation. Sinon une explication : iPhone hors appli installée (« installe-la d'abord »), notifications bloquées (chemin des réglages), navigateur sans notifications.
- **Appli** : « Installer l'appli sur ce téléphone » (masquée une fois installée).
- Bouton « Se déconnecter ».

Dans l'appli installée, à la première ouverture : carte « 🔔 Un rappel la veille de chaque journée ? » (« Oui, me rappeler » / « Non merci »), une seule fois.

Notification : titre « BetFriends », texte « La journée 14 commence demain à 20h45 : il te manque 5 pronos. » ; toucher → écran Pronos sur la journée 14.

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

**Parieurs** (gestion des comptes, depuis « Tous les parieurs »)
- Bouton « + Nouveau parieur » : saisie du numéro et d'un **nom provisoire** facultatif (visible de l'admin seulement, en italique, jusqu'à ce que le joueur choisisse son pseudo ; modifiable par ⋯ → « ✏️ Nom provisoire ») → compte créé avec un mot de passe provisoire ; volet « Parieur créé » (mot de passe en gros, message d'invitation, rappel : l'affecter à une session puis lui envoyer l'invitation).
- Liste des comptes : pseudo (ou nom provisoire, ou « — »), étiquettes « désactivé » / « admin », numéro masqué, sessions en cours (ou « aucune session »). Tant que le joueur ne s'est pas connecté : pastille rouge **« invitation à envoyer »**, ou **« 📨 invitation envoyée le JJ/MM »** dès que le message a été copié ou partagé depuis le volet (création, envoi ou réinitialisation) ; une réinitialisation remet la pastille à « à envoyer ». Menu ⋯ :
  - **📨 Envoyer l'invitation** : message « lien de l'appli + identifiant + **le même mot de passe provisoire** (celui de la création ou de la dernière réinitialisation) + ses sessions ». Indisponible (grisé, avec l'explication) dès que le joueur a choisi son mot de passe, ou pour un compte créé avant la conservation du mot de passe provisoire : réinitialiser d'abord ;
  - **🔑 Réinitialiser le mot de passe** (après confirmation) : nouveau mot de passe provisoire, volet d'invitation ; l'envoi d'invitation redevient possible ;
  - **Désactiver / Réactiver le compte**.
- Une fois connecté, le joueur voit les sessions auxquelles il est affecté.

**Volet d'invitation** : mot de passe provisoire en gros, message complet, boutons « Copier le message » et « Partager » (menu de partage du téléphone : SMS, WhatsApp…). Avec un mot de passe affiché, toucher le fond ne le ferme pas (seul « Fermer »).

**Une session**
- Liste des membres : pseudo (ou « — » + « jamais connecté »), numéro masqué, étiquette « départ N pts » ; menu ⋯ : **Score de départ** (champ « Points », virgule ou point, vide = 0), **Retirer de la session**.
- Bouton « + Ajouter des parieurs » : volet listant les comptes actifs qui ne sont pas membres ; on coche un ou plusieurs parieurs, chacun avec des **points de départ** facultatifs (reprise d'un autre site) → « Ajouter N parieurs ». Lien « + Nouveau parieur… » vers l'écran Parieurs.
- Enjeu (modifiable avant le début), « Clôturer la session », puis **« 🗑 Effacer la session »** : avertissement (« Son classement, ses points, ses X2 et la liste de ses membres seront définitivement supprimés. Les comptes et les pronos des joueurs restent. ») puis retour à l'accueil admin.
- Tous les boutons d'action restent au-dessus de la barre d'onglets (marge basse du contenu ; les volets s'ouvrent par-dessus la barre).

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

