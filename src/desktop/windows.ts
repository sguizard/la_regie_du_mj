// La Régie du MJ — Copyright (C) 2026 Sébastien Guizard — GPL-3.0-or-later
// ===== Fenêtres secondaires natives (vue joueurs, atelier de tokens…) =====
// Le code web ouvre ses fenêtres secondaires par window.open(url, nom) et lit
// ensuite `.closed` sur le résultat. Dans Tauri, window.open n'ouvre pas de
// fenêtre de l'app : on l'intercepte pour les URL connues ci-dessous, on crée
// (ou ramène devant) une WebviewWindow, et on rend un objet qui imite ce que
// le code appelant utilise. Les autres URL passent au window.open d'origine.
//
// Ajouter une fenêtre = une entrée dans KNOWN_WINDOWS + son label dans
// src-tauri/capabilities/default.json.

import { emitTo } from '@tauri-apps/api/event';
import { getCurrentWebviewWindow, WebviewWindow } from '@tauri-apps/api/webviewWindow';

/** Événement reçu par une fenêtre déjà ouverte pour charger une autre URL (voir boot.ts). */
export const NAVIGATE_EVENT = 'mj-navigate';

interface WindowSpec {
  label: string;
  /** Reconnaît l'URL passée à window.open (résolue sur location.href). */
  matches(url: URL): boolean;
  /** URL chargée dans la fenêtre native (relative à la racine de l'app). */
  urlFor(requested: URL): string;
  /** Recharger une fenêtre déjà ouverte si l'URL demandée porte des paramètres. */
  reloadWithParams?: boolean;
  title: string;
  width: number;
  height: number;
}

/** Écoute, dans une fenêtre secondaire, les demandes de rechargement avec une autre URL. */
export function listenNavigate(): void {
  void getCurrentWebviewWindow().listen<string>(NAVIGATE_EVENT, (e) => location.assign(e.payload));
}

const pageIs = (url: URL, page: string) => url.pathname.replace(/^.*\//, '') === page;

export const KNOWN_WINDOWS: WindowSpec[] = [
  {
    label: 'player',
    matches: (u) => u.searchParams.get('view') === 'player',
    urlFor: () => 'index.html?view=player',
    title: 'La Régie du MJ — Joueurs',
    width: 1280,
    height: 800,
  },
  {
    // Atelier de tokens (fil « outil séparé de création de tokens »).
    label: 'tokens',
    matches: (u) => pageIs(u, 'tokens.html'),
    // ?tpl=<id> ouvre directement un modèle : on le transmet, et on recharge
    // la fenêtre si elle est déjà ouverte.
    urlFor: (u) => `tokens.html${u.search}`,
    reloadWithParams: true,
    title: 'La Régie du MJ — Atelier de tokens',
    width: 1100,
    height: 800,
  },
  {
    // Fiche de personnage seule (fil « création des fiches perso ») :
    // sheet.html?id=<fiche> ; une seule fenêtre, rechargée sur la fiche demandée.
    label: 'sheet',
    matches: (u) => pageIs(u, 'sheet.html'),
    urlFor: (u) => `sheet.html${u.search}`,
    reloadWithParams: true,
    title: 'La Régie du MJ — Fiche de personnage',
    width: 900,
    height: 1000,
  },
  {
    // Ordre de combat (suivi d'initiative) dans sa propre fenêtre.
    label: 'combat',
    matches: (u) => pageIs(u, 'combat.html'),
    urlFor: () => 'combat.html',
    title: 'La Régie du MJ — Ordre de combat',
    width: 480,
    height: 720,
  },
];

/** Ce que le code web attend de la valeur de retour de window.open. */
export interface WindowHandle {
  readonly closed: boolean;
  focus(): void;
  close(): void;
}

class NativeWindow implements WindowHandle {
  private win: WebviewWindow | null = null;
  private open = false;

  constructor(private readonly spec: WindowSpec) {}

  get closed(): boolean {
    return !this.open;
  }
  focus(): void {
    void this.win?.setFocus();
  }
  close(): void {
    void this.win?.close();
  }

  async show(requested: URL): Promise<void> {
    const url = this.spec.urlFor(requested);
    // Peut exister déjà (ex. rechargement de la régie, fenêtre restée ouverte).
    const existing = await WebviewWindow.getByLabel(this.spec.label);
    if (existing) {
      this.track(existing);
      if (this.spec.reloadWithParams && requested.search) {
        await emitTo(this.spec.label, NAVIGATE_EVENT, url);
      }
      await existing.unminimize();
      await existing.setFocus();
      return;
    }
    const { label, title, width, height } = this.spec;
    // Glisser-déposer natif actif : les fichiers déposés sont relayés à la
    // page par src/desktop/dragdrop.ts.
    const w = new WebviewWindow(label, { url, title, width, height, minWidth: 480, minHeight: 320 });
    void w.once('tauri://error', (e) => {
      this.open = false;
      console.error(`[mj] fenêtre « ${label} » impossible à créer`, e.payload);
    });
    this.track(w);
  }

  private track(w: WebviewWindow): void {
    this.open = true;
    if (this.win === w) return;
    this.win = w;
    void w.once('tauri://destroyed', () => {
      if (this.win !== w) return;
      this.open = false;
      this.win = null;
    });
  }
}

const handles = new Map<string, NativeWindow>();

export function openNativeWindow(spec: WindowSpec, requested: URL): WindowHandle {
  let h = handles.get(spec.label);
  if (!h) handles.set(spec.label, (h = new NativeWindow(spec)));
  void h.show(requested);
  return h;
}

/**
 * Intercepte window.open pour les URL de KNOWN_WINDOWS. Le 3ᵉ argument
 * (« popup,width=… ») est ignoré : la taille vient de KNOWN_WINDOWS.
 */
export function patchWindowOpen(): void {
  const native = window.open.bind(window);
  window.open = ((url?: string | URL, target?: string, features?: string) => {
    if (url !== undefined) {
      const resolved = new URL(String(url), location.href);
      const spec = KNOWN_WINDOWS.find((s) => s.matches(resolved));
      if (spec) return openNativeWindow(spec, resolved) as unknown as Window;
    }
    return native(url, target, features);
  }) as typeof window.open;
}
