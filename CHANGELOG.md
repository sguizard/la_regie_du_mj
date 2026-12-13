# Journal des modifications

Format inspiré de [Keep a Changelog](https://keepachangelog.com/fr/1.1.0/).

## [Non publié]

### Ajouté
- **Ordre de combat dans une fenêtre séparée** (`combat.html`, bouton **⧉** de la barre
  d'initiative) : liste verticale des combattants avec initiative et PV modifiables,
  états, lancer / terminer le combat, tour précédent / suivant (aussi ← et → ou Espace),
  clic sur un combattant (fenêtre ou barre d'initiative) pour sélectionner son token dans la régie, affichage aux joueurs, et initiative à donner
  aux tokens qui n'en ont pas. Tout reste synchronisé avec la régie, dans les deux sens.
- **Atelier de tokens, dans une fenêtre séparée** (`tokens.html`, bouton **🛠 Atelier**
  de la régie ou depuis l'accueil) : bibliothèque de tokens avec recherche (nom,
  étiquettes, notes) et filtres par type et étiquette ; création d'un token par image
  déposée ; cadrage de l'image (glisser, molette, fond) avec aperçu tel que sur la
  carte ; caractéristiques CO (initiative, DEF, ATK, DM, PV), états, étiquettes et
  notes du MJ ; duplication. Recadrer une image met à jour les tokens déjà posés.
- **Bibliothèque de tokens dans la régie** (bouton **📚**) : on y choisit un token et le
  nombre d'exemplaires, posés en carré au centre de la vue et numérotés à la suite
  (« Gobelin 3 », « Gobelin 4 »…). L'atelier peut aussi poser directement sur la carte
  ouverte dans la régie.
- **Annuler dans l'atelier (Ctrl+Z ou ↶ Annuler)** : modification des champs, cadrage,
  changement d'image, création, duplication et suppression de token ou d'image. Une
  saisie continue compte pour une seule étape.
- L'atelier s'ouvre dans une **vraie fenêtre séparée** (et non un onglet), que l'on
  peut placer sur un autre écran.
- La sauvegarde JSON conserve l'image d'origine et le cadrage des tokens, ainsi que
  les étiquettes et notes des modèles.
- **Fiches de personnage Chroniques Oubliées** (bouton **📜 Fiches PJ** en haut) : identité
  (joueur·se, race / peuple, profil, niveau), caractéristiques (COF 1re éd., par défaut :
  FOR, DEX, CON, INT, SAG, CHA, modificateur calculé ; COF 2e éd. : AGI, CON, FOR, PER,
  CHA, INT, VOL en modificateurs), initiative, DEF, RD, attaques contact / distance /
  magique, PV, PC, PR (DR en COF2), PM, armes, voies
  (rangs 1 à 5 cochés, une capacité par rang), inventaire, richesse et notes. Les fiches
  sont propres à la campagne, pas à une carte, et partent dans l'export JSON.
- **Lien fiche ↔ token** : dans les propriétés d'un token, « Fiche PJ » le rattache à une
  fiche existante ou en crée une depuis le token. Nom, PV, PV max, DEF et initiative
  suivent alors dans les deux sens ; ouvrir une autre carte aligne ses tokens liés sur
  la fiche, donc les blessures suivent le PJ d'une carte à l'autre. Un 📜 dans la liste
  des tokens ouvre la fiche liée.

### Modifié
- **La molette ne modifie plus les valeurs dans la liste des tokens** (PV, DEF,
  initiative…) ni dans les fiches PJ et l'atelier de tokens : elle fait défiler. Les
  réglages de la barre d'outils et des panneaux gardent l'ajustement à la molette.
- Le panneau ✎ d'édition des modèles disparaît de la régie : **✎** sur une puce ouvre
  désormais ce modèle dans l'atelier de tokens.
- **Le code de la régie est découpé en modules** : l'ancien `js/gm.js` (2 700 lignes,
  état global) devient un point d'entrée et 15 modules `js/gm/*.js` (scène, combat,
  brouillard, tokens…), avec l'état partagé dans un seul objet. La logique sans
  interface (initiative, tokens, cartes, annulation) vit dans `js/model/`, typée en
  JSDoc et couverte par des tests (`node --test tests/*.test.js`). Aucun changement
  visible : c'est la première étape du portage.
- **Annulation du brouillard bien plus légère en mémoire** : chaque coup de pinceau ne
  garde plus une copie du masque entier (jusqu'à ~190 Mo pour 12 annulations sur une
  grande carte) mais seulement la zone touchée. Deux traits : ~90 Ko au lieu de 7,7 Mo
  dans l'essai réalisé.
- **Déplacer un token coûte moins cher à synchroniser** : pendant le glisser, la vue
  joueurs ne reçoit plus la liste complète des tokens toutes les 60 ms, seulement les
  positions de ceux qui bougent ; l'état complet part au relâché.

### Corrigé
- **Dupliquer une carte perdait son cadre de vue joueurs** : la copie le conserve.

## [1.4.1] - 2026-12-04

### Ajouté
- **Le cadre de la vue joueurs reste visible sur la régie** : une fois l'outil 📺 quitté,
  le contour du cadre tracé s'affiche en permanence, en pointillé doré fin et un peu
  transparent, sans assombrir la carte. Pendant le tracé, rien ne change. Le contour
  n'apparaît jamais sur la vue joueurs, et rien n'est dessiné en mode « Toute la carte ».
- **Panneau d'édition des modèles de créature** : au survol d'une puce, **✎** ouvre un
  panneau reprenant tous les champs du modèle — nom, type, initiative, DEF, ATK, DM,
  couleur, taille, PV max, PV vus par les joueurs, apparence et états. Modifier un
  modèle ne demande donc plus de le recréer depuis un token puis de supprimer l'ancien.
  Le bouton est un **✎** et non un double-clic : un clic simple sur la puce pose déjà un
  token, un double-clic en aurait posé deux avant d'ouvrir le panneau.

### Corrigé
- **Le champ ATK refusait tout ce qui n'était pas un entier nu** : `<input type="number">`
  rapporte une valeur vide dès que la saisie lui déplaît, et le code traduisait ce vide
  en « pas de valeur ». `+4 / +6` était donc jeté en silence — mais aussi un simple
  `+4`, alors même que le champ s'intitule « bonus d'attaque ». ATK devient du texte
  libre dans les trois panneaux (⚙, modèle, édition groupée) comme dans la liste des
  tokens : `+4`, `+4 / +6`, ou toute autre notation. En contrepartie le signe se saisit
  à la main, il n'est plus ajouté d'office. Les valeurs déjà enregistrées, qui sont des
  nombres, continuent de s'afficher signées sans migration.
- **L'initiative n'était pas conservée dans les modèles de créature** : le champ n'a
  jamais fait partie du schéma des modèles depuis leur introduction en 1.2.0 — ni à
  l'enregistrement, ni à la repose, ni dans la liste blanche de l'import. DEF puis ATK
  et DM, ajoutés plus tard, avaient bien traité les trois points ; l'initiative, plus
  ancienne, n'avait jamais été reprise. Les modèles déjà enregistrés n'ont pas de
  valeur : renseigne-la depuis leur panneau d'édition (✎), nouveau dans cette version.

## [1.4.0] - 2026-09-09

### Corrigé
- **Les decks pliés se dépliaient tout seuls** dès qu'on cliquait sur une carte, ou à
  n'importe quel autre rafraîchissement de la barre latérale : l'état plié n'existait
  que comme classe CSS, effacée à chaque reconstruction de la liste. Il est désormais
  conservé en mémoire. Une recherche en cours déplie temporairement les decks, pour ne
  pas masquer ses résultats.

### Ajouté
- **Sélection multiple de cartes** dans la barre latérale, avec les mêmes gestes que la
  liste des tokens : `Ctrl`/`Cmd`+clic pour ajouter ou retirer, `Maj`+clic pour une
  plage (y compris d'un deck à l'autre), `Échap` pour revenir à la carte ouverte. Le
  groupe se glisse d'un deck à l'autre en conservant son ordre relatif ; les boutons ⧉
  et ✕ d'une carte sélectionnée agissent sur tout le groupe, la suppression ne
  demandant qu'une seule confirmation qui annonce le nombre de cartes.
- **Réordonner les decks** en glissant leur en-tête au-dessus ou au-dessous d'un autre
  deck, avec un trait indiquant le point d'insertion. « Sans deck » reste épinglé en
  tête. L'ordre est enregistré (le champ `order` des decks était déjà persisté mais
  n'avait aucune interface).
- **Notes du MJ, propres à chaque carte** : bouton 📝 de la barre d'outils ou
  `Ctrl+Alt+B`. Chaque carte porte sa liste de notes, avec un titre et un corps de
  texte ; elles s'affichent repliées et se déplient d'un clic sur l'en-tête (une note
  qu'on vient de créer s'ouvre dépliée), on les réordonne en les glissant, on
  les supprime par ✕ avec confirmation, et tout s'enregistre pendant la frappe. Les
  notes vivent sur la scène, comme ses tokens et sa grille : elles suivent sa
  duplication, disparaissent avec elle et sont incluses dans l'export. Elles ne sont
  jamais transmises à la vue joueurs. Le panneau se déplace en glissant sa barre de
  titre et se redimensionne par la poignée du coin bas-droit ; position et taille sont
  conservées d'une session à l'autre.
