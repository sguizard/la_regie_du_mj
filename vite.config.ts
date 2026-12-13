// La Régie du MJ — Copyright (C) 2026 Sébastien Guizard — GPL-3.0-or-later
// Vite sert l'application telle quelle (index.html + js/*.js) et ajoute, côté
// bureau, le module TypeScript qui branche l'app sur Tauri (src/desktop/boot.ts).
// Le mode historique (serve.py, sans build) reste inchangé : ce module n'est
// injecté que par Vite.
import { existsSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig, type Plugin } from 'vite';

const BOOT = '<script type="module" src="/src/desktop/boot.ts"></script>';

// boot.ts doit s'exécuter avant le premier module de chaque page (il installe
// le transport de synchro) : on l'insère juste avant le premier <script type="module">.
const injectDesktopBoot = (): Plugin => ({
  name: 'mj-desktop-boot',
  transformIndexHtml: {
    order: 'pre',
    handler: (html) => {
      const i = html.indexOf('<script type="module"');
      return i < 0 ? html.replace('</head>', `  ${BOOT}\n</head>`) : `${html.slice(0, i)}${BOOT}\n  ${html.slice(i)}`;
    },
  },
});

// Chaque page .html à la racine (index.html, tokens.html…) est une entrée du build.
const root = import.meta.dirname;
const pages = Object.fromEntries(
  readdirSync(root)
    .filter((f) => f.endsWith('.html') && existsSync(resolve(root, f)))
    .map((f) => [f.replace(/\.html$/, ''), resolve(root, f)]),
);

export default defineConfig({
  plugins: [injectDesktopBoot()],
  clearScreen: false,
  server: { port: 1420, strictPort: true, watch: { ignored: ['**/src-tauri/**'] } },
  envPrefix: ['VITE_', 'TAURI_ENV_'],
  build: {
    outDir: 'dist-web',
    emptyOutDir: true,
    target: 'es2022',
    sourcemap: !!process.env.TAURI_ENV_DEBUG,
    rollupOptions: { input: pages },
  },
});
