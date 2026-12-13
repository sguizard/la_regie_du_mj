// La Régie du MJ — Copyright (C) 2026 Sébastien Guizard — GPL-3.0-or-later
// ===== Branchement de l'app web sur Tauri =====
// Chargé avant js/main.js (voir vite.config.ts). Ne fait rien dans un
// navigateur ordinaire : `npm run dev` reste utilisable sans Tauri.

import { isTauri } from '@tauri-apps/api/core';
import { createTauriTransport, type SyncTransport } from './transport';
import { listenNavigate, patchWindowOpen } from './windows';
import { patchFullscreen } from './fullscreen';
import { relayNativeFileDrops } from './dragdrop';

declare global {
  interface Window {
    /** Fabrique de transport lue par js/sync.js ; absente = BroadcastChannel. */
    __MJ_TRANSPORT__?: () => SyncTransport;
  }
}

if (isTauri()) {
  window.__MJ_TRANSPORT__ = createTauriTransport;
  patchWindowOpen();
  listenNavigate();
  patchFullscreen();
  relayNativeFileDrops();
  document.documentElement.classList.add('is-desktop');
}
