// La Régie du MJ — Copyright (C) 2026 Sébastien Guizard — GPL-3.0-or-later
// ===== Régie : barre du haut (présenter, écran noir, stockage…) =====

import { $, formatBytes } from '../util.js';
import { t as tr } from '../i18n.js';
import * as db from '../db.js';
import * as sheets from '../sheets.js';
import { S } from './state.js';
import { askConfirm, showHint } from './ui.js';
import { presentCurrent, push, thumbUrls, tokenImages } from './scene.js';
import { collapsedDecks, renderSidebar } from './sidebar.js';
import { setConfigOpen } from './toolbar.js';
import { resetCombatUI } from './combat.js';
import { resetPanelPos } from './panels.js';
import { expandedNotes, setNotesOpen } from './notes.js';
import { clearUndo } from './fog.js';
import { renderAppearance } from './tokens.js';
import { renderTemplates } from './templates.js';

// ---------------------------------------------------------------- topbar
export function wireTopbar() {
  $('#btn-present').addEventListener('click', presentCurrent);
  $('#btn-blackout').addEventListener('click', () => setBlackout(!S.blackout));
  $('#btn-open-player').addEventListener('click', () => {
    S.playerWin = window.open('?view=player', 'mjtb_player');
  });
  $('#btn-fit').addEventListener('click', () => S.stage.fit());
  $('#btn-fullscreen').addEventListener('click', toggleFullscreen);
  $('#btn-wipe').addEventListener('click', wipeAll);
}

export function updateBlackoutBtn() {
  const b = $('#btn-blackout');
  b.classList.toggle('on', S.blackout);
  b.textContent = S.blackout ? tr('topbar.showPlayers') : tr('topbar.hidePlayers');
}

export async function setBlackout(on) {
  S.blackout = on;
  updateBlackoutBtn();
  push('blackout', { on });
  await db.setMeta('playerBlackout', on);
}

export function _helloSeenRecently() { return S._lastHello > 0 && performance.now() - S._lastHello < 6000; }

async function toggleFullscreen() {
  if (document.fullscreenElement) document.exitFullscreen();
  else document.documentElement.requestFullscreen?.();
}

async function wipeAll() {
  if (!(await askConfirm(tr('confirm.wipe')))) return;
  await db.clearAll();
  await sheets.reloadSheets();
  for (const u of thumbUrls.values()) URL.revokeObjectURL(u);
  thumbUrls.clear(); tokenImages.clear();
  S.decks = []; S.scenes = []; S.tokenLib = []; S.templates = [];
  S.selectedId = S.presentingId = null;
  S.sceneSel.clear();
  collapsedDecks.clear();
  expandedNotes.clear();
  S.notesPos = null;                       // clearAll() a vidé meta : on suit
  resetPanelPos($('#notes-panel'));
  if (S.blackout) await setBlackout(false);
  S.stage.setScene(null, null);
  S.bus.send({ t: 'clear' });
  renderSidebar(); renderAppearance(); renderTemplates();
  $('#scene-name').textContent = tr('topbar.noScene');
  $('#btn-present').disabled = true;
  $('#map-toolbar').classList.add('hidden');
  $('.side-tokens').classList.add('hidden');
  setConfigOpen(false);
  setNotesOpen(false);
  $('#token-props').classList.add('hidden');
  $('#multi-props').classList.add('hidden');
  resetCombatUI();
  clearUndo();
  refreshStorage();
}

let _storageWarned = false;

export async function refreshStorage() {
  const est = await db.storageEstimate();
  const el = $('#storage-usage');
  el.textContent = est?.usage ? formatBytes(est.usage) : '';
  // alerte quand on approche du plafond du navigateur, ou après ~1,5 Go
  const usage = est?.usage || 0;
  const quota = est?.quota || 0;
  const high = (quota && usage / quota > 0.8) || usage > 1.5e9;
  el.classList.toggle('warn', high);
  el.title = high ? tr('topbar.storageWarn') : tr('topbar.storageTitle');
  if (high && !_storageWarned) {
    _storageWarned = true;
    showHint(tr('topbar.storageWarn'));
  } else if (!high) {
    _storageWarned = false;
  }
}

export function setPlayerPill(on) {
  S._pillOn = on;
  const pill = $('#player-status');
  pill.textContent = on ? tr('topbar.playerOpen') : tr('topbar.playerClosed');
  pill.className = 'pill ' + (on ? 'pill-on' : 'pill-off');
}
