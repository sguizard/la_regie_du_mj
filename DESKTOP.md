# Application de bureau (Tauri 2 + TypeScript) — socle

> Travail en cours. L'app web historique (`serve.py` / `serve.sh`, sans build)
> fonctionne toujours exactement comme avant : rien de ce qui suit n'est
> nécessaire pour l'utiliser.

## Ce que fait le socle

- **Coque Tauri 2** (`src-tauri/`) : une fenêtre native qui s'ouvre sur la page
  d'accueil (régie ou vue joueurs) et héberge
  l'app existante (`index.html` + `js/*.js`, rendu Canvas inchangé).
- **Vue joueurs dans une fenêtre native séparée** : le bouton « Ouvrir la vue
  joueurs » crée la fenêtre `player` (déplaçable sur un 2ᵉ écran / la TV,
  plein écran natif avec ⛶, F11 ou Échap pour sortir). Fermer la régie ferme
  la vue joueurs.
- **Synchro entre fenêtres** par les événements Tauri au lieu de
  BroadcastChannel (`src/desktop/transport.ts`), même protocole de messages
  que `js/sync.js` ; les Blob (masque de brouillard) passent en base64.
- **Vite + TypeScript** : Vite sert l'app telle quelle et injecte
  `src/desktop/boot.ts` avant le premier module de chaque page. Le nouveau
  code est en TypeScript strict ; l'ancien JS est porté progressivement.
- Prévu pour d'autres fenêtres (`tokens.html` → fenêtre `tokens`) : voir
  `KNOWN_WINDOWS` dans `src/desktop/windows.ts`.

## Prérequis

- Node.js ≥ 20 et Rust stable (≥ 1.92).
- Dépendances système de Tauri : <https://tauri.app/start/prerequisites/>
  (Linux : `libwebkit2gtk-4.1-dev`, `libgtk-3-dev`, `librsvg2-dev`…).

## Commandes

```sh
npm install
npm run app:dev     # app de bureau avec rechargement à chaud
npm run app:build   # installeurs dans src-tauri/target/release/bundle/
npm run dev         # même app dans un navigateur (http://localhost:1420), synchro BroadcastChannel
npm run typecheck   # tsc --noEmit
```

## Organisation

```
src/desktop/boot.ts        branchement sur Tauri (no-op hors Tauri)
src/desktop/transport.ts   synchro par événements Tauri
src/desktop/windows.ts     fenêtres secondaires natives (interception de window.open)
src/desktop/fullscreen.ts  plein écran natif
src/desktop/dragdrop.ts    fichiers glissés depuis le bureau (relayés à la page)
src-tauri/                 cœur Rust (fenêtres, futures commandes natives)
```

## Limites connues

- Les données restent dans l'IndexedDB de la webview : elles sont **séparées**
  de celles du navigateur (export JSON depuis le navigateur puis import dans
  l'app pour les récupérer). Le stockage sur disque arrive par ailleurs.
- Cible : Linux uniquement (WebKitGTK). Windows et macOS gardent la version
  `serve.py`.
- Release : sur un tag `v*`, le workflow `release.yml` construit aussi
  `…-linux-desktop.deb` et `…-linux-desktop.AppImage` (version = tag).
