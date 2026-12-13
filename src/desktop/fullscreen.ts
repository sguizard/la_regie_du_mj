// La Régie du MJ — Copyright (C) 2026 Sébastien Guizard — GPL-3.0-or-later
// ===== Plein écran natif =====
// gm.js et player.js basculent avec document.fullscreenElement /
// requestFullscreen / exitFullscreen. On les redirige vers le plein écran de la
// fenêtre native (fiable sur les trois OS, et c'est ce qu'on veut pour la vue
// joueurs sur un second écran ou une TV). Échap quitte le plein écran.

import { getCurrentWindow } from '@tauri-apps/api/window';

export function patchFullscreen(): void {
  const win = getCurrentWindow();
  let active = false;

  const set = async (on: boolean) => {
    await win.setFullscreen(on);
    active = on;
    document.dispatchEvent(new Event('fullscreenchange'));
  };

  // Resynchronise si l'OS change l'état (raccourci système, gestionnaire de fenêtres).
  void win.onResized(async () => {
    const now = await win.isFullscreen();
    if (now !== active) {
      active = now;
      document.dispatchEvent(new Event('fullscreenchange'));
    }
  });

  Object.defineProperty(document, 'fullscreenElement', {
    configurable: true,
    get: () => (active ? document.documentElement : null),
  });
  document.documentElement.requestFullscreen = () => set(true);
  document.exitFullscreen = () => set(false);

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && active) void set(false);
    if (e.key === 'F11') {
      e.preventDefault();
      void set(!active);
    }
  });
}
