# La Régie du MJ

**Français** · [English](README.en.md) · [Español](README.es.md)

Cartes tactiques pour parties de JDR en présentiel : grille, tokens, points de vie,
brouillard de guerre. Deux fenêtres synchronisées en local :

- **La régie** — sur ton écran : toutes les cartes, la grille, les tokens, le pinceau
  de brouillard.
- **Vue joueurs** — sur la TV / le vidéoprojecteur : uniquement ce que les joueurs ont
  le droit de voir (brouillard opaque, tokens cachés masqués), ou un écran noir quand
  tu le décides.

Aucune dépendance, aucun compte, aucun serveur distant. Tes images restent sur ta
machine (stockées dans le navigateur via IndexedDB).

**Langue** : français (par défaut), anglais ou espagnol — sélecteur en haut à droite de
la régie et sur l'écran d'accueil. Le choix est mémorisé et suit dans la vue joueurs.
Le nom reste « La Régie du MJ » dans toutes les langues. Pour ajouter une langue : une
entrée dans `DICT` de [`js/i18n.js`](js/i18n.js) avec les mêmes clés.

## Lancer

Un serveur statique local est nécessaire (modules ES + synchro fiable entre fenêtres) —
il **désactive le cache navigateur** pour qu'un simple rechargement suffise après une
mise à jour du code.

### Le plus simple : l'exécutable de la release

