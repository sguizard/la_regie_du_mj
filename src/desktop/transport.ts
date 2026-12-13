// La Régie du MJ — Copyright (C) 2026 Sébastien Guizard — GPL-3.0-or-later
// ===== Transport de synchro régie <-> vue joueurs via les événements Tauri =====
// Remplace BroadcastChannel dans l'app de bureau : chaque fenêtre native a sa
// propre webview, et BroadcastChannel entre webviews n'est pas garanti sur les
// trois moteurs (WebView2, WKWebView, WebKitGTK). Les événements Tauri passent
// par le cœur Rust et fonctionnent partout.
//
// Les événements Tauri sont sérialisés en JSON : les Blob (masque de brouillard)
// sont encodés en base64 à l'envoi et reconstruits à la réception. Envoi et
// réception sont chaînés pour garder l'ordre des messages malgré l'encodage
// asynchrone (un fogStroke ne doit pas doubler le fog qui le précède).

import { emit, listen, type UnlistenFn } from '@tauri-apps/api/event';
import { getCurrentWebviewWindow } from '@tauri-apps/api/webviewWindow';

export const SYNC_EVENT = 'mj-sync';

/** Interface attendue par js/sync.js (sous-ensemble de BroadcastChannel). */
export interface SyncTransport {
  postMessage(msg: unknown): void;
  onmessage: ((ev: { data: unknown }) => void) | null;
  close(): void;
}

interface Envelope {
  from: string;
  data: unknown;
}

interface EncodedBlob {
  __mjBlob: string; // base64
  type: string;
}

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && Object.getPrototypeOf(v) === Object.prototype;

const isEncodedBlob = (v: unknown): v is EncodedBlob =>
  isPlainObject(v) && typeof v.__mjBlob === 'string' && typeof v.type === 'string';

async function blobToBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let bin = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    bin += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(bin);
}

function base64ToBlob(b64: string, type: string): Blob {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type });
}

/** Remplace récursivement les Blob par leur forme base64. */
export async function encode(v: unknown): Promise<unknown> {
  if (v instanceof Blob) return { __mjBlob: await blobToBase64(v), type: v.type } satisfies EncodedBlob;
  if (Array.isArray(v)) return Promise.all(v.map(encode));
  if (isPlainObject(v)) {
    const out: Record<string, unknown> = {};
    for (const [k, val] of Object.entries(v)) out[k] = await encode(val);
    return out;
  }
  return v;
}

/** Inverse de encode(). */
export function decode(v: unknown): unknown {
  if (isEncodedBlob(v)) return base64ToBlob(v.__mjBlob, v.type);
  if (Array.isArray(v)) return v.map(decode);
  if (isPlainObject(v)) {
    const out: Record<string, unknown> = {};
    for (const [k, val] of Object.entries(v)) out[k] = decode(val);
    return out;
  }
  return v;
}

export function createTauriTransport(): SyncTransport {
  const self = getCurrentWebviewWindow().label;
  let sendChain: Promise<void> = Promise.resolve();
  let unlisten: UnlistenFn | null = null;
  let closed = false;

  const transport: SyncTransport = {
    onmessage: null,
    postMessage(msg) {
      if (closed) return;
      // Copie immédiate, comme BroadcastChannel : gm.js peut modifier l'objet
      // (tokens…) avant que l'encodage asynchrone ne le lise.
      const snapshot = structuredClone(msg);
      sendChain = sendChain
        .then(async () => {
          const env: Envelope = { from: self, data: await encode(snapshot) };
          await emit(SYNC_EVENT, env);
        })
        .catch((err) => console.error('[mj-sync] envoi impossible', err));
    },
    close() {
      closed = true;
      unlisten?.();
      unlisten = null;
    },
  };

  void listen<Envelope>(SYNC_EVENT, (ev) => {
    // emit() est global : comme BroadcastChannel, on ignore ses propres messages.
    if (ev.payload.from === self) return;
    transport.onmessage?.({ data: decode(ev.payload.data) });
  }).then((fn) => {
    if (closed) fn();
    else unlisten = fn;
  });

  return transport;
}