- **ATK et DM sur les tokens** : bonus d'attaque (affiché signé) et dégâts en notation
  de dés (`2d6`, `1d8 + 3`). Champs dans les propriétés (⚙) et dans l'édition multiple,
  et troisième ligne dans la liste des tokens — affichée seulement si l'un des deux est
  renseigné, pour ne pas alourdir les tokens qui n'en ont pas — où ils se modifient sur
  place. Repris par les modèles de créature et l'export/import. Une saisie de DM hors
  notation de dés est signalée en doré sans jamais être refusée : rien ne doit bloquer
  en pleine partie. Infos MJ uniquement, comme la DEF.

### Modifié
- **Double-cliquer un token ouvre ses propriétés** (avec l'outil ✋), sans passer par
  le ⚙ de sa ligne. Le double-clic sur une zone vide reste un ping, et le geste reste
  un ping avec les autres outils — avec ⛃ Token un clic pose un token, et avec les
  pinceaux le double-clic fait partie du geste de peinture.
- **Tous les raccourcis à lettre passent sous `Ctrl+Alt`** : `Ctrl+Alt+V`, `+R`, `+H`,
  `+T`, `+A`, `+N`, `+G`, `+F`, et `Ctrl+M` devient `Ctrl+Alt+M` pour la règle de
  mesure. Les lettres nues ne sont plus reconnues : une frappe isolée ne déclenche donc
  plus la recherche de texte du navigateur. `Ctrl+Z` (annuler) et `Ctrl+D` (dupliquer)
  restent inchangés, tout comme `Suppr`, `Échap`, les flèches et `Espace`.
  Les raccourcis sont reconnus par touche physique : sur les dispositions où `Ctrl+Alt`
  se comporte comme AltGr et compose un autre caractère, ils fonctionnent quand même.
  À savoir : sous GNOME / Ubuntu, `Ctrl+Alt+T` ouvre un terminal et n'atteindra pas le
  navigateur tant que ce raccourci système reste en place.
- **Initiative et DEF sont désormais l'une au-dessus de l'autre** dans les propriétés
  d'un token comme dans l'édition multiple, au lieu d'être côte à côte : leurs champs
  occupent toute la largeur du panneau.

## [1.3.3] - 2026-09-02

### Corrigé
- **Les cartes du bas d'un deck bien rempli étaient inatteignables** : le deck était
  écrasé pour tenir dans la barre latérale au lieu de la faire déborder, si bien
  qu'aucun défilement ne s'enclenchait et que les dernières cartes restaient coupées.
  Chaque deck défile désormais sur lui-même (plafonné à 320 px), et la liste des decks
  défile normalement quand ils sont nombreux.

## [1.3.2] - 2026-08-30

### Modifié
- **La règle de mesure devient un outil à bascule** : `Ctrl+M` (ou le nouveau bouton
  📏 de la barre d'outils) l'active et la désactive, au lieu de « maintenir M ».
  L'outil reste actif pour enchaîner plusieurs mesures ; `Ctrl+M` à nouveau ou `Échap`
  pour revenir à l'outil précédent.

## [1.3.1] - 2026-08-30

### Ajouté
- **Ctrl+Z annule aussi la suppression de tokens** (et pas seulement le brouillard) :
  timeline d'annulation partagée entre les deux ; le(s) token(s) restauré(s)
  retrouve(nt) tous leurs champs et redeviennent la sélection. Le bouton ↶ de la
  barre d'outils reste dédié au brouillard.

## [1.3.0] - 2026-08-30

### Ajouté
- **Valeur de DEF** (défense / classe d'armure) sur les tokens : champ dans les
  propriétés (⚙), bouton **+ DEF** et champ éditable dans la liste des tokens, réglage
  groupé dans l'édition multiple, et repris par les modèles de créature et
  l'export/import. Info MJ uniquement (jamais affichée aux joueurs).

## [1.2.0] - 2026-08-30

Modèles de créature, confort de placement, et exécutables macOS / Linux.

### Ajouté
- **Modèles de créature** : enregistre un token complet réutilisable (nom, PV,
  couleur, type, taille, image, états) via ⚙ → « ⭐ Enregistrer comme modèle ». Une
  puce par modèle sous « + Ajouter un token » ; clic = pose un token pré-rempli. Les
  modèles sont partagés entre toutes les scènes et inclus dans l'export/import.
  (IndexedDB passe en version 2 — nouveau magasin `templates`.)
- **Flèches du clavier** : décalent d'une case le(s) token(s) sélectionné(s).
- **Alerte de stockage** : l'indicateur d'espace passe en doré (infobulle + message)
  au-delà de ~1,5 Go ou 80 % du quota du navigateur, pour penser à exporter.
- **Exécutables autonomes macOS (Apple Silicon) et Linux** dans les releases, en plus
  de Windows (même approche PyInstaller, build multi-plateforme).

## [1.1.0] - 2026-08-30

Amélioration de la vue joueurs.

### Ajouté
- **Cadrage de la vue joueurs** (outil 📺) : trace le rectangle de la carte montré aux
  joueurs, ou « 🎯 Ma vue » pour reprendre la portion visible dans la régie, ou
  « 🗺 Toute la carte » pour le comportement par défaut. Le cadre est enregistré avec
  la scène (et dans l'export), diffusé en direct ; le hors-cadre est grisé sur la régie.
  Résout les bandes noires quand la battlemap n'est pas au format de la TV.
- **Déplacement fluide des tokens sur la vue joueurs** : les tokens glissent vers leur
  nouvelle position au lieu de sauter. Respecte « réduire les animations » du système.
  La régie reste directe.

## [1.0.0] - 2026-08-28

Première version publiée. Outil de cartes tactiques pour parties de JDR en présentiel :
une **régie** sur l'écran du MJ, une **vue joueurs** sur la TV, synchronisées en local
via le navigateur. Aucune dépendance, aucun compte, aucun serveur distant.

### Cartes & présentation
- Import d'images par bouton ou glisser-déposer ; chaque carte est une scène tactique.
- « Présenter aux joueurs » pousse la scène sur la vue joueurs ; « Masquer joueurs »
  bascule celle-ci en écran noir (état conservé au rechargement).
- Duplication d'une carte (**⧉**) et suppression à l'unité (**✕**, avec confirmation).
- Réduction automatique des images trop grandes à l'import (carte ≤ 2560 px,
  token ≤ 512 px).
- Decks : regroupement manuel des scènes, renommage par double-clic, recherche par nom.

### Grille
- Grille carrée réglable : taille de case, décalage X/Y, couleur, opacité, épaisseur.
- Sous-grille ×2 à ×5, aimantation des tokens (suit la sous-grille quand elle est active).
- Calibrage en traçant la diagonale d'une case ; outil grille pour déplacer /
  redimensionner à la souris.

### Tokens
- Disques colorés ou images importées ; nom, type PJ/PNJ, initiative, PV / PV max.
- Points de vie : barre, dégâts / soin, PV visibles aux joueurs (masqués / barre /
  barre + chiffres), marqueur « à terre » à 0 PV.
- Liste des tokens dans la barre latérale, triable (initiative ou type + nom).
- **Sélection multiple** : Ctrl/⌘ + clic, Maj + clic (plage), Maj + glisser (rectangle).
  Panneau d'édition groupée : dégâts / soin, type, taille, initiative, PV max, couleur,
  visibilité, PV vus par les joueurs, duplication, suppression. Déplacement de groupe
  en gardant la formation.
- **Duplication** des tokens sélectionnés (**Ctrl/⌘ + D** ou bouton) : tout est repris.
- **États** : icônes prédéfinies (poison, étourdi, endormi, en feu…) + états
  personnalisés, affichés en pastilles au bord du token sur les deux vues.

### Brouillard de guerre
- Pinceau manuel révéler / cacher, curseur d'aperçu, tout révéler / tout cacher.
- **Annulation** du dernier coup de pinceau (**Ctrl+Z** ou bouton ↶, une douzaine
  de niveaux).

### Suivi d'initiative
- Bandeau d'ordre de jeu (**⚔️**) : combattants triés par initiative, tour courant
  en surbrillance + chevron doré sur la carte.
- ◀ / ▶ / touche **N**, compteur de round, clic sur un combattant pour aller à son tour.
- Affichage optionnel de l'ordre sur la vue joueurs (tokens cachés = « ? »).

### Confort
- **Règle de mesure** : maintenir **M** et glisser (distance en cases, grille et
  à vol d'oiseau).
- **Ping** : double-clic sur la carte → repère animé sur les deux vues.
- Molette de la souris sur n'importe quel champ numérique ou curseur.
- Boîtes de dialogue internes (pas `window.confirm` / `prompt`, bloqués par le
  navigateur après plusieurs pop-ups).

### Données
- Persistance IndexedDB ; rechargement sans risque (scène présentée et état restaurés).
- **Export / Import** de toute la campagne dans un fichier `.json` autoportant
  (cartes, decks, tokens, images) — sauvegarde et transfert entre machines.

### Langues
- Français (défaut), anglais, espagnol — sélecteur mémorisé, suivi dans la vue joueurs.
- README trilingue.

### Lancement
- `serve.sh` (macOS / Linux) et `serve.bat` (Windows) → `serve.py` (Python 3,
  cache navigateur désactivé), repli `npx serve`.
- Exécutable Windows autonome `serve.exe` fourni dans l'archive de release (aucun
  prérequis à installer).