Sur la page **[Releases](https://github.com/sguizard/la_regie_du_mj/releases)**,
télécharge le `.zip` de ta plateforme, décompresse-le, puis lance **`serve`** — rien à
installer, le navigateur s'ouvre tout seul.

- **Windows** (`…-windows.zip`) : double-clique `serve.exe`.
- **macOS Apple Silicon** (`…-macos-apple-silicon.zip`) : dans le dossier,
  `xattr -dr com.apple.quarantine .` puis `./serve` (Mac Intel : voir « depuis les
  sources » ci-dessous).
- **Linux** (`…-linux.zip`) : `./serve`.

Les exécutables ne sont pas signés : Windows SmartScreen / macOS Gatekeeper
préviennent au premier lancement → **ouvrir quand même**. Une autorisation pare-feu
peut aussi être demandée — refuser l'accès aux réseaux publics, `localhost` marche
quand même.

### Depuis les sources (Python 3 ou Node.js)

- **macOS / Linux** : `./serve.sh`
- **Windows** : double-clique **`serve.bat`** (ou tape `serve.bat` dans PowerShell / cmd)

Les deux scripts lancent `serve.py` si **Python 3** est présent, sinon `npx serve`
en secours (Node.js, sans désactivation du cache — pense alors à `Ctrl+Maj+R` après
une mise à jour).

**Python 3** : [python.org](https://www.python.org/downloads/) ou le Microsoft Store —
sous Windows, coche **« Add python.exe to PATH »** à l'installation. Récupère le projet
avec `git clone https://github.com/sguizard/la_regie_du_mj.git` ou, sur GitHub,
**« Code » → « Download ZIP »**.

### Ensuite

Ouvre **http://localhost:8000** (Chrome, Edge ou Firefox) et clique **« Ouvrir la
régie »**. Autre port : `./serve.sh 9000`, `serve.bat 9000` ou `serve.exe 9000`.

Recharger la régie ou la vue joueurs à tout moment est sans risque : la scène
présentée et son état (grille, tokens, PV, brouillard) sont restaurés, et les deux
fenêtres se resynchronisent.

### Ouvrir la vue joueurs

Depuis la régie, bouton **« Ouvrir la vue joueurs »** : une seconde fenêtre s'ouvre
(`?view=player`). Fais-la glisser sur la TV et passe-la en plein écran (bouton ⛶ ou
`F11`). Tu peux aussi ouvrir directement `http://localhost:8000/?view=player` sur la
machine reliée à la TV — la synchro passe par le navigateur, donc les deux fenêtres
doivent tourner **dans le même navigateur sur la même machine**.

## Utilisation

1. **+ Ajouter une carte** (ou glisser-déposer des images dans la zone de la barre
   latérale). Chaque carte est une scène tactique. Sélectionne-la, puis
   **« Présenter aux joueurs »** pour l'envoyer sur la TV. Au survol d'une ligne :
   **⧉** duplique la carte (grille, tokens, brouillard, suivi d'initiative) ;
   **✕** la supprime (avec confirmation) — si elle était présentée, la vue joueurs
   repasse en attente.
   Les images trop grandes (carte > 2560 px, token > 512 px) sont **réduites
   automatiquement** à l'import pour économiser l'espace de stockage.
2. **🚫 Masquer joueurs** (barre du haut) : bascule la vue joueurs en **écran noir**
   pendant que tu prépares la suite ; re-clique (**👁 Afficher joueurs**) pour révéler.
   L'état est conservé au rechargement.
3. **⚙ Grille** (barre d'outils) : taille de case, **décalage X/Y**, **couleur**,
   **opacité**, **épaisseur**, **sous-grille** (×2 à ×5, tracé fin et discret),
   aimantation (sur la sous-grille quand elle est active), « visible par les joueurs ».
   **Calibrer** :
   trace la diagonale d'une case sur la carte (un carré d'aperçu + la taille en pixels
   s'affichent pendant le tracé). Avec l'outil **▦ Grille** de la barre d'outils :
   **glisser (clic gauche)** déplace la grille sur la carte, **glisser vers le haut /
   bas avec le clic droit** ajuste la taille des cases.
4. **Tokens** — la barre latérale gauche affiche, sous les cartes, la **liste des
   tokens de la scène**. Pour ajouter un token :
   - **+ Ajouter un token** (sous la liste) : pose un disque au centre de la vue ;
   - ou outil **⛃ Token** puis clic sur la carte à l'endroit voulu ;
   - ou un **modèle** : sous « + Ajouter un token », une puce par modèle enregistré
     (couleur / vignette + nom). Clic = pose un token pré-rempli (nom, PV, couleur,
     type, initiative, DEF, ATK, DM, taille, image, états). Pour créer un modèle :
     ⚙ d'un token →
     **⭐ Enregistrer comme modèle**. Au survol d'une puce : **✎** ouvre un panneau
     d'édition (tous les champs du modèle, apparence et états compris), **✕** le
     supprime. Les modèles sont partagés entre toutes les scènes et inclus dans
     l'export.
   Un nouveau token n'a ni nom, ni type, ni initiative, ni DEF, ni PV : sur sa ligne,
   **+ nom**, **+ type**, **+ init**, **+ DEF** (défense / CA) et **+ PV** les ajoutent
   en un clic. Une fois définis : le nom s'édite via ⚙, l'initiative et la DEF dans de
   petits champs, le type via un badge **PJ / PNJ** (clic = bascule ; bordure colorée
   à gauche). Cliquer la
   **pastille / vignette** ouvre un menu pour choisir une image (bibliothèque ou
   import) ou revenir au disque.
   Ligne 2 : **⚙** (propriétés), **👁** visibilité joueurs, **✕** supprimer, barre de
   PV + PV modifiables, boutons **−/+** appliquant le **montant ±** en haut de la liste.
   Ligne 3 (seulement si l'un des deux est renseigné) : **ATK** (bonus d'attaque, texte
   libre : `+4`, ou `+4 / +6` pour une attaque multiple) et **DM** (dégâts en notation de dés — `2d6`, `1d8 + 3`), tous deux
   modifiables sur place. On les renseigne via **⚙** ou un modèle de créature ; une
   saisie de DM hors notation de dés est signalée en doré, mais jamais refusée.
   Comme la DEF, ce sont des infos MJ, jamais transmises aux joueurs.
   Cliquer la ligne (ou le token sur la carte) le **sélectionne** et **centre la carte
   dessus** — sans ouvrir de fenêtre.
   - **Sélection multiple** : **Ctrl/⌘ + clic** (sur la carte ou dans la liste) ajoute
     ou retire un token de la sélection ; **Maj + clic** dans la liste sélectionne une
     plage ; **Maj + glisser** sur une zone vide de la carte trace un rectangle de
     sélection (ajoute à la sélection si Maj est maintenu). Quand plusieurs tokens sont
     sélectionnés, un panneau **édition groupée** remplace les propriétés : dégâts /
     soin, type, taille, initiative, DEF, PV max, couleur, visibilité joueurs, PV vus
     par les joueurs, **duplication** et suppression — appliqués à tous d'un coup (mettre
     PV max à 0 retire les PV). Glisser un token sélectionné déplace
     **tout le groupe** en gardant la formation. **Ctrl/⌘ + D** duplique la sélection
     (copies décalées d'une case, tout est repris : PV, initiative, états…).
     `Suppr` supprime toute la sélection, `Échap` la vide. **`Ctrl/⌘ + Z`** restaure
     le(s) dernier(s) token(s) supprimé(s) (tout est repris).
   - **Tri** (menu en haut de la liste, mémorisé) : *initiative décroissante* (les
     tokens sans valeur en bas) ou *type puis nom* (PJ d'abord, puis PNJ, par ordre
     alphabétique). Le tri n'affecte que la liste, pas l'empilement des tokens sur la carte.
   - **Propriétés** — s'ouvre **uniquement via l'engrenage ⚙** de la ligne : nom,
     type, initiative, DEF, couleur, taille, PV / PV max, **Apparence** (disque plein ou une
     image importée), « PV vus par les joueurs » (*masqués* / *barre seule* /
     *barre + chiffres* ; le MJ voit toujours les chiffres), **États**, **Dupliquer**.
   - **États** (dans les propriétés) : une rangée d'icônes prédéfinies (poison,
     étourdi, endormi, en feu, saigne, à terre, entravé, protégé, hâté, ralenti) —
     clic pour appliquer / retirer — plus **＋** pour un état personnalisé (emoji ou
     texte court). Les états apparaissent en petites pastilles au bord du token, sur
     la régie **et** la vue joueurs.
   - À 0 PV, le token est grisé avec une croix rouge.
5. Outils **🔦 Révéler** / **🌫 Cacher** : peins le brouillard au pinceau (un cercle
   d'aperçu suit le curseur, vert pour révéler, rouge pour cacher). Le réglage de
   taille, les boutons **tout révéler / tout cacher** et **↶ annuler** (revient sur le
   dernier coup de pinceau, aussi avec **Ctrl+Z** ; une douzaine de niveaux)
   n'apparaissent dans la barre d'outils que quand un de ces deux outils est
   sélectionné.

La barre d'outils est une bande d'icônes : ✋ déplacer/sélectionner · 🔦 révéler ·
🌫 cacher · ⛃ token · ▦ grille · 📏 règle de mesure · 📺 cadrage joueurs · ⚙ réglages
de grille (survole pour l'infobulle).

**Règle de mesure** : active/désactive l'outil avec **Ctrl+Alt+M** (ou le bouton 📏),
puis glisse sur la carte. La distance s'affiche en cases — en cases de grille
(diagonale = 1) et, entre parenthèses, à vol d'oiseau. L'outil reste actif pour
plusieurs mesures ; `Ctrl+Alt+M` à nouveau ou `Échap` pour quitter. Les extrémités
s'aimantent si l'aimantation de la grille est active.

### 📺 Cadrage de la vue joueurs

Par défaut, la vue joueurs ajuste **toute la carte** à l'écran — ce qui laisse des
bandes noires quand la battlemap n'est pas au format de la TV. L'outil **📺** permet
de choisir la portion montrée aux joueurs :

- **trace un rectangle** sur la carte : c'est ce que verront les joueurs (le reste de
  la carte est grisé sur ta régie pendant le tracé) ;
- ou **🎯 Ma vue** : reprend la portion de carte actuellement visible dans ta régie ;
- **🗺 Toute la carte** revient au comportement par défaut.

Le cadre est enregistré avec la scène et diffusé en direct. `Échap` quitte l'outil.
Une fois l'outil quitté, **le contour du cadre reste affiché** sur ta régie, en pointillé
discret (jamais sur la vue joueurs), pour toujours savoir ce qui est montré. Si l'écran
des joueurs n'a pas la forme du cadre, ils voient un peu plus de carte sur deux bords
opposés : le cadre est ce qu'ils voient **au minimum**.

**Déplacement fluide** : sur la vue joueurs, les tokens **glissent** vers leur nouvelle
position au lieu de sauter — plus lisible sur un grand écran. (Respecte le réglage
système « réduire les animations ».)

### Suivi d'initiative (ordre de jeu)

Le bouton **⚔️** en haut de la liste des tokens ouvre un **bandeau d'ordre de jeu**
en bas de la carte : les tokens ayant une initiative, triés du plus haut au plus bas,
avec le **tour courant en surbrillance** et un **chevron doré** au-dessus du token
concerné sur la carte.

- **◀ / ▶** (ou la touche **N** pour « suivant ») changent de combattant ; le compteur
  **Round** s'incrémente quand on repasse en haut de l'ordre.
- **Clic sur un combattant** = passer directement à son tour.
- **👁** dans le bandeau : affiche l'ordre de jeu **sur la vue joueurs** (les tokens
  cachés y apparaissent comme « ? »). Sans ça, seul le MJ voit le suivi.

Rien n'est automatique : à toi d'avancer les tours. L'état (tour, round, affichage
joueurs) est enregistré avec la scène.

**Molette de la souris** sur n'importe quel champ numérique ou curseur (PV, initiative,
taille de case, pinceau…) : ajuste la valeur d'un cran.

**Ping** : double-clique sur une zone **vide** de la carte pour faire apparaître un
repère animé « regarde ici » — visible sur ta régie et sur la vue joueurs.

**Double-clic sur un token** (avec l'outil ✋) : ouvre directement ses propriétés,
sans passer par le ⚙ de la liste. Pas de ping dans ce cas — il désignerait la case aux
joueurs. Avec les autres outils, le double-clic reste un ping.

Une fois la carte présentée, chaque déplacement de token, coup de pinceau ou dégât
est répercuté en direct sur la vue joueurs.

### 📝 Notes du MJ

Bouton **📝** de la barre d'outils (ou `Ctrl+Alt+B`) : un panneau listant les notes de
la **carte ouverte**. **+ Nouvelle note** en ajoute une ; chacune a un titre et un
corps de texte, s'affiche **repliée par défaut** et se déplie d'un clic sur son
en-tête, se réordonne en la glissant et se
supprime par **✕** (avec confirmation). Tout s'enregistre tout seul pendant la frappe.
**Glisse la barre de titre « Notes » pour déplacer le panneau**, et la poignée du
coin bas-droit pour le redimensionner (minimum 200 × 150). Position et taille sont
retenues, y compris d'une session à l'autre.

Les notes appartiennent à la carte : elles suivent sa duplication, disparaissent avec
elle, et sont incluses dans l'export. **Elles ne sont jamais transmises à la vue
joueurs** — la synchronisation n'envoie que la grille, les tokens, le brouillard, le
cadrage, l'initiative et les pings.

### Decks
**+ Nouveau deck**, puis glisse les vignettes vers le deck. Double-clic sur un nom de
deck ou de scène pour le renommer. La barre de recherche filtre par nom. Un deck qui
contient beaucoup de cartes défile sur lui-même : les autres decks restent visibles.

**Réordonner les decks** : glisse l'en-tête d'un deck au-dessus ou au-dessous d'un
autre. « Sans deck » reste toujours en tête.

**Sélectionner plusieurs cartes** (mêmes gestes que la liste des tokens) :

| Geste | Effet |
|---|---|
| Clic | Sélectionne cette carte seule et l'ouvre |
| `Ctrl`/`Cmd` + clic | Ajoute ou retire une carte de la sélection |
| `Maj` + clic | Sélectionne toute la plage depuis la carte ouverte, y compris d'un deck à l'autre |
| `Échap` | Revient à la seule carte ouverte |

Glisse ensuite le groupe vers un autre deck : les cartes gardent leur ordre relatif.
Les boutons **⧉** et **✕** d'une carte sélectionnée agissent sur tout le groupe — la
suppression demande une seule confirmation, qui annonce le nombre de cartes.

### Raccourcis clavier (régie)
| Touche | Action |
|---|---|
| `Ctrl` + `Alt` + `V` | Outil déplacer / sélectionner |
| `Ctrl` + `Alt` + `R` | Pinceau révéler |
| `Ctrl` + `Alt` + `H` | Pinceau cacher |
| `Ctrl` + `Alt` + `T` | Outil poser un token |
| `Ctrl` + `Alt` + `A` | Ajouter un token au centre |
| `↑` `↓` `←` `→` | Décaler d'une case le(s) token(s) sélectionné(s) |
| `Ctrl` + `Alt` + `M` | Règle de mesure (activer / désactiver) |
| `Ctrl` + `Alt` + `N` | Combattant suivant (suivi d'initiative) |
| `Ctrl`/`⌘` + `D` | Dupliquer le(s) token(s) sélectionné(s) |
| `Ctrl` + `Alt` + `G` | Ouvrir/fermer le panneau ⚙ Grille |
| `Ctrl` + `Alt` + `B` | Ouvrir/fermer le panneau 📝 Notes |
| `Ctrl` + `Alt` + `F` | Ajuster la vue |
| `Espace` + glisser | Déplacer la vue |
| molette | Zoom |
| double-clic sur une zone vide | Ping (repère « regarde ici ») |
| double-clic sur un token (outil ✋) | Ouvrir ses propriétés |
| `Ctrl`/`⌘` + `Z` | Annuler : dernier coup de pinceau de brouillard ou suppression de token |
| `Ctrl`/`⌘` + clic · `Maj` + clic · `Maj` + glisser | Sélection multiple de tokens |
| `Suppr` | Supprimer le(s) token(s) sélectionné(s) |
| `Échap` | Vider la sélection / fermer les panneaux |

## Données & sauvegarde

Tout est stocké dans le navigateur (IndexedDB, origine `http://localhost:8000`).
- Garde le **même port** d'une session à l'autre, sinon les données ne sont pas
  retrouvées.
- L'espace utilisé s'affiche dans la barre du haut ; il **passe en doré** avec une
  infobulle quand le stockage se remplit (au-delà de ~1,5 Go ou 80 % du quota du
  navigateur) — pense alors à **exporter une sauvegarde**.
- **« Vider tout »** efface tout (avec confirmation).
- Vider les données de navigation du site supprime aussi les scènes.

### Exporter / Importer

En bas de la liste des cartes : **⬇ Exporter** télécharge un fichier `.json`
autoportant contenant **toutes** les cartes, decks et tokens (images comprises).
**⬆ Importer** restaure depuis un tel fichier — il **remplace** l'intégralité des
données actuelles (confirmation demandée).

À faire régulièrement : c'est la seule vraie sauvegarde, et le seul moyen de passer
ta prep d'une machine (ou d'un navigateur) à une autre. Un gros fichier est normal :
il embarque les images en clair.

## Navigateurs

Testé sur Chrome / Firefox. **Safari ne gère pas IndexedDB de façon fiable en
local** — utilise Chrome ou Firefox.

## Structure du code

```
index.html      point d'entrée (régie, vue joueurs, accueil)
style.css
serve.sh / serve.bat / serve.py   serveur statique local sans cache (Unix / Windows)
js/
  main.js       langue + routage de rôle
  i18n.js       traductions (fr / en / es) + sélecteur
  db.js         IndexedDB (decks, scenes, tokenLibrary, meta)
  sync.js       BroadcastChannel entre les deux fenêtres
  import.js     import d'images (cartes, tokens) + vignettes
  backup.js     export / import JSON de toute la campagne
  stage.js      caméra pan/zoom + rendu image / grille / tokens / brouillard
  fog.js        masque de brouillard (pinceau, gomme, annulation)
  gm.js         écran régie : point d'entrée (initGM)
  gm/           écran régie, un module par zone : state (état partagé S), scene
                (scène ouverte, sauvegarde, diffusion), topbar, sidebar, toolbar,
                combat, fog (brouillard + Ctrl+Z), tokens, token-list, canvas,
                templates, notes, panels, keyboard, ui (dialogues, bulle d'aide)
  model/        logique pure, sans DOM, typée en JSDoc : types, combat, tokens,
                scenes, fog-history, undo, cof1 (moteur de règles des fiches COF1),
                cof1-pack (pack de règles importé)
  player.js     écran vue joueurs
tests/          tests du modèle de données (node --test tests/*.test.js)
tools/cof1-pack.mjs  génère le pack de règles COF1 depuis un dossier fiche_persos_CO
jsconfig.json   vérification de types sans build : tsc -p jsconfig.json
```

Ajoute `?debug` à l'URL pour exposer l'état interne sur `window.__mj`.

Aucune dépendance ni étape de build : les tests utilisent le lanceur intégré à
Node.js (≥ 20), et `tsc` (TypeScript) vérifie les fichiers marqués `// @ts-check`.

## Pack de règles COF1

Les calculs des fiches COF1 (DEF, PV, attaques, points de capacité…) sont dans
le dépôt, mais pas les données du jeu (races, profils, Voies, capacités), qui
sont sous droits Black Book Éditions. Chacun les fournit depuis sa propre copie :

```bash
node tools/cof1-pack.mjs ~/chemin/vers/fiche_persos_CO cof1-regles.json
```

Le fichier produit est pour un usage personnel : ne le publiez pas
(`cof1-regles*.json` est ignoré par git).

Pour le catalogue d'objets des fiches (prix, matériel, montures), ajoutez un
fichier d'objets au format `regie-du-mj/cof1-objets` saisi depuis votre livre :

```bash
node tools/cof1-pack.mjs ~/chemin/vers/fiche_persos_CO cof1-regles.json --objets cof1-objets.json
```

Les objets créés dans l'app (bouton « + Nouvel objet » du catalogue) restent
sur la machine (localStorage), comme le pack ; chaque fiche garde une copie des
objets de son inventaire. Une arme, une armure ou un bouclier coché « Équipé »
entre dans le calcul de la fiche (DEF, attaque et DM).

## Licence

**La Régie du MJ** — Copyright © 2026 Sébastien Guizard.

Ce programme est un logiciel libre : vous pouvez le redistribuer et/ou le modifier
selon les termes de la **GNU General Public License** telle que publiée par la Free
Software Foundation, soit la version 3 de la Licence, soit (à votre gré) toute version
ultérieure. Il est distribué sans aucune garantie. Voir le fichier [LICENSE](LICENSE)
pour le texte complet, ou <https://www.gnu.org/licenses/>.

*This program is free software: you can redistribute it and/or modify it under the
terms of the GNU General Public License as published by the Free Software Foundation,
either version 3 of the License, or (at your option) any later version. See
[LICENSE](LICENSE).*
