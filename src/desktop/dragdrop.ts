// La Régie du MJ — Copyright (C) 2026 Sébastien Guizard — GPL-3.0-or-later
// ===== Fichiers glissés depuis le bureau =====
// Sous Linux, la webview ne remet pas les fichiers déposés à la page
// (dataTransfer.files vide). On laisse donc Tauri recevoir le glisser natif et
// on le rejoue dans la page sous forme d'événements HTML5 synthétiques
// (dragenter / dragover / dragleave / drop) portant de vrais File : le code
// existant (js/gm/sidebar.js, js/tokens.js…) n'a rien à changer.
//
// Les glisser internes à la page (decks, notes) ne passent pas par ici : ce
// sont des glisser HTML5 ordinaires.

import { invoke } from '@tauri-apps/api/core';
import { getCurrentWebview } from '@tauri-apps/api/webview';

const MIME: Record<string, string> = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif',
  webp: 'image/webp', avif: 'image/avif', bmp: 'image/bmp', svg: 'image/svg+xml',
  json: 'application/json',
};

const baseName = (p: string) => p.split(/[\\/]/).pop() || p;
const mimeOf = (p: string) => MIME[baseName(p).split('.').pop()?.toLowerCase() ?? ''] ?? '';

async function readFile(path: string): Promise<File> {
  const bytes = await invoke<ArrayBuffer>('read_dropped_file', { path });
  return new File([bytes], baseName(path), { type: mimeOf(path) });
}

/** DataTransfer « Files » : vide pendant le survol (types seulement), rempli au dépôt. */
function transfer(files: File[] = []): DataTransfer {
  const dt = new DataTransfer();
  // Pendant le survol on ne lit pas encore les fichiers ; un fichier vide
  // suffit pour que dataTransfer.types contienne « Files ».
  if (!files.length) dt.items.add(new File([], ''));
  for (const f of files) dt.items.add(f);
  dt.dropEffect = 'copy';
  return dt;
}

export function relayNativeFileDrops(): void {
  let target: Element | null = null;

  const fire = (type: string, el: Element | null, x: number, y: number, dt: DataTransfer, related: Element | null = null) =>
    el?.dispatchEvent(new DragEvent(type, {
      bubbles: true, cancelable: true, composed: true,
      clientX: x, clientY: y, dataTransfer: dt, relatedTarget: related,
    }));

  /** Suit l'élément survolé et émet dragenter / dragleave comme un navigateur. */
  const hover = (x: number, y: number): Element | null => {
    const el = document.elementFromPoint(x, y);
    if (el !== target) {
      fire('dragleave', target, x, y, transfer(), el);
      fire('dragenter', el, x, y, transfer(), target);
      target = el;
    }
    fire('dragover', el, x, y, transfer());
    return el;
  };

  void getCurrentWebview().onDragDropEvent(async (ev) => {
    const p = ev.payload;
    if (p.type === 'leave') {
      fire('dragleave', target, 0, 0, transfer(), null);
      target = null;
      return;
    }
    // Position physique, relative à la webview -> pixels CSS.
    const x = p.position.x / devicePixelRatio;
    const y = p.position.y / devicePixelRatio;
    if (p.type === 'enter' || p.type === 'over') {
      hover(x, y);
      return;
    }
    // drop
    const el = hover(x, y);
    target = null;
    let files: File[];
    try {
      files = await Promise.all(p.paths.map(readFile));
    } catch (err) {
      console.error('[mj] fichiers déposés illisibles', err);
      fire('dragleave', el, x, y, transfer(), null);
      return;
    }
    if (files.length) fire('drop', el, x, y, transfer(files));
  });
}
