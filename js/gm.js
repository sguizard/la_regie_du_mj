// La Régie du MJ — Copyright (C) 2026 Sébastien Guizard — GPL-3.0-or-later
// ===== La régie (écran du MJ) : point d'entrée =====

import * as db from './db.js';
import { Stage } from './stage.js';
import { $ } from './util.js';
import { Bus } from './sync.js';
import * as sheets from './sheets.js';
import { applyI18n, t as tr } from './i18n.js';
import { S } from './gm/state.js';
import { askConfirm } from './gm/ui.js';
import { rebroadcastPresent, reloadAll, selectScene, broadcastScene, persistCurrentScene } from './gm/scene.js';
import { wireTopbar, updateBlackoutBtn, setPlayerPill, refreshStorage, _helloSeenRecently, setBlackout } from './gm/topbar.js';
import { wireSidebar, renderSidebar } from './gm/sidebar.js';
import { wireToolbar, wireWheelNumbers } from './gm/toolbar.js';
import { wireCombat, renderInitiativeBar } from './gm/combat.js';
import { wireMultiProps, refreshAfterSheetEdit, wireSheetLink, renderTokenList } from './gm/tokens.js';
import { wireCanvas } from './gm/canvas.js';
import { wireLibrary, placeTemplate, notifyLibrary } from './gm/templates.js';
import { wireKeyboard } from './gm/keyboard.js';

// ---------------------------------------------------------------- init
export async function initGM() {
  await db.openDB();
  S.stage = new Stage($('#gm-canvas'), 'gm');
  S.bus = new Bus();

  S.bus.on('hello', () => { S._lastHello = performance.now(); rebroadcastPresent(); });

  await reloadAll();

  document.addEventListener('visibilitychange', () => { if (!document.hidden) S.stage.invalidate(); });

  wireTopbar();
  wireSidebar();
  wireToolbar();
  wireMultiProps();
  wireCanvas();
  wireKeyboard();
  wireWheelNumbers();
  wireCombat();
  wireLibrary();
  await sheets.initSheets({
    getTokens: () => (S.stage.scene ? S.stage.tokens : []),
    onTokensChanged: refreshAfterSheetEdit,
    askConfirm,
    bus: S.bus,
    // fiche -> token : bibliothèque relue, puis pose du modèle sur la carte ouverte
    libraryChanged: async (changedImages = []) => { notifyLibrary({ changedImages }); await reloadAll(); },
    placeTemplate: (tpl, overrides) => placeTemplate(tpl, 1, overrides),
  });
  wireSheetLink();
  window.addEventListener('langchange', () => {
    applyI18n(document);
    updateBlackoutBtn();
    setPlayerPill(S._pillOn);
    if (!S.selectedId) $('#scene-name').textContent = tr('topbar.noScene');
    if (S.stage.selectedIds.size >= 2) {
      const n = S.stage.selectedIds.size;
      $('#mp-title').textContent = tr('multi.title', { n });
      $('#mp-delete').textContent = tr('multi.delete', { n });
      $('#mp-dup').textContent = tr('multi.duplicate', { n });
    }
    renderSidebar();
    renderTokenList();
    renderInitiativeBar();
  });
  refreshStorage();
  setInterval(refreshStorage, 8000);
  setInterval(() => {
    const open = S.playerWin && !S.playerWin.closed;
    setPlayerPill(open || _helloSeenRecently());
  }, 2000);

  // restaure l'état après un rechargement de la régie
  const has = (id) => id && S.scenes.some((s) => s.id === id);
  S.tlSort = (await db.getMeta('tokenSort')) || 'init';
  S.notesPos = await db.getMeta('notesPanelPos', null);
  $('#tl-sort').value = S.tlSort;
  const presentedId = await db.getMeta('presentingSceneId');
  if (has(presentedId)) S.presentingId = presentedId;
  const gmSceneId = await db.getMeta('gmSceneId');
  const toOpen = has(gmSceneId) ? gmSceneId : (has(presentedId) ? presentedId : null);
  if (toOpen) await selectScene(toOpen);
  if (await db.getMeta('playerBlackout')) await setBlackout(true);
  // la vue joueurs a pu tourner pendant le rechargement : on la resynchronise
  if (S.presentingId) await broadcastScene(true);

  if (new URLSearchParams(location.search).has('debug')) {
    window.__mj = { stage: S.stage, bus: S.bus, get scenes() { return S.scenes; }, get presentingId() { return S.presentingId; }, selectScene, persistCurrentScene };
  }
}
