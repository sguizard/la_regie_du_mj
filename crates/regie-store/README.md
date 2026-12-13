# regie-store

Stockage d'une campagne de La Régie du MJ **dans un dossier sur disque**, à la place
d'IndexedDB. Crate Rust indépendante de Tauri : la coque Tauri l'appelle depuis ses
commandes (une `Campaign` derrière un `Mutex`).

## Le dossier de campagne

```text
Ma campagne.regie/
  campaign.sqlite        base SQLite (WAL) : tout sauf les images
  images/ab/ab12….png    cartes, vignettes, tokens ; nom = SHA-256 du contenu
```

Le dossier se copie, se sauvegarde ou se synchronise tel quel (fermer la régie avant :
SQLite en WAL écrit aussi `campaign.sqlite-wal` pendant l'utilisation).

Tables (détail dans `src/schema.rs`) : `meta`, `images`, `decks`, `scenes`, `tokens`,
`notes`, `fog_tiles`, `token_library`, `templates`, `sheets`.

## Sauvegardes incrémentales

En v1.4, `persistCurrentScene()` réécrivait la scène entière (tokens, grille, combat) et
réencodait le PNG complet du brouillard à chaque modification. Ici :

| Action dans la régie            | Écriture                                          |
|---------------------------------|---------------------------------------------------|
| déplacer / modifier un token    | `put_tokens(scene, [token])` : 1 ligne            |
| changer la grille, le combat…   | `patch_scene(scene, {grid})` : 1 champ            |
| coup de pinceau de brouillard   | `put_fog_tiles(scene, tuiles touchées)`           |
| tout révéler / tout cacher      | `fog_fill(scene, 255 / 0)` : aucune tuile écrite  |
| éditer une note                 | `put_note(scene, note)` : 1 ligne                 |
| dupliquer une carte             | `duplicate_scene` : copie SQL, aucune image copiée|

### Brouillard en tuiles

Le masque garde la convention de `js/fog.js` (alpha 255 = révélé, ≤ 2048 px de côté).
Il est découpé en tuiles de 256×256 px (64 au plus). Une tuile absente vaut
`scenes.fog_base` ; une tuile uniforme coûte un octet ; les autres sont l'alpha brut
compressé zlib. L'interface garde le rectangle sali par le pinceau, et à la fin du trait
envoie, pour chaque tuile touchée, `getImageData` réduit au canal alpha
(`{ tx, ty, alpha }`, `alpha.length = largeur × hauteur` de la tuile, plus petite au bord
droit et en bas). `fog_png(scene)` rend le masque complet en PNG pour la vue joueurs.

## Import d'une sauvegarde v1.4

`import_backup_file(json, dossier, nom)` lit le fichier JSON de « Exporter la campagne »
(`regie-du-mj/backup`, version 1) et crée un nouveau dossier. L'import se fait dans
`<dossier>.import-partiel` puis est renommé : un échec ne laisse rien. Les données
abîmées (image illisible, token sans id ou en double, deck disparu) sont ignorées ou
corrigées et listées dans `ImportReport.warnings`.

## Choix faits sans validation (à confirmer)

- **Rust + SQLite (rusqlite, SQLite embarquée)**, en suivant la piste Tauri 2.
- **Extension `.regie`** pour le dossier : simple convention, rien ne l'impose.
- **Tokens, modèles, fiches en JSON** dans une colonne : l'interface évolue encore, le
  schéma ne bloque pas l'ajout d'un champ. Les colonnes dédiées viendront pour ce qu'on
  doit chercher ou trier.
- **Taille du masque des cartes JPEG/WebP non déduite** à l'import (on ne lit l'en-tête
  que des PNG) : la régie appelle `set_fog_size` à la première ouverture.
- **Champs futurs de la sauvegarde** : `sheets` (fiches de PJ), `source` et `frame` dans
  `tokenLibrary` (outil de création de tokens). Noms annoncés par les fils concernés,
  `source` est supposé.
- Pas de verrou contre l'ouverture d'une même campagne par deux instances.
- La sauvegarde JSON est lue entièrement en mémoire (comme en v1.4).
- Pas encore d'export vers le JSON v1.4.

## Tests

```sh
cd crates/regie-store && cargo test
```
