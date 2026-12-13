// La Régie du MJ — Copyright (C) 2026 Sébastien Guizard — GPL-3.0-or-later
// ===== Régie : scène ouverte, persistance et diffusion à la vue joueurs =====

import * as db from '../db.js';
import { blobToBitmap, $, throttle } from '../util.js';
import * as combat from '../model/combat.js';
import * as sheets from '../sheets.js';
import { tokenMoves } from '../model/tokens.js';
import { S } from './state.js';
import { refreshStorage } from './topbar.js';
import { pruneSceneSel, renderSidebar } from './sidebar.js';
import { syncGridPanel, setTool, updateFrameGroupUI } from './toolbar.js';
import { combatState, renderInitiativeBar } from './combat.js';
import { expandedNotes, setNotesOpen } from './notes.js';
import { clearUndo, updateFogUndoBtn } from './fog.js';
import { renderAppearance, renderTokenList } from './tokens.js';
import { renderTemplates } from './templates.js';

export const tokenImages = new Map();      // id -> ImageBitmap

export const thumbUrls = new Map();        // id -> objectURL (scènes + tokens)

// ---------------------------------------------------------------- données
export async function reloadAll() {
  [S.decks, S.scenes, S.tokenLib, S.templates] = await Promise.all([
    db.getAll('decks'), db.getAll('scenes'), db.getAll('tokenLibrary'), db.getAll('templates'),
  ]);
  S.decks.sort((a, b) => a.order - b.order);
  S.scenes.sort((a, b) => a.order - b.order);
  S.templates.sort((a, b) => (a.name || '').localeCompare(b.name || '', 'fr', { numeric: true }));

  // vignettes + images de tokens
  for (const s of [...S.scenes, ...S.tokenLib]) {
    if (!thumbUrls.has(s.id) && s.thumbBlob) thumbUrls.set(s.id, URL.createObjectURL(s.thumbBlob));
  }
  for (const t of S.tokenLib) {
    if (!tokenImages.has(t.id)) {
      try { tokenImages.set(t.id, await blobToBitmap(t.imageBlob)); } catch { /* ignore */ }
    }
  }
  S.stage.setTokenImages(tokenImages);
  pruneSceneSel();
  renderSidebar();
  renderAppearance();
  renderTemplates();
  refreshStorage();
}

export async function persistCurrentScene() {
  const s = S.scenes.find((x) => x.id === S.selectedId);
  if (!s || !S.stage.scene) return;
  s.kind = 'battlemap';
  s.grid = S.stage.scene.grid;
  s.tokens = structuredClone(S.stage.tokens);
  s.combat = S.stage.scene.combat ?? null;
  s.playerFrame = S.stage.scene.playerFrame ?? null;
  if (S.stage.fog) s.fogBlob = await S.stage.fog.toBlob();
  await db.put('scenes', s);
}

/** Émet un message horodaté (l'horodatage sert d'ordre d'application côté joueurs). */
export function push(type, payload = {}) {
  S.bus.send({ t: type, ts: Date.now(), ...payload });
}

export async function presentCurrent() {
  if (!S.selectedId) return;
  S.presentingId = S.selectedId;
  await persistCurrentScene();
  await db.setMeta('presentingSceneId', S.presentingId);
  await broadcastScene(false);
  renderSidebar();
}

/** Renvoie l'état courant de la scène présentée. includeFog : joindre le masque complet. */
export async function broadcastScene(includeFog) {
  push('blackout', { on: S.blackout });
  if (!S.presentingId) return;
  push('present', { sceneId: S.presentingId });
  if (S.stage.scene?.id === S.presentingId) {
    push('grid', { sceneId: S.presentingId, grid: S.stage.scene.grid });
    push('frame', { sceneId: S.presentingId, frame: S.stage.scene.playerFrame ?? null });
    push('tokens', { sceneId: S.presentingId, tokens: structuredClone(S.stage.tokens) });
    push('initiative', { sceneId: S.presentingId, ...combat.initiativePayload(S.stage.scene.combat) });
    if (includeFog && S.stage.fog) push('fog', { sceneId: S.presentingId, blob: await S.stage.fog.toBlob() });
  }
}

export const rebroadcastPresent = () => broadcastScene(true);

// ---------------------------------------------------------------- sélection de scène
export async function selectScene(id) {
  const s = S.scenes.find((x) => x.id === id);
  if (!s) return;
  S.selectedId = id;
  // La carte ouverte fait toujours partie de la sélection : elle sert d'ancre à Maj.
  if (!S.sceneSel.has(id)) S.sceneSel = new Set([id]);
  await db.setMeta('gmSceneId', id);
  $('#scene-name').textContent = s.name;
  $('#btn-present').disabled = false;

  const image = await blobToBitmap(s.imageBlob);
  S.stage.setScene(s, image, { fit: true });
  // les PV d'un PJ ont pu bouger sur une autre carte : sa fiche fait foi
  const sheetSynced = sheets.syncSceneTokens(S.stage.tokens);
  if (S.stage.fog) await S.stage.fog.loadBlob(s.fogBlob || null);
  clearUndo();
  updateFogUndoBtn();
  S.stage.invalidate();
  $('#map-toolbar').classList.remove('hidden');
  $('.side-tokens').classList.remove('hidden');
  syncGridPanel();
  setTool('move');
  // Les notes appartiennent à la carte : on referme le panneau et on oublie
  // les replis de la carte précédente.
  expandedNotes.clear();
  setNotesOpen(false);
  $('#token-props').classList.add('hidden');
  $('#multi-props').classList.add('hidden');
  const cs = combatState();
  $('#btn-combat').classList.toggle('active', !!cs.on);
  S.stage.setTurn(cs.on ? cs.turnId : null);
  renderInitiativeBar();
  updateFrameGroupUI();
  renderTokenList();
  renderSidebar();
  if (sheetSynced) await persistCurrentScene();
}

// ---------------------------------------------------------------- canvas : interactions
export function broadcastTokens() {
  if (S.selectedId === S.presentingId) push('tokens', { sceneId: S.selectedId, tokens: structuredClone(S.stage.tokens) });
}

/** Pendant un glisser : seules les positions des tokens déplacés partent, au lieu
 *  d'une copie complète de tous les tokens toutes les 60 ms. Le relâché renvoie
 *  l'état complet (autoritatif). */
export const broadcastTokenMovesThrottled = throttle((ids) => {
  if (S.selectedId === S.presentingId) push('tokenMoves', { sceneId: S.selectedId, moves: tokenMoves(S.stage.tokens, ids) });
}, 40);

export const broadcastFogStroke = throttle((seg, radius, mode) => {
  if (S.selectedId === S.presentingId) push('fogStroke', { sceneId: S.selectedId, seg, radius, mode });
}, 40);

export const broadcastGridThrottled = throttle(() => {
  if (S.stage.scene && S.selectedId === S.presentingId) push('grid', { sceneId: S.selectedId, grid: S.stage.scene.grid });
}, 80);
