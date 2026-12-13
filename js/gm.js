// La Régie du MJ — Copyright (C) 2026 Sébastien Guizard — GPL-3.0-or-later
// ===== La régie (écran du MJ) =====

import { $, $$, el, uid, clamp, debounce, throttle, formatBytes, blobToBitmap } from './util.js';
import * as db from './db.js';
import { Bus } from './sync.js';
import { Stage, defaultGrid } from './stage.js';
import { importScenes, importTokens } from './import.js';
import { buildBackup, restoreBackup, isBackupFormat, isEmptyBackup } from './backup.js';
import { t as tr, applyI18n } from './i18n.js';
import {
  MSG_LIBRARY, MSG_PLACE, MSG_PLACED, openTokensWindow,
  normalizeTemplate, templateToToken, matchesTemplate, allTags,
} from './library.js';

let stage, bus;
let decks = [];
let scenes = [];
let tokenLib = [];
let templates = [];
const tokenImages = new Map();      // id -> ImageBitmap
const thumbUrls = new Map();        // id -> objectURL (scènes + tokens)

let selectedId = null;              // scène ouverte dans l'éditeur (= ancre de la plage Maj)
let sceneSel = new Set();           // sélection multiple dans la barre latérale
// Decks pliés, par id (chaîne vide pour « Sans deck »). Doit vivre hors du DOM :
// renderDeckList() reconstruit la liste entière, ce qui effacerait la classe CSS.
const collapsedDecks = new Set();
let presentingId = null;            // scène poussée aux joueurs
let tool = 'move';
let brushPx = 90;                   // diamètre en px écran
let calibrating = false;
let playerWin = null;
let blackout = false;              // scène masquée aux joueurs (écran noir)
let tlSort = 'init';               // 'init' | 'type' — tri de la liste des tokens

/** Confirmation via une boîte de dialogue interne (pas window.confirm, que le
 *  navigateur peut bloquer après plusieurs pop-ups). Renvoie une promesse booléenne. */
function askConfirm(message) {
  return new Promise((resolve) => {
    const modal = $('#confirm-modal');
    const ok = $('#confirm-modal-ok');
    const cancel = $('#confirm-modal-cancel');
    $('#confirm-modal-text').textContent = message;
    modal.classList.remove('hidden');
    ok.focus();

    const done = (v) => {
      modal.classList.add('hidden');
      ok.removeEventListener('click', onOk);
      cancel.removeEventListener('click', onCancel);
      modal.removeEventListener('click', onBackdrop);
      document.removeEventListener('keydown', onKey, true);
      resolve(v);
    };
    const onOk = () => done(true);
    const onCancel = () => done(false);
    const onBackdrop = (e) => { if (e.target === modal) done(false); };
    const onKey = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); done(false); }
      else if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); done(true); }
    };
    ok.addEventListener('click', onOk);
    cancel.addEventListener('click', onCancel);
    modal.addEventListener('click', onBackdrop);
    document.addEventListener('keydown', onKey, true);
  });
}

/** Saisie via une boîte de dialogue interne (remplace window.prompt, bloqué par
 *  le navigateur après plusieurs pop-ups). Renvoie la valeur, ou null si annulé. */
function askPrompt(message, { value = '', type = 'text', min, step } = {}) {
  return new Promise((resolve) => {
    const modal = $('#prompt-modal');
    const input = $('#prompt-modal-input');
    const ok = $('#prompt-modal-ok');
    const cancel = $('#prompt-modal-cancel');
    $('#prompt-modal-text').textContent = message;
    input.type = type;
    if (min != null) input.min = min; else input.removeAttribute('min');
    if (step != null) input.step = step; else input.removeAttribute('step');
    input.value = value;
    modal.classList.remove('hidden');
    input.focus();
    input.select();

    const done = (v) => {
      modal.classList.add('hidden');
      ok.removeEventListener('click', onOk);
      cancel.removeEventListener('click', onCancel);
      modal.removeEventListener('click', onBackdrop);
      input.removeEventListener('keydown', onKey);
      document.removeEventListener('keydown', onDocKey, true);
      resolve(v);
    };
    const onOk = () => done(input.value);
    const onCancel = () => done(null);
    const onBackdrop = (e) => { if (e.target === modal) done(null); };
    const onKey = (e) => { if (e.key === 'Enter') { e.preventDefault(); done(input.value); } };
    const onDocKey = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); done(null); }
    };
    ok.addEventListener('click', onOk);
    cancel.addEventListener('click', onCancel);
    modal.addEventListener('click', onBackdrop);
    input.addEventListener('keydown', onKey);
    document.addEventListener('keydown', onDocKey, true);
  });
}

// ---------------------------------------------------------------- init
export async function initGM() {
  await db.openDB();
  stage = new Stage($('#gm-canvas'), 'gm');
  bus = new Bus();

  bus.on('hello', () => { _lastHello = performance.now(); rebroadcastPresent(); });

  await reloadAll();

  document.addEventListener('visibilitychange', () => { if (!document.hidden) stage.invalidate(); });

  wireTopbar();
  wireSidebar();
  wireToolbar();
  wireMultiProps();
  wireTplProps();
  wireCanvas();
  wireKeyboard();
  wireWheelNumbers();
  wireCombat();
  wireLibrary();
  window.addEventListener('langchange', () => {
    applyI18n(document);
    updateBlackoutBtn();
    setPlayerPill(_pillOn);
    if (!selectedId) $('#scene-name').textContent = tr('topbar.noScene');
    if (stage.selectedIds.size >= 2) {
      const n = stage.selectedIds.size;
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
    const open = playerWin && !playerWin.closed;
    setPlayerPill(open || _helloSeenRecently());
  }, 2000);

  // restaure l'état après un rechargement de la régie
  const has = (id) => id && scenes.some((s) => s.id === id);
  tlSort = (await db.getMeta('tokenSort')) || 'init';
  notesPos = await db.getMeta('notesPanelPos', null);
  $('#tl-sort').value = tlSort;
  const presentedId = await db.getMeta('presentingSceneId');
  if (has(presentedId)) presentingId = presentedId;
  const gmSceneId = await db.getMeta('gmSceneId');
  const toOpen = has(gmSceneId) ? gmSceneId : (has(presentedId) ? presentedId : null);
  if (toOpen) await selectScene(toOpen);
  if (await db.getMeta('playerBlackout')) await setBlackout(true);
  // la vue joueurs a pu tourner pendant le rechargement : on la resynchronise
  if (presentingId) await broadcastScene(true);

  if (new URLSearchParams(location.search).has('debug')) {
    window.__mj = { stage, bus, get scenes() { return scenes; }, get presentingId() { return presentingId; }, selectScene, persistCurrentScene };
  }
}

// ---------------------------------------------------------------- données
async function reloadAll() {
  [decks, scenes, tokenLib, templates] = await Promise.all([
    db.getAll('decks'), db.getAll('scenes'), db.getAll('tokenLibrary'), db.getAll('templates'),
  ]);
  decks.sort((a, b) => a.order - b.order);
  scenes.sort((a, b) => a.order - b.order);
  templates.sort((a, b) => (a.name || '').localeCompare(b.name || '', 'fr', { numeric: true }));

  // vignettes + images de tokens
  for (const s of [...scenes, ...tokenLib]) {
    if (!thumbUrls.has(s.id) && s.thumbBlob) thumbUrls.set(s.id, URL.createObjectURL(s.thumbBlob));
  }
  for (const t of tokenLib) {
    if (!tokenImages.has(t.id)) {
      try { tokenImages.set(t.id, await blobToBitmap(t.imageBlob)); } catch { /* ignore */ }
    }
  }
  stage.setTokenImages(tokenImages);
  pruneSceneSel();
  renderSidebar();
  renderAppearance();
  renderTemplates();
  refreshStorage();
}

async function persistCurrentScene() {
  const s = scenes.find((x) => x.id === selectedId);
  if (!s || !stage.scene) return;
  s.kind = 'battlemap';
  s.grid = stage.scene.grid;
  s.tokens = structuredClone(stage.tokens);
  s.combat = stage.scene.combat ?? null;
  s.playerFrame = stage.scene.playerFrame ?? null;
  if (stage.fog) s.fogBlob = await stage.fog.toBlob();
  await db.put('scenes', s);
}

// ---------------------------------------------------------------- topbar
function wireTopbar() {
  $('#btn-present').addEventListener('click', presentCurrent);
  $('#btn-blackout').addEventListener('click', () => setBlackout(!blackout));
  $('#btn-open-player').addEventListener('click', () => {
    playerWin = window.open('?view=player', 'mjtb_player');
  });
  $('#btn-fit').addEventListener('click', () => stage.fit());
  $('#btn-fullscreen').addEventListener('click', toggleFullscreen);
  $('#btn-wipe').addEventListener('click', wipeAll);
}

function updateBlackoutBtn() {
  const b = $('#btn-blackout');
  b.classList.toggle('on', blackout);
  b.textContent = blackout ? tr('topbar.showPlayers') : tr('topbar.hidePlayers');
}

async function setBlackout(on) {
  blackout = on;
  updateBlackoutBtn();
  push('blackout', { on });
  await db.setMeta('playerBlackout', on);
}

/** Émet un message horodaté (l'horodatage sert d'ordre d'application côté joueurs). */
function push(type, payload = {}) {
  bus.send({ t: type, ts: Date.now(), ...payload });
}

async function presentCurrent() {
  if (!selectedId) return;
  presentingId = selectedId;
  await persistCurrentScene();
  await db.setMeta('presentingSceneId', presentingId);
  await broadcastScene(false);
  renderSidebar();
}

/** Renvoie l'état courant de la scène présentée. includeFog : joindre le masque complet. */
async function broadcastScene(includeFog) {
  push('blackout', { on: blackout });
  if (!presentingId) return;
  push('present', { sceneId: presentingId });
  if (stage.scene?.id === presentingId) {
    push('grid', { sceneId: presentingId, grid: stage.scene.grid });
    push('frame', { sceneId: presentingId, frame: stage.scene.playerFrame ?? null });
    push('tokens', { sceneId: presentingId, tokens: structuredClone(stage.tokens) });
    const cs = stage.scene.combat;
    push('initiative', {
      sceneId: presentingId,
      on: !!(cs && cs.on && cs.showPlayers),
      turnId: cs?.turnId ?? null,
      round: cs?.round ?? 1,
    });
    if (includeFog && stage.fog) push('fog', { sceneId: presentingId, blob: await stage.fog.toBlob() });
  }
}
const rebroadcastPresent = () => broadcastScene(true);

let _lastHello = 0;
function _helloSeenRecently() { return _lastHello > 0 && performance.now() - _lastHello < 6000; }

async function toggleFullscreen() {
  if (document.fullscreenElement) document.exitFullscreen();
  else document.documentElement.requestFullscreen?.();
}

async function wipeAll() {
  if (!(await askConfirm(tr('confirm.wipe')))) return;
  await db.clearAll();
  for (const u of thumbUrls.values()) URL.revokeObjectURL(u);
  thumbUrls.clear(); tokenImages.clear();
  decks = []; scenes = []; tokenLib = []; templates = [];
  selectedId = presentingId = null;
  sceneSel.clear();
  collapsedDecks.clear();
  expandedNotes.clear();
  notesPos = null;                       // clearAll() a vidé meta : on suit
  resetPanelPos($('#notes-panel'));
  if (blackout) await setBlackout(false);
  stage.setScene(null, null);
  bus.send({ t: 'clear' });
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
async function refreshStorage() {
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

let _pillOn = false;
function setPlayerPill(on) {
  _pillOn = on;
  const pill = $('#player-status');
  pill.textContent = on ? tr('topbar.playerOpen') : tr('topbar.playerClosed');
  pill.className = 'pill ' + (on ? 'pill-on' : 'pill-off');
}

// ---------------------------------------------------------------- sidebar
function wireSidebar() {
  $('#btn-add-map').addEventListener('click', () => $('#file-map').click());
  $('#btn-add-deck').addEventListener('click', addDeck);
  $('#btn-add-token').addEventListener('click', quickAddToken);
  $('#tl-sort').addEventListener('change', (e) => {
    tlSort = e.target.value;
    db.setMeta('tokenSort', tlSort);
    renderTokenList();
  });

  const addFiles = async (fileList) => {
    const files = [...fileList].filter((f) => f.type.startsWith('image/'));
    if (!files.length) return;
    const created = await importScenes(files, null);
    await reloadAll();
    if (created[0]) selectScene(created[0].id);
  };

  $('#file-map').addEventListener('change', async (e) => {
    await addFiles(e.target.files);
    e.target.value = '';
  });

  $('#btn-export').addEventListener('click', exportCampaign);
  $('#btn-import').addEventListener('click', () => $('#file-backup').click());
  $('#file-backup').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (file) await importCampaign(file);
  });

  const dz = $('#dropzone');
  ;['dragenter', 'dragover'].forEach((ev) => dz.addEventListener(ev, (e) => {
    e.preventDefault(); dz.classList.add('drag-over');
  }));
  ;['dragleave', 'drop'].forEach((ev) => dz.addEventListener(ev, () => dz.classList.remove('drag-over')));
  dz.addEventListener('drop', async (e) => {
    e.preventDefault();
    await addFiles(e.dataTransfer.files);
  });

  $('#search').addEventListener('input', renderSidebar);
}

async function addDeck() {
  const name = await askPrompt(tr('deck.namePrompt'), { value: tr('deck.newName') });
  if (!name || !name.trim()) return;
  const order = decks.reduce((m, d) => Math.max(m, d.order), 0) + 1;
  await db.put('decks', { id: uid('deck'), name: name.trim(), order });
  await reloadAll();
}

// ---------------------------------------------------------------- sauvegarde
async function exportCampaign() {
  const data = await buildBackup();
  if (isEmptyBackup(data)) { showHint(tr('backup.empty')); return; }
  const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = el('a', { href: url, download: `regie-du-mj-${new Date().toISOString().slice(0, 10)}.json` });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  showHint(tr('backup.exported'));
}

async function importCampaign(file) {
  let data;
  try {
    data = JSON.parse(await file.text());
  } catch {
    showHint(tr('backup.badFile'));
    return;
  }
  if (!isBackupFormat(data)) { showHint(tr('backup.badFile')); return; }
  if (!(await askConfirm(tr('backup.confirmImport')))) return;

  try {
    await restoreBackup(data);
  } catch {
    showHint(tr('backup.badFile'));
    await reloadAll();
    return;
  }

  // vue joueurs + affichage régie remis à zéro
  for (const u of thumbUrls.values()) URL.revokeObjectURL(u);
  thumbUrls.clear();
  tokenImages.clear();
  selectedId = presentingId = null;
  await db.setMeta('gmSceneId', null);
  await db.setMeta('presentingSceneId', null);
  if (blackout) await setBlackout(false);
  stage.setScene(null, null);
  bus.send({ t: 'clear' });
  $('#scene-name').textContent = tr('topbar.noScene');
  $('#btn-present').disabled = true;
  $('#map-toolbar').classList.add('hidden');
  $('.side-tokens').classList.add('hidden');
  setConfigOpen(false);
  $('#token-props').classList.add('hidden');
  $('#multi-props').classList.add('hidden');
  resetCombatUI();
  clearUndo();

  await reloadAll();
  refreshStorage();
  showHint(tr('backup.done'));
}

function renderSidebar() { renderDeckList(); }

// ---------------------------------------------------------------- sélection de cartes
/** Cartes d'un deck, filtrées par la recherche et triées comme à l'affichage. */
function scenesOfDeck(deckId) {
  const q = $('#search').value.trim().toLowerCase();
  const list = scenes.filter((s) => (s.deckId ?? null) === deckId);
  return q ? list.filter((s) => s.name.toLowerCase().includes(q)) : list;
}

/** Ordre à plat des cartes telles qu'affichées — sert de repère à la plage Maj. */
function visibleSceneOrder() {
  return [null, ...decks.map((d) => d.id)].flatMap((id) => scenesOfDeck(id));
}

/** Retire de la sélection les cartes qui n'existent plus. */
function pruneSceneSel() {
  for (const id of [...sceneSel]) if (!scenes.some((s) => s.id === id)) sceneSel.delete(id);
}

/** Cartes sélectionnées, dans l'ordre d'affichage (l'ordre du Set ne veut rien dire). */
function selectedScenes() {
  return visibleSceneOrder().filter((s) => sceneSel.has(s.id));
}

function deckSection(deckId, title, removable) {
  const q = $('#search').value.trim().toLowerCase();
  const list = scenesOfDeck(deckId);
  if (q && !list.length) return null;

  // Une recherche en cours déplie tout : sinon ses résultats resteraient cachés.
  const key = deckId ?? '';
  const collapsed = !q && collapsedDecks.has(key);
  const wrap = el('div', { class: 'deck' + (collapsed ? ' collapsed' : ''), 'data-deck': key });
  // Seuls les vrais decks se réordonnent : « Sans deck » reste épinglé en tête.
  const head = el('div', { class: 'deck-head', draggable: removable ? 'true' : null }, [
    el('span', { class: 'deck-caret', text: '▾' }),
    el('span', { class: 'deck-title', text: title, title: tr('deck.renameTitle') }),
    el('span', { class: 'deck-count', text: String(list.length) }),
  ]);
  if (removable) {
    const del = el('button', { class: 'deck-del', title: tr('deck.deleteTitle'), text: '✕' });
    del.addEventListener('click', (e) => { e.stopPropagation(); removeDeck(deckId); });
    head.append(del);
  }
  head.addEventListener('click', () => {
    const now = wrap.classList.toggle('collapsed');
    if (now) collapsedDecks.add(key); else collapsedDecks.delete(key);
  });
  if (removable) {
    head.addEventListener('dragstart', (e) => {
      e.dataTransfer.setData('text/deck-id', deckId);
      e.dataTransfer.effectAllowed = 'move';
      wrap.classList.add('dragging');
    });
    head.addEventListener('dragend', () => {
      wrap.classList.remove('dragging');
      $$('.deck').forEach((d) => d.classList.remove('deck-drop-before', 'deck-drop-after'));
    });

    const titleEl = head.querySelector('.deck-title');
    titleEl.addEventListener('dblclick', (e) => {
      e.stopPropagation();
      // Sans ceci, le glisser du deck capte la souris et empêche de sélectionner le texte.
      head.setAttribute('draggable', 'false');
      titleEl.setAttribute('contenteditable', 'true');
      titleEl.focus();
      document.execCommand?.('selectAll', false, null);
    });
    titleEl.addEventListener('blur', async () => {
      titleEl.removeAttribute('contenteditable');
      head.setAttribute('draggable', 'true');
      const d = decks.find((x) => x.id === deckId);
      if (d && titleEl.textContent.trim()) { d.name = titleEl.textContent.trim(); await db.put('decks', d); }
      else renderSidebar();
    });
    titleEl.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); titleEl.blur(); } });
  }

  const body = el('div', { class: 'deck-scenes' });
  for (const s of list) body.append(sceneRow(s));

  // drop de carte(s) vers ce deck, ou d'un autre deck pour le réordonner
  ;['dragenter', 'dragover'].forEach((ev) => wrap.addEventListener(ev, (e) => {
    const types = e.dataTransfer.types;
    if (types.includes('text/scene-id')) {
      e.preventDefault();
      wrap.classList.add('drag-over');
    } else if (removable && types.includes('text/deck-id') && !wrap.classList.contains('dragging')) {
      e.preventDefault();
      // Moitié haute = insérer avant, moitié basse = insérer après.
      const r = wrap.getBoundingClientRect();
      const before = e.clientY < r.top + r.height / 2;
      wrap.classList.toggle('deck-drop-before', before);
      wrap.classList.toggle('deck-drop-after', !before);
    }
  }));
  wrap.addEventListener('dragleave', (e) => {
    if (e.relatedTarget && wrap.contains(e.relatedTarget)) return; // toujours à l'intérieur
    wrap.classList.remove('drag-over', 'deck-drop-before', 'deck-drop-after');
  });
  wrap.addEventListener('drop', async (e) => {
    const before = wrap.classList.contains('deck-drop-before');
    wrap.classList.remove('drag-over', 'deck-drop-before', 'deck-drop-after');

    const draggedDeck = e.dataTransfer.getData('text/deck-id');
    if (draggedDeck) {
      if (!removable || draggedDeck === deckId) return;
      e.preventDefault();
      await moveDeck(draggedDeck, deckId, before);
      return;
    }

    const ids = draggedSceneIds(e);
    if (!ids.length || e.target.closest('.scene-row')) return; // le drop sur une ligne est géré ailleurs
    e.preventDefault();
    await moveScenes(ids, deckId, null);
  });

  wrap.append(head, body);
  return wrap;
}

function renderDeckList() {
  const host = $('#deck-list');
  host.innerHTML = '';
  const sansDeck = deckSection(null, tr('sidebar.noDeck'), false);
  if (sansDeck) host.append(sansDeck);
  for (const d of decks) {
    const sec = deckSection(d.id, d.name, true);
    if (sec) host.append(sec);
  }
}

function sceneRow(s) {
  const row = el('div', {
    class: 'scene-row' + (s.id === selectedId ? ' selected' : '') + (s.id === presentingId ? ' presenting' : '')
      + (sceneSel.has(s.id) ? ' sel' : ''),
    draggable: 'true',
  });
  const thumb = el('img', { class: 'scene-thumb', alt: '' });
  if (thumbUrls.has(s.id)) thumb.src = thumbUrls.get(s.id);
  const label = el('span', { class: 'scene-label', text: s.name, title: s.name });

  // ⧉ et ✕ agissent sur toute la sélection quand cette ligne en fait partie.
  const inSel = () => sceneSel.has(s.id) && sceneSel.size > 1;
  const dup = el('button', { class: 'scene-dup', title: tr('scene.duplicateTitle'), text: '⧉' });
  dup.addEventListener('click', (e) => {
    e.stopPropagation();
    if (inSel()) duplicateScenes(selectedScenes().map((x) => x.id)); else duplicateScene(s.id);
  });
  const del = el('button', { class: 'scene-del', title: tr('scene.deleteTitle'), text: '✕' });
  del.addEventListener('click', (e) => {
    e.stopPropagation();
    if (inSel()) deleteScenes(selectedScenes().map((x) => x.id)); else deleteScene(s.id);
  });
  row.append(thumb, label, dup, del);

  row.addEventListener('click', (e) => {
    if (e.ctrlKey || e.metaKey) {
      if (sceneSel.has(s.id)) sceneSel.delete(s.id); else sceneSel.add(s.id);
      renderSidebar();
    } else if (e.shiftKey && selectedId) {
      const order = visibleSceneOrder();
      const a = order.findIndex((x) => x.id === selectedId);
      const b = order.findIndex((x) => x.id === s.id);
      if (a >= 0 && b >= 0) {
        const [lo, hi] = a < b ? [a, b] : [b, a];
        for (const x of order.slice(lo, hi + 1)) sceneSel.add(x.id);
        renderSidebar();
      }
    } else {
      sceneSel = new Set([s.id]);
      selectScene(s.id);
    }
  });
  label.addEventListener('dblclick', (e) => {
    e.stopPropagation();
    label.setAttribute('contenteditable', 'true');
    label.focus();
  });
  label.addEventListener('blur', async () => {
    label.removeAttribute('contenteditable');
    const name = label.textContent.trim();
    if (name && name !== s.name) { s.name = name; await db.put('scenes', s); if (s.id === selectedId) $('#scene-name').textContent = name; }
    else label.textContent = s.name;
  });
  label.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); label.blur(); } });

  row.addEventListener('dragstart', (e) => {
    // Glisser une ligne hors sélection ramène la sélection à cette seule ligne
    // (même règle que les tokens sur le plateau).
    if (!sceneSel.has(s.id)) { sceneSel = new Set([s.id]); renderSidebar(); }
    const ids = selectedScenes().map((x) => x.id);
    e.dataTransfer.setData('text/scene-id', s.id);          // les anciens gestionnaires testent ce type
    e.dataTransfer.setData('text/scene-ids', JSON.stringify(ids));
    e.dataTransfer.effectAllowed = 'move';
  });
  ;['dragenter', 'dragover'].forEach((ev) => row.addEventListener(ev, (e) => {
    if (e.dataTransfer.types.includes('text/scene-id')) { e.preventDefault(); e.stopPropagation(); }
  }));
  row.addEventListener('drop', async (e) => {
    const ids = draggedSceneIds(e);
    if (!ids.length || ids.includes(s.id)) return;   // pas de dépôt sur soi-même
    e.preventDefault(); e.stopPropagation();
    await moveScenes(ids, s.deckId ?? null, s);
  });
  return row;
}

/** Ids des cartes portées par un événement de glisser (une seule ou tout un groupe). */
function draggedSceneIds(e) {
  const many = e.dataTransfer.getData('text/scene-ids');
  if (many) { try { return JSON.parse(many); } catch { /* format inattendu */ } }
  const one = e.dataTransfer.getData('text/scene-id');
  return one ? [one] : [];
}

/**
 * Déplace une ou plusieurs cartes vers `deckId`, insérées en bloc juste après
 * `afterScene` (ou à la fin). Les cartes peuvent venir de decks différents ; leur
 * ordre relatif d'affichage est conservé.
 */
async function moveScenes(ids, deckId, afterScene) {
  const moving = visibleSceneOrder().filter((s) => ids.includes(s.id));
  if (!moving.length) return;

  const touched = new Set(moving);
  // Les decks d'origine se retrouvent avec des trous : il faut aussi les renuméroter.
  const sourceDecks = new Set(moving.map((s) => s.deckId ?? null));
  for (const s of moving) s.deckId = deckId;

  const siblings = scenes.filter((x) => (x.deckId ?? null) === deckId && !ids.includes(x.id))
    .sort((a, b) => a.order - b.order);
  const idx = afterScene ? siblings.findIndex((x) => x.id === afterScene.id) + 1 : siblings.length;
  siblings.splice(idx, 0, ...moving);
  siblings.forEach((x, i) => { x.order = i + 1; touched.add(x); });

  for (const src of sourceDecks) {
    if (src === deckId) continue;
    scenes.filter((x) => (x.deckId ?? null) === src).sort((a, b) => a.order - b.order)
      .forEach((x, i) => { x.order = i + 1; touched.add(x); });
  }

  await Promise.all([...touched].map((x) => db.put('scenes', x)));
  await reloadAll();
}

/** Réordonne un deck : l'insère avant ou après `targetId`. */
async function moveDeck(dragId, targetId, before) {
  const dragged = decks.find((d) => d.id === dragId);
  if (!dragged || dragId === targetId) return;

  const rest = decks.filter((d) => d.id !== dragId);
  const at = rest.findIndex((d) => d.id === targetId);
  if (at < 0) return;
  rest.splice(before ? at : at + 1, 0, dragged);
  rest.forEach((d, i) => { d.order = i + 1; });

  await Promise.all(rest.map((d) => db.put('decks', d)));
  await reloadAll();
}

async function removeDeck(deckId) {
  if (!(await askConfirm(tr('confirm.deleteDeck')))) return;
  for (const s of scenes.filter((x) => x.deckId === deckId)) { s.deckId = null; await db.put('scenes', s); }
  await db.del('decks', deckId);
  collapsedDecks.delete(deckId);
  await reloadAll();
}

/** Copie d'une carte, placée en fin de son deck. `nextOrder` évite les collisions
 *  d'ordre quand on duplique plusieurs cartes du même deck d'un seul coup. */
function sceneCopy(s, nextOrder) {
  return {
    id: uid('scene'),
    kind: s.kind || 'battlemap',
    name: `${s.name} ${tr('scene.copySuffix')}`,
    deckId: s.deckId ?? null,
    order: nextOrder,
    grid: structuredClone(s.grid ?? null),
    tokens: structuredClone(s.tokens ?? []),
    combat: structuredClone(s.combat ?? null),
    notes: structuredClone(s.notes ?? []),
    imageBlob: s.imageBlob,
    thumbBlob: s.thumbBlob,
    fogBlob: s.fogBlob ?? null,
  };
}

/** Prochain `order` libre dans un deck. */
function nextSceneOrder(deckId) {
  return scenes.filter((x) => (x.deckId ?? null) === deckId)
    .reduce((m, x) => Math.max(m, x.order ?? 0), 0) + 1;
}

async function duplicateScene(id) {
  const s = scenes.find((x) => x.id === id);
  if (!s) return;
  const copy = sceneCopy(s, nextSceneOrder(s.deckId ?? null));
  await db.put('scenes', copy);
  await reloadAll();
  await selectScene(copy.id);
}

/** Duplique plusieurs cartes d'un coup ; les copies deviennent la nouvelle sélection. */
async function duplicateScenes(ids) {
  const list = visibleSceneOrder().filter((s) => ids.includes(s.id));
  if (!list.length) return;

  const nextByDeck = new Map();
  const copies = list.map((s) => {
    const deckId = s.deckId ?? null;
    const order = nextByDeck.get(deckId) ?? nextSceneOrder(deckId);
    nextByDeck.set(deckId, order + 1);
    return sceneCopy(s, order);
  });

  await Promise.all(copies.map((c) => db.put('scenes', c)));
  sceneSel = new Set(copies.map((c) => c.id));
  await reloadAll();
  refreshStorage();
}

async function deleteScene(id) {
  const s = scenes.find((x) => x.id === id);
  if (!s) return;
  if (!(await askConfirm(tr('confirm.deleteScene', { name: s.name })))) return;
  await removeScenes([id]);
}

/** Suppression groupée : une seule confirmation, qui annonce le nombre de cartes. */
async function deleteScenes(ids) {
  const list = ids.filter((id) => scenes.some((s) => s.id === id));
  if (!list.length) return;
  if (list.length === 1) return deleteScene(list[0]);
  if (!(await askConfirm(tr('confirm.deleteScenes', { count: list.length })))) return;
  await removeScenes(list);
}

/** Retire les cartes de la base et remet l'interface d'aplomb. Ne demande rien. */
async function removeScenes(ids) {
  for (const id of ids) {
    await db.del('scenes', id);
    if (thumbUrls.has(id)) { URL.revokeObjectURL(thumbUrls.get(id)); thumbUrls.delete(id); }
    sceneSel.delete(id);
  }

  if (ids.includes(presentingId)) {
    presentingId = null;
    await db.setMeta('presentingSceneId', null);
    bus.send({ t: 'clear' });
  }
  if (ids.includes(selectedId)) {
    selectedId = null;
    await db.setMeta('gmSceneId', null);
    stage.setScene(null, null);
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
  }

  await reloadAll();
  refreshStorage();
}

// ---------------------------------------------------------------- sélection de scène
async function selectScene(id) {
  const s = scenes.find((x) => x.id === id);
  if (!s) return;
  selectedId = id;
  // La carte ouverte fait toujours partie de la sélection : elle sert d'ancre à Maj.
  if (!sceneSel.has(id)) sceneSel = new Set([id]);
  await db.setMeta('gmSceneId', id);
  $('#scene-name').textContent = s.name;
  $('#btn-present').disabled = false;

  const image = await blobToBitmap(s.imageBlob);
  stage.setScene(s, image, { fit: true });
  if (stage.fog) await stage.fog.loadBlob(s.fogBlob || null);
  clearUndo();
  updateFogUndoBtn();
  stage.invalidate();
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
  stage.setTurn(cs.on ? cs.turnId : null);
  renderInitiativeBar();
  updateFrameGroupUI();
  renderTokenList();
  renderSidebar();
}

// ---------------------------------------------------------------- barre d'outils
function wireToolbar() {
  $$('.tool[data-tool]').forEach((b) => b.addEventListener('click', () => setTool(b.dataset.tool)));
  $('#brush-size').addEventListener('input', (e) => {
    brushPx = +e.target.value;
    if (stage.brushCursor) { stage.brushCursor.r = brushPx / 2; stage.invalidate(); }
  });
  $('#btn-reveal-all').addEventListener('click', () => bulkFog('reveal'));
  $('#btn-hide-all').addEventListener('click', () => bulkFog('hide'));
  $('#btn-fog-undo').addEventListener('click', fogUndo);

  $('#btn-frame-view').addEventListener('click', frameToCurrentView);
  $('#btn-frame-full').addEventListener('click', () => commitPlayerFrame(null));

  $('#btn-config').addEventListener('click', toggleConfig);
  $('#config-panel-close').addEventListener('click', () => setConfigOpen(false));
  $('#btn-notes').addEventListener('click', toggleNotes);
  const keepNotesBox = (box) => { notesPos = box; db.setMeta('notesPanelPos', box); };
  makeDraggable($('#notes-panel'), $('#notes-panel').querySelector('h3'), keepNotesBox);
  makeResizable($('#notes-panel'), $('#notes-resize'), keepNotesBox);
  $('#notes-close').addEventListener('click', () => setNotesOpen(false));
  $('#notes-add').addEventListener('click', addNote);
  $('#token-props-close').addEventListener('click', () => $('#token-props').classList.add('hidden'));

  // grille — application visuelle immédiate, persistance / diffusion différée
  const applyGridVisual = () => {
    const g = stage.scene.grid;
    g.cellPx = clamp(+$('#grid-size').value || 70, 4, 2000);
    g.offsetX = +$('#grid-offx').value || 0;
    g.offsetY = +$('#grid-offy').value || 0;
    g.color = $('#grid-color').value;
    g.opacity = clamp((+$('#grid-opacity').value || 0) / 100, 0, 1);
    g.width = clamp(+$('#grid-width').value || 1, 0.5, 6);
    g.subdiv = clamp(Math.round(+$('#grid-subdiv').value || 1), 1, 8);
    g.snap = $('#grid-snap').checked;
    g.showToPlayers = $('#grid-show').checked;
    stage.invalidate();
  };
  const gridPersist = debounce(async () => {
    await persistCurrentScene();
    if (selectedId === presentingId) push('grid', { sceneId: selectedId, grid: stage.scene.grid });
  }, 200);
  const onGridInput = () => { applyGridVisual(); gridPersist(); };
  ['#grid-size', '#grid-offx', '#grid-offy', '#grid-color', '#grid-opacity', '#grid-width']
    .forEach((s) => $(s).addEventListener('input', onGridInput));
  ['#grid-snap', '#grid-show', '#grid-subdiv'].forEach((s) => $(s).addEventListener('change', onGridInput));
  $('#btn-calibrate').addEventListener('click', () => {
    calibrating = true;
    showHint(tr('hint.calibrate'));
  });

  // props token
  const selectedToken = () => stage.tokens.find((x) => x.id === stage.selectedTokenId);
  const commitToken = afterTokenEdit;

  // apparence : disque plein ou image de la bibliothèque
  $('#tp-appear-disc').addEventListener('click', () => {
    const t = selectedToken();
    if (!t) return;
    t.imageRef = null;
    afterTokenEdit();
    renderAppearance();
  });
  $('#tp-import-token').addEventListener('click', () => $('#file-token').click());
  $('#tam-disc').addEventListener('click', () => setAppearance(null));
  $('#tam-import').addEventListener('click', () => $('#file-token').click());
  $('#file-token').addEventListener('change', async (e) => {
    const created = await importTokens([...e.target.files]);
    e.target.value = '';
    if (created.length) notifyLibrary();
    await reloadAll();
    // Le même champ fichier sert aux deux panneaux : sans cet aiguillage, une
    // image importée depuis l'édition d'un modèle irait au token sélectionné.
    if (editingTpl) {
      if (created[0]) { editingTpl.imageRef = created[0].id; await persistTpl(); }
      renderTplAppearance();
      return;
    }
    const t = selectedToken();
    if (t && created[0]) { t.imageRef = created[0].id; await afterTokenEdit(); }
    renderAppearance();
    if (!$('#token-appearance-menu').classList.contains('hidden')) closeAppearanceMenu();
  });

  const tpApply = debounce(async () => {
    const t = selectedToken();
    if (!t) return;
    t.label = $('#tp-label').value;
    t.type = ['pj', 'pnj'].includes($('#tp-type').value) ? $('#tp-type').value : null;
    t.initiative = $('#tp-init').value === '' ? null : Math.round(+$('#tp-init').value);
    t.def = $('#tp-def').value === '' ? null : Math.round(+$('#tp-def').value);
    t.atk = $('#tp-atk').value.trim() || null;
    t.dm = $('#tp-dm').value.trim() || null;
    markDmValidity($('#tp-dm'));
    t.color = $('#tp-color').value;
    t.sizeCells = clamp(+$('#tp-size').value || 1, 0.25, 8);
    t.visibleToPlayers = $('#tp-visible').checked;
    t.hpShare = $('#tp-hpshare').value;
    const hpMax = Math.max(0, Math.round(+$('#tp-hpmax').value || 0)) || null;
    t.hpMax = hpMax;
    if (hpMax == null) {
      t.hp = null;
    } else {
      t.hp = $('#tp-hp').value === '' ? hpMax : Math.max(0, Math.round(+$('#tp-hp').value || 0));
      if ($('#tp-hp').value === '') $('#tp-hp').value = t.hp;
    }
    await commitToken();
  }, 150);
  ['#tp-label', '#tp-color', '#tp-size', '#tp-hp', '#tp-hpmax', '#tp-init', '#tp-def', '#tp-atk', '#tp-dm']
    .forEach((s) => $(s).addEventListener('input', tpApply));
  ['#tp-visible', '#tp-hpshare', '#tp-type'].forEach((s) => $(s).addEventListener('change', tpApply));

  const adjustHp = async (sign) => {
    const t = selectedToken();
    if (!t || !(t.hpMax > 0)) return;
    const amt = Math.max(1, Math.round(+$('#tp-hp-amt').value || 1));
    t.hp = Math.max(0, (t.hp ?? t.hpMax) + sign * amt);
    $('#tp-hp').value = t.hp;
    await commitToken();
  };
  $('#tp-dmg').addEventListener('click', () => adjustHp(-1));
  $('#tp-heal').addEventListener('click', () => adjustHp(+1));

  $('#tp-dup').addEventListener('click', duplicateSelectedTokens);
  $('#tp-save-template').addEventListener('click', saveTokenAsTemplate);
  $('#tp-delete').addEventListener('click', () => {
    if (stage.selectedTokenId) deleteTokens([stage.selectedTokenId]);
  });
}

/** Molette de la souris sur un champ numérique / curseur = ajuste la valeur. */
function wireWheelNumbers() {
  document.addEventListener('wheel', (e) => {
    const el = e.target;
    if (!(el instanceof HTMLInputElement) || (el.type !== 'number' && el.type !== 'range')) return;
    e.preventDefault();
    const step = parseFloat(el.step) || 1;
    const min = el.min === '' ? -Infinity : parseFloat(el.min);
    const max = el.max === '' ? Infinity : parseFloat(el.max);
    const cur = parseFloat(el.value) || 0;
    let next = clamp(cur + (e.deltaY < 0 ? step : -step), min, max);
    next = Math.round(next * 1000) / 1000;
    if (next === cur) return;
    el.value = next;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }, { passive: false });
}

// ---------------------------------------------------------------- suivi d'initiative
function combatState() {
  if (!stage.scene) return null;
  if (!stage.scene.combat) {
    stage.scene.combat = { on: false, showPlayers: false, turnId: null, round: 1 };
  }
  return stage.scene.combat;
}

/** Tokens ayant une initiative, triés (init décroissante, puis nom). */
function combatants() {
  return stage.tokens
    .filter((t) => t.initiative != null)
    .sort((a, b) => (b.initiative - a.initiative)
      || (a.label || '￿').localeCompare(b.label || '￿', 'fr', { numeric: true }));
}

function isDowned(t) { return t.hpMax > 0 && (t.hp ?? t.hpMax) <= 0; }

function wireCombat() {
  $('#btn-combat').addEventListener('click', () => setCombatOn(!(combatState()?.on)));
  $('#init-close').addEventListener('click', () => setCombatOn(false));
  $('#init-prev').addEventListener('click', () => advanceTurn(-1));
  $('#init-next').addEventListener('click', () => advanceTurn(1));
  $('#init-players').addEventListener('click', toggleCombatShowPlayers);
}

/** Diffuse l'état du suivi d'initiative à la vue joueurs (visible seulement si
 *  le suivi est actif ET « afficher aux joueurs » est coché). */
function broadcastInitiative() {
  if (selectedId !== presentingId) return;
  const cs = stage.scene?.combat;
  push('initiative', {
    sceneId: selectedId,
    on: !!(cs && cs.on && cs.showPlayers),
    turnId: cs?.turnId ?? null,
    round: cs?.round ?? 1,
  });
}

function renderInitiativeBar() {
  const bar = $('#initiative-bar');
  const cs = stage.scene?.combat;
  if (!cs || !cs.on) { bar.classList.add('hidden'); return; }
  bar.classList.remove('hidden');

  const list = combatants();
  if (list.length && !list.some((t) => t.id === cs.turnId)) cs.turnId = list[0].id;
  if (!list.length) cs.turnId = null;

  $('#init-round').textContent = tr('combat.round', { n: cs.round || 1 });
  $('#init-players').classList.toggle('active', !!cs.showPlayers);
  $('#init-prev').disabled = !list.length;
  $('#init-next').disabled = !list.length;

  const host = $('#init-list');
  host.innerHTML = '';
  if (!list.length) {
    host.append(el('span', { class: 'init-empty', text: tr('combat.empty') }));
    return;
  }
  for (const t of list) {
    const chip = el('div', {
      class: 'init-chip' + (t.id === cs.turnId ? ' current' : '') + (isDowned(t) ? ' downed' : ''),
    });
    const sw = el('span', { class: 'init-swatch' });
    sw.style.background = t.color || '#c0392b';
    chip.append(
      el('span', { class: 'init-num', text: String(t.initiative) }),
      sw,
      el('span', { text: t.label || '—' }),
    );
    chip.addEventListener('click', () => setTurnTo(t.id));
    host.append(chip);
  }
}

async function setCombatOn(on) {
  const cs = combatState();
  if (!cs) return;
  cs.on = on;
  if (on && !cs.turnId) {
    cs.turnId = combatants()[0]?.id ?? null;
    cs.round = 1;
  }
  $('#btn-combat').classList.toggle('active', on);
  stage.setTurn(on ? cs.turnId : null);
  renderInitiativeBar();
  await persistCurrentScene();
  broadcastInitiative();
}

async function toggleCombatShowPlayers() {
  const cs = combatState();
  if (!cs) return;
  cs.showPlayers = !cs.showPlayers;
  $('#init-players').classList.toggle('active', cs.showPlayers);
  await persistCurrentScene();
  broadcastInitiative();
}

async function advanceTurn(dir) {
  const cs = stage.scene?.combat;
  if (!cs || !cs.on) return;
  const list = combatants();
  if (!list.length) return;
  let idx = list.findIndex((t) => t.id === cs.turnId);
  if (idx < 0) {
    idx = 0;
  } else {
    idx += dir;
    if (idx >= list.length) { idx = 0; cs.round = (cs.round || 1) + 1; }
    else if (idx < 0) { idx = list.length - 1; cs.round = Math.max(1, (cs.round || 1) - 1); }
  }
  cs.turnId = list[idx].id;
  await applyTurnChange();
}

async function setTurnTo(id) {
  const cs = stage.scene?.combat;
  if (!cs) return;
  cs.turnId = id;
  await applyTurnChange();
}

async function applyTurnChange() {
  const cs = stage.scene?.combat;
  stage.setTurn(cs?.on ? cs.turnId : null);
  renderInitiativeBar();
  await persistCurrentScene();
  broadcastInitiative();
}

/** Après un changement de token (init, PV, suppression) : revalide le tour courant. */
function refreshCombatAfterTokenChange() {
  const cs = stage.scene?.combat;
  if (!cs || !cs.on) { renderInitiativeBar(); return; }
  const list = combatants();
  const before = cs.turnId;
  if (list.length && !list.some((t) => t.id === before)) cs.turnId = list[0].id;
  if (!list.length) cs.turnId = null;
  stage.setTurn(cs.turnId);
  renderInitiativeBar();
  if (cs.turnId !== before) broadcastInitiative();
}

function resetCombatUI() {
  $('#initiative-bar').classList.add('hidden');
  $('#btn-combat').classList.remove('active');
  stage.setTurn(null);
}

function setTool(t) {
  tool = t;
  $$('.tool[data-tool]').forEach((b) => b.classList.toggle('active', b.dataset.tool === t));
  $('#fog-group').classList.toggle('hidden', t !== 'reveal' && t !== 'hide');
  $('#frame-group').classList.toggle('hidden', t !== 'frame');
  if (t !== 'reveal' && t !== 'hide') stage?.setBrushCursor(null);
  stage?.setFrameEditing(t === 'frame');
  if (t !== 'ruler') stage?.setRuler(null);
  if (t === 'frame') { updateFrameGroupUI(); showHint(tr('frame.hint')); }
  if (t === 'ruler') showHint(tr('ruler.hint'));
  const cursor = t === 'move' ? 'default' : (t === 'token' ? 'copy' : (t === 'grid' ? 'move' : 'crosshair'));
  $('#gm-canvas').style.cursor = cursor;
}

function updateFrameGroupUI() {
  const custom = !!stage.scene?.playerFrame;
  const el = $('#frame-state');
  el.textContent = tr(custom ? 'frame.stateCustom' : 'frame.stateFull');
  el.classList.toggle('on', custom);
  $('#btn-frame-full').disabled = !custom;
}

/** Enregistre le cadre « vue joueurs » de la scène, le persiste et le diffuse. */
async function commitPlayerFrame(rect) {
  if (!stage.scene) return;
  stage.setPlayerFrame(rect);
  updateFrameGroupUI();
  await persistCurrentScene();
  if (selectedId === presentingId) push('frame', { sceneId: selectedId, frame: rect || null });
}

/** « Cadrer sur ma vue » : la portion de carte visible dans la régie devient le cadre joueurs. */
function frameToCurrentView() {
  if (!stage.scene || !stage.image) return;
  const tl = stage.screenToWorld({ x: 0, y: 0 });
  const br = stage.screenToWorld({ x: stage.cssW, y: stage.cssH });
  const x = clamp(Math.min(tl.x, br.x), 0, stage.imgW);
  const y = clamp(Math.min(tl.y, br.y), 0, stage.imgH);
  const w = clamp(Math.max(tl.x, br.x), 0, stage.imgW) - x;
  const h = clamp(Math.max(tl.y, br.y), 0, stage.imgH) - y;
  if (w < 40 || h < 40) return;
  commitPlayerFrame({ x, y, w, h });
}

function setConfigOpen(open) {
  $('#config-panel').classList.toggle('hidden', !open);
  $('#btn-config').classList.toggle('active', open);
  if (open) syncGridPanel();
}
function toggleConfig() {
  setConfigOpen($('#config-panel').classList.contains('hidden'));
}
function closeFloaties() {
  setConfigOpen(false);
  setNotesOpen(false);
  setTplPropsOpen(false);
}

// ---------------------------------------------------------------- panneaux flottants
/** Géométrie retenue du panneau de notes : {left, top} en pixels dans .stage-wrap,
 *  plus {w, h} une fois redimensionné. null tant que rien n'a été touché — le
 *  panneau garde alors son ancrage CSS d'origine (en haut à droite, 230 px).
 *  Les enregistrements antérieurs ne portent que left/top : w/h restent absents,
 *  ce qui laisse la taille par défaut. */
let notesPos = null;

const PANEL_MIN_W = 200;
const PANEL_MIN_H = 150;

/** Borne une position pour qu'une bonne part du panneau reste visible : sinon on
 *  peut le pousser hors de la zone de carte et ne plus jamais le rattraper. */
function clampPanelPos(panel, left, top) {
  const host = panel.offsetParent;
  if (!host) return { left, top };
  const maxL = Math.max(0, host.clientWidth - panel.offsetWidth);
  const maxH = Math.max(0, host.clientHeight - panel.offsetHeight);
  return { left: clamp(left, 0, maxL), top: clamp(top, 0, maxH) };
}

/** Borne une taille : jamais plus petite qu'utilisable, jamais débordante. */
function clampPanelSize(panel, w, h) {
  const host = panel.offsetParent;
  const r = panel.getBoundingClientRect();
  const hr = host ? host.getBoundingClientRect() : { left: 0, top: 0 };
  const maxW = host ? Math.max(PANEL_MIN_W, host.clientWidth - (r.left - hr.left)) : w;
  const maxH = host ? Math.max(PANEL_MIN_H, host.clientHeight - (r.top - hr.top)) : h;
  return { w: clamp(w, PANEL_MIN_W, maxW), h: clamp(h, PANEL_MIN_H, maxH) };
}

/** Applique la géométrie retenue : ancrage left/top explicite, et taille si elle
 *  a été fixée. Une hauteur explicite prend le pas sur le max-height de .floaty,
 *  sinon le CSS écraserait le choix de l'utilisateur. */
function applyPanelPos(panel, pos) {
  if (!pos) return;
  const { left, top } = clampPanelPos(panel, pos.left, pos.top);
  panel.style.left = `${left}px`;
  panel.style.top = `${top}px`;
  panel.style.right = 'auto';
  if (pos.w && pos.h) {
    const { w, h } = clampPanelSize(panel, pos.w, pos.h);
    panel.style.width = `${w}px`;
    panel.style.height = `${h}px`;
    panel.style.maxHeight = 'none';
    panel.classList.add('sized');
  }
}

/** Rend au panneau sa géométrie CSS d'origine. */
function resetPanelPos(panel) {
  panel.style.left = panel.style.top = panel.style.right = '';
  panel.style.width = panel.style.height = panel.style.maxHeight = '';
  panel.classList.remove('sized');
}

/** Plomberie commune au déplacement et au redimensionnement : capture le pointeur
 *  sur la poignée, relaie chaque mouvement avec le déplacement depuis l'origine,
 *  puis prévient à la fin. `onStart` sert à relever l'état de départ. */
function onPointerDrag(handle, { onStart, onMove, onEnd }) {
  handle.addEventListener('pointerdown', (e) => {
    // bouton gauche seulement, et pas depuis un contrôle posé dans la poignée
    if (e.button !== 0 || e.target.closest('button, input, textarea, select')) return;
    e.preventDefault();
    const x0 = e.clientX, y0 = e.clientY;
    onStart?.(e);

    const move = (ev) => onMove(ev.clientX - x0, ev.clientY - y0, ev);
    const up = (ev) => {
      handle.releasePointerCapture?.(ev.pointerId);
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', up);
      handle.removeEventListener('pointercancel', up);
      onEnd?.();
    };
    // setPointerCapture jette si le pointeur a déjà disparu : le glisser doit
    // fonctionner quand même, la capture n'est qu'un confort.
    try { handle.setPointerCapture?.(e.pointerId); } catch { /* ignore */ }
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', up);
    handle.addEventListener('pointercancel', up);
  });
}

/** Géométrie courante du panneau, relative à son offsetParent. */
function panelBox(panel) {
  const r = panel.getBoundingClientRect();
  const h = panel.offsetParent.getBoundingClientRect();
  return { left: Math.round(r.left - h.left), top: Math.round(r.top - h.top),
           w: Math.round(r.width), h: Math.round(r.height) };
}

/** Rend un panneau flottant déplaçable par une poignée. */
function makeDraggable(panel, handle, onDrop) {
  let box = null;
  onPointerDrag(handle, {
    onStart: () => { box = panelBox(panel); },
    onMove: (dx, dy) => {
      const { left, top } = clampPanelPos(panel, box.left + dx, box.top + dy);
      panel.style.left = `${left}px`;
      panel.style.top = `${top}px`;
      panel.style.right = 'auto';
    },
    onEnd: () => onDrop?.(panelBox(panel)),
  });
}

/** Rend un panneau flottant redimensionnable par une poignée (coin bas-droit). */
function makeResizable(panel, handle, onDrop) {
  let box = null;
  onPointerDrag(handle, {
    onStart: () => {
      box = panelBox(panel);
      // Tant que le panneau reste ancré à droite (right: 12px), augmenter sa
      // largeur pousse son bord GAUCHE. On fige donc l'ancrage en left/top avant
      // de toucher à la taille, comme le fait le déplacement.
      panel.style.left = `${box.left}px`;
      panel.style.top = `${box.top}px`;
      panel.style.right = 'auto';
    },
    onMove: (dx, dy) => {
      const { w, h } = clampPanelSize(panel, box.w + dx, box.h + dy);
      panel.style.width = `${w}px`;
      panel.style.height = `${h}px`;
      panel.style.maxHeight = 'none';
      panel.classList.add('sized');
    },
    onEnd: () => onDrop?.(panelBox(panel)),
  });
}

// ---------------------------------------------------------------- notes du MJ
// Les notes vivent sur la scène (s.notes), comme ses tokens et sa grille : elles
// suivent donc la duplication et l'export sans magasin dédié, disparaissent avec
// la carte, et ne peuvent pas atteindre la vue joueurs — la synchro n'envoie que
// des charges explicites (grid, tokens, fog, frame, initiative, ping).
// Ids des notes DÉPLIÉES : le sens est inversé pour qu'une note inconnue du Set —
// donc toute note au chargement ou au changement de carte — s'affiche repliée.
// Hors du DOM, que renderNotes() reconstruit à chaque rendu.
const expandedNotes = new Set();

/** Notes de la carte ouverte. Renvoie le tableau vivant, créé au besoin. */
function currentNotes() {
  const sc = scenes.find((x) => x.id === selectedId);
  if (!sc) return null;
  if (!Array.isArray(sc.notes)) sc.notes = [];
  return sc.notes;
}

async function persistNotes() {
  const sc = scenes.find((x) => x.id === selectedId);
  if (sc) await db.put('scenes', sc);
}
const persistNotesSoon = debounce(persistNotes, 300);

function setNotesOpen(open) {
  const can = open && !!selectedId;
  $('#notes-panel').classList.toggle('hidden', !can);
  $('#btn-notes').classList.toggle('active', can);
  // Reposée à chaque ouverture : un panneau caché a une taille nulle, donc le
  // bornage ne peut pas se faire tant qu'il n'est pas affiché.
  if (can) { applyPanelPos($('#notes-panel'), notesPos); renderNotes(); }
}
function toggleNotes() {
  setNotesOpen($('#notes-panel').classList.contains('hidden'));
}

function renderNotes() {
  const host = $('#notes-list');
  if (!host) return;
  const notes = currentNotes();
  host.innerHTML = '';
  $('#notes-count').textContent = notes && notes.length ? String(notes.length) : '';

  if (!notes || !notes.length) {
    host.append(el('p', { class: 'notes-empty', text: tr('notes.empty') }));
    return;
  }
  for (const n of notes) host.append(noteCard(n));
}

function noteCard(n) {
  const collapsed = !expandedNotes.has(n.id);
  const wrap = el('div', { class: 'note' + (collapsed ? ' collapsed' : '') });

  const head = el('div', { class: 'note-head', draggable: 'true' }, [
    el('span', { class: 'note-caret', text: '▾' }),
  ]);
  const title = el('input', {
    class: 'note-title', type: 'text', maxlength: '60',
    value: n.title || '', placeholder: tr('notes.titlePlaceholder'),
  });
  title.addEventListener('click', (e) => e.stopPropagation());
  title.addEventListener('input', () => { n.title = title.value; persistNotesSoon(); });
  const del = el('button', { class: 'note-del', text: '✕', title: tr('notes.deleteTitle') });
  del.addEventListener('click', async (e) => {
    e.stopPropagation();
    const label = (n.title || '').trim() || tr('notes.untitled');
    if (!(await askConfirm(tr('notes.confirmDelete', { name: label })))) return;
    const notes = currentNotes();
    const i = notes.findIndex((x) => x.id === n.id);
    if (i >= 0) notes.splice(i, 1);
    expandedNotes.delete(n.id);
    await persistNotes();
    renderNotes();
  });
  head.append(title, del);
  head.addEventListener('click', () => {
    if (expandedNotes.has(n.id)) expandedNotes.delete(n.id); else expandedNotes.add(n.id);
    wrap.classList.toggle('collapsed');
  });

  // réordonnancement : même geste que les decks, sur un type distinct
  head.addEventListener('dragstart', (e) => {
    e.dataTransfer.setData('text/note-id', n.id);
    e.dataTransfer.effectAllowed = 'move';
    wrap.classList.add('dragging');
  });
  head.addEventListener('dragend', () => {
    wrap.classList.remove('dragging');
    $$('.note').forEach((x) => x.classList.remove('note-drop-before', 'note-drop-after'));
  });
  ;['dragenter', 'dragover'].forEach((ev) => wrap.addEventListener(ev, (e) => {
    if (!e.dataTransfer.types.includes('text/note-id') || wrap.classList.contains('dragging')) return;
    e.preventDefault();
    const r = wrap.getBoundingClientRect();
    const before = e.clientY < r.top + r.height / 2;
    wrap.classList.toggle('note-drop-before', before);
    wrap.classList.toggle('note-drop-after', !before);
  }));
  wrap.addEventListener('dragleave', (e) => {
    if (e.relatedTarget && wrap.contains(e.relatedTarget)) return;
    wrap.classList.remove('note-drop-before', 'note-drop-after');
  });
  wrap.addEventListener('drop', async (e) => {
    const before = wrap.classList.contains('note-drop-before');
    wrap.classList.remove('note-drop-before', 'note-drop-after');
    const id = e.dataTransfer.getData('text/note-id');
    if (!id || id === n.id) return;
    e.preventDefault();
    await moveNote(id, n.id, before);
  });

  const body = el('textarea', { class: 'note-body', rows: '6', placeholder: tr('notes.bodyPlaceholder') });
  body.value = n.body || '';
  body.addEventListener('click', (e) => e.stopPropagation());
  body.addEventListener('input', () => { n.body = body.value; persistNotesSoon(); });

  wrap.append(head, body);
  return wrap;
}

/** Réordonne une note : l'insère avant ou après `targetId`. */
async function moveNote(dragId, targetId, before) {
  const notes = currentNotes();
  if (!notes) return;
  const from = notes.findIndex((x) => x.id === dragId);
  if (from < 0) return;
  const [moved] = notes.splice(from, 1);
  const at = notes.findIndex((x) => x.id === targetId);
  if (at < 0) { notes.splice(from, 0, moved); return; }
  notes.splice(before ? at : at + 1, 0, moved);
  await persistNotes();
  renderNotes();
}

async function addNote() {
  const notes = currentNotes();
  if (!notes) return;
  const n = { id: uid('note'), title: '', body: '' };
  notes.push(n);
  expandedNotes.add(n.id);   // sinon « + Nouvelle note » semblerait ne rien faire
  await persistNotes();
  renderNotes();
  // curseur dans le titre de la note qu'on vient de créer
  $$('#notes-list .note-title').at(-1)?.focus();
}

function syncGridPanel() {
  if (!stage.scene) return;
  const d = defaultGrid();
  const g = stage.scene.grid || d;
  $('#grid-size').value = Math.round(g.cellPx);
  $('#grid-offx').value = Math.round(g.offsetX);
  $('#grid-offy').value = Math.round(g.offsetY);
  $('#grid-color').value = g.color || d.color;
  $('#grid-opacity').value = Math.round((g.opacity == null ? d.opacity : g.opacity) * 100);
  $('#grid-width').value = g.width || d.width;
  $('#grid-subdiv').value = Math.round(g.subdiv || 1);
  $('#grid-snap').checked = !!g.snap;
  $('#grid-show').checked = !!g.showToPlayers;
}

async function bulkFog(mode) {
  if (!stage.fog) return;
  pushFogUndo();
  if (mode === 'reveal') stage.fog.revealAll(); else stage.fog.hideAll();
  stage.invalidate();
  updateFogUndoBtn();
  await commitFog();
}

/** Persiste le masque de brouillard et le diffuse à la vue joueurs si besoin. */
async function commitFog() {
  await persistCurrentScene();
  if (selectedId === presentingId && stage.fog) {
    push('fog', { sceneId: selectedId, blob: await stage.fog.toBlob() });
  }
}

function updateFogUndoBtn() {
  const b = $('#btn-fog-undo');
  if (b) b.disabled = !(stage.fog && stage.fog.canUndo);
}

// ---------------------------------------------------------------- annulation (Ctrl+Z)
// Timeline partagée : coups de pinceau de brouillard + suppressions de tokens.
const undoStack = [];        // { kind:'fog' } | { kind:'del', tokens:[...] }
const UNDO_MAX = 12;

function trimUndo() { while (undoStack.length > UNDO_MAX) undoStack.shift(); }
function clearUndo() { undoStack.length = 0; }

function pushFogUndo() {
  stage.fog.pushUndo();
  undoStack.push({ kind: 'fog' });
  trimUndo();
}
function pushDeletedTokens(list) {
  if (!list.length) return;
  undoStack.push({ kind: 'del', tokens: list.map((t) => structuredClone(t)) });
  trimUndo();
}

/** Annule la dernière action annulable (brouillard ou suppression de token). */
async function undoLast() {
  const e = undoStack.pop();
  if (!e) return;
  if (e.kind === 'fog') {
    if (stage.fog && stage.fog.undo()) {
      stage.invalidate();
      updateFogUndoBtn();
      await commitFog();
    }
  } else if (e.kind === 'del') {
    const ids = [];
    for (const t of e.tokens) {
      if (!stage.tokens.some((x) => x.id === t.id)) { stage.tokens.push(structuredClone(t)); ids.push(t.id); }
    }
    if (!ids.length) return;
    stage.setSelection(ids);
    applySelectionUI();
    await afterTokenEdit();
    showHint(tr('undo.restored'));
  }
}

/** Bouton ↶ de la barre d'outils : annule uniquement le brouillard. */
async function fogUndo() {
  if (!stage.fog || !stage.fog.undo()) return;
  for (let i = undoStack.length - 1; i >= 0; i--) {
    if (undoStack[i].kind === 'fog') { undoStack.splice(i, 1); break; }
  }
  stage.invalidate();
  updateFogUndoBtn();
  await commitFog();
}

/** Supprime des tokens (par ids) en enregistrant l'action pour Ctrl+Z. */
async function deleteTokens(ids) {
  const set = ids instanceof Set ? ids : new Set(ids);
  const removed = stage.tokens.filter((t) => set.has(t.id));
  if (!removed.length) return;
  pushDeletedTokens(removed);
  stage.tokens = stage.tokens.filter((t) => !set.has(t.id));
  for (const id of set) stage.selectedIds.delete(id);
  stage.selectedTokenId = [...stage.selectedIds].pop() ?? null;
  $('#token-props').classList.add('hidden');
  applySelectionUI();
  await afterTokenEdit();
}

/** Ouvre les propriétés du token, ou les referme si elles sont déjà ouvertes pour lui. */
function toggleTokenProps(t) {
  const panel = $('#token-props');
  const openForThis = !panel.classList.contains('hidden') && stage.selectedTokenId === t.id;
  if (openForThis) panel.classList.add('hidden');
  else openTokenProps(t);
}

/** Affiche le bon panneau selon le nombre de tokens sélectionnés. */
function applySelectionUI() {
  const n = stage.selectedIds.size;
  if (n >= 2) {
    $('#token-props').classList.add('hidden');
    $('#mp-title').textContent = tr('multi.title', { n });
    $('#mp-delete').textContent = tr('multi.delete', { n });
    $('#mp-dup').textContent = tr('multi.duplicate', { n });
    $('#mp-size').value = '';
    $('#mp-init').value = '';
    $('#mp-def').value = '';
    $('#mp-atk').value = '';
    $('#mp-dm').value = '';
    markDmValidity($('#mp-dm'));
    $('#mp-hpmax').value = '';
    $('#mp-type').value = '';
    $('#mp-hpshare').value = '';
    $('#multi-props').classList.remove('hidden');
  } else {
    $('#multi-props').classList.add('hidden');
    if (n === 0) $('#token-props').classList.add('hidden');
  }
  renderTokenList();
}

/** Duplique le(s) token(s) sélectionné(s), décalé(s) d'une case, et sélectionne les copies. */
async function duplicateSelectedTokens() {
  const originals = stage.selectedTokens();
  if (!originals.length || !stage.scene) return;
  const cell = stage.scene.grid?.cellPx || 70;
  const newIds = [];
  for (const src of originals) {
    const copy = structuredClone(src);
    copy.id = uid('t');
    copy.pos = stage.snapWorld({ x: src.pos.x + cell, y: src.pos.y + cell });
    stage.tokens.push(copy);
    newIds.push(copy.id);
  }
  const propsOpen = !$('#token-props').classList.contains('hidden');
  stage.setSelection(newIds);
  if (newIds.length === 1 && propsOpen) {
    openTokenProps(stage.tokens.find((t) => t.id === newIds[0]));
  } else {
    applySelectionUI();
  }
  await afterTokenEdit();
}

function openTokenProps(t) {
  stage.selectOnly(t.id);
  $('#multi-props').classList.add('hidden');
  setTplPropsOpen(false);
  $('#tp-label').value = t.label || '';
  $('#tp-type').value = t.type === 'pj' || t.type === 'pnj' ? t.type : '';
  $('#tp-init').value = t.initiative ?? '';
  $('#tp-def').value = t.def ?? '';
  $('#tp-atk').value = atkText(t.atk);
  $('#tp-dm').value = t.dm ?? '';
  markDmValidity($('#tp-dm'));
  $('#tp-color').value = t.color || '#c0392b';
  $('#tp-size').value = t.sizeCells || 1;
  $('#tp-visible').checked = !!t.visibleToPlayers;
  $('#tp-hp').value = t.hp ?? '';
  $('#tp-hpmax').value = t.hpMax ?? '';
  $('#tp-hpshare').value = t.hpShare || 'off';
  $('#token-props').classList.remove('hidden');
  renderAppearance();
  renderTokenConditions();
  renderTokenList();
}

// ---------------------------------------------------------------- états (conditions)
const CONDITION_PRESETS = ['☠️', '😵', '💤', '🔥', '🩸', '⬇️', '🕸️', '🛡️', '⚡', '🐌'];

/** Éditeur d'états, pour une cible quelconque : un token de la scène comme un
 *  modèle de créature. `onChange` enregistre et redessine, à charge de l'appelant. */
function renderConditionsInto(presetHost, listHost, target, onChange) {
  if (!presetHost || !listHost) return;
  presetHost.innerHTML = '';
  listHost.innerHTML = '';
  if (!target) return;
  const conds = target.conditions || [];

  for (const emo of CONDITION_PRESETS) {
    const b = el('button', { class: 'cond-btn' + (conds.includes(emo) ? ' active' : ''), text: emo });
    b.addEventListener('click', () => toggleCondition(target, emo, onChange));
    presetHost.append(b);
  }
  for (const c of conds.filter((x) => !CONDITION_PRESETS.includes(x))) {
    const x = el('button', { class: 'cond-x', text: '✕' });
    x.addEventListener('click', () => toggleCondition(target, c, onChange));
    listHost.append(el('span', { class: 'cond-chip' }, [el('span', { text: c }), x]));
  }
  const add = el('button', { class: 'cond-btn cond-add', text: '＋', title: tr('props.condPrompt') });
  add.addEventListener('click', async () => {
    const v = ((await askPrompt(tr('props.condPrompt'))) || '').trim();
    if (v && !(target.conditions || []).includes(v)) {
      (target.conditions ||= []).push(v);
      onChange();
    }
  });
  listHost.append(add);
}

/** États du token sélectionné, dans le panneau ⚙. */
function renderTokenConditions() {
  const t = stage.tokens.find((x) => x.id === stage.selectedTokenId);
  renderConditionsInto($('#tp-cond-presets'), $('#tp-cond-list'), t, () => {
    afterTokenEdit();
    renderTokenConditions();
  });
}

function toggleCondition(target, c, onChange) {
  target.conditions ||= [];
  const i = target.conditions.indexOf(c);
  if (i >= 0) target.conditions.splice(i, 1);
  else target.conditions.push(c);
  if (!target.conditions.length) delete target.conditions;
  onChange();
}

// ---------------------------------------------------------------- liste des tokens (combat)
async function afterTokenEdit() {
  stage.invalidate();
  renderTokenList();
  refreshCombatAfterTokenChange();
  await persistCurrentScene();
  broadcastTokens();
}

function setTokenHp(t, value) {
  if (!(t.hpMax > 0)) return;
  t.hp = Math.max(0, Math.round(value || 0));
  if (stage.selectedTokenId === t.id) $('#tp-hp').value = t.hp;
  afterTokenEdit();
}

// ---------------------------------------------------------------- édition groupée
function wireMultiProps() {
  const sel = () => stage.selectedTokens();
  const commit = () => afterTokenEdit();
  const amount = () => Math.max(1, Math.round(+$('#mp-amount').value || 1));

  $('#mp-dmg').addEventListener('click', () => {
    for (const t of sel()) if (t.hpMax > 0) t.hp = Math.max(0, (t.hp ?? t.hpMax) - amount());
    commit();
  });
  $('#mp-heal').addEventListener('click', () => {
    for (const t of sel()) if (t.hpMax > 0) t.hp = (t.hp ?? 0) + amount();
    commit();
  });
  $('#mp-type').addEventListener('change', (e) => {
    const v = ['pj', 'pnj'].includes(e.target.value) ? e.target.value : null;
    if (e.target.value === '') return;
    for (const t of sel()) t.type = v;
    commit();
  });
  $('#mp-size').addEventListener('change', (e) => {
    if (e.target.value === '') return;
    const v = clamp(+e.target.value || 1, 0.25, 8);
    for (const t of sel()) t.sizeCells = v;
    commit();
  });
  $('#mp-init').addEventListener('change', (e) => {
    if (e.target.value === '') return;
    const v = Math.round(+e.target.value || 0);
    for (const t of sel()) t.initiative = v;
    commit();
  });
  $('#mp-def').addEventListener('change', (e) => {
    if (e.target.value === '') return;
    const v = Math.round(+e.target.value || 0);
    for (const t of sel()) t.def = v;
    commit();
  });
  $('#mp-atk').addEventListener('change', (e) => {
    const v = e.target.value.trim();
    if (v === '') return;
    for (const t of sel()) t.atk = v;
    commit();
  });
  $('#mp-dm').addEventListener('input', (e) => markDmValidity(e.target));
  $('#mp-dm').addEventListener('change', (e) => {
    const v = e.target.value.trim();
    if (v === '') return;
    for (const t of sel()) t.dm = v;
    commit();
  });
  $('#mp-hpmax').addEventListener('change', (e) => {
    if (e.target.value === '') return;
    const v = Math.max(0, Math.round(+e.target.value || 0)) || null;
    for (const t of sel()) {
      t.hpMax = v;
      t.hp = v == null ? null : Math.min(t.hp ?? v, v);
    }
    commit();
  });
  $('#mp-color').addEventListener('input', (e) => {
    for (const t of sel()) t.color = e.target.value;
    commit();
  });
  $('#mp-hpshare').addEventListener('change', (e) => {
    if (e.target.value === '') return;
    for (const t of sel()) t.hpShare = e.target.value;
    commit();
  });
  $('#mp-show').addEventListener('click', () => { for (const t of sel()) t.visibleToPlayers = true; commit(); });
  $('#mp-hide').addEventListener('click', () => { for (const t of sel()) t.visibleToPlayers = false; commit(); });
  $('#mp-dup').addEventListener('click', duplicateSelectedTokens);
  $('#mp-delete').addEventListener('click', () => deleteTokens(new Set(stage.selectedIds)));
  $('#multi-props-close').addEventListener('click', () => $('#multi-props').classList.add('hidden'));
}

function renderTokenList() {
  const host = $('#tl-rows');
  if (!host || !stage.scene) return;
  host.innerHTML = '';
  $('#tl-title').textContent = tr('tokens.title', { n: stage.tokens.length });
  if (!stage.tokens.length) {
    host.append(el('p', { class: 'tl-empty', text: tr('tokens.empty') }));
    return;
  }
  for (const t of sortedTokens()) host.append(tokenListRow(t));
}

// ---------------------------------------------------------------- ATK / DM
/** Notation de dés attendue pour les dégâts : « 2d6 », « 1d8 + 3 », « 1d10-1 ». */
const DM_RE = /^\s*\d*\s*d\s*\d+\s*(?:[+-]\s*\d+\s*)?$/i;

/** Signale une saisie hors format sans jamais la refuser : en pleine partie,
 *  mieux vaut une bordure orange qu'un champ qui se vide. */
function markDmValidity(input) {
  const v = input.value.trim();
  input.classList.toggle('dm-odd', v !== '' && !DM_RE.test(v));
}

/** Bonus d'attaque affiché avec son signe, comme sur une fiche de personnage.
 *  Le moins reste un tiret ASCII pour que la valeur se retape telle quelle. */
function fmtAtk(v) {
  return v == null ? '' : (v >= 0 ? '+' : '-') + Math.abs(v);
}

/** ATK à afficher. C'est désormais du texte libre — « +4 / +6 » pour une attaque
 *  multiple — mais les valeurs enregistrées avant ce changement sont des nombres :
 *  on les signe au vol plutôt que d'imposer une migration. */
function atkText(v) {
  return typeof v === 'number' ? fmtAtk(v) : (v ?? '');
}

/** Copie triée de stage.tokens pour l'affichage (n'altère pas l'ordre de rendu). */
function sortedTokens() {
  const byName = (a, b) => (a.label || '￿').localeCompare(b.label || '￿', 'fr', { numeric: true });
  const arr = [...stage.tokens];
  if (tlSort === 'type') {
    const rank = (t) => (t.type === 'pj' ? 0 : t.type === 'pnj' ? 1 : 2);
    arr.sort((a, b) => rank(a) - rank(b) || byName(a, b));
  } else {
    arr.sort((a, b) => (b.initiative ?? -Infinity) - (a.initiative ?? -Infinity) || byName(a, b));
  }
  return arr;
}

function tokenListRow(t) {
  const hasHp = t.hpMax > 0;
  const hp = t.hp ?? t.hpMax ?? 0;
  const ratio = hasHp ? clamp(hp / t.hpMax, 0, 1) : 0;
  const downed = hasHp && hp <= 0;
  const amount = () => Math.max(1, Math.round(+$('#tl-amount').value || 1));

  const row = el('div', {
    class: 'tl-row' + (t.type ? ' tl-' + t.type : '')
      + (stage.selectedIds.has(t.id) ? ' sel' : '') + (downed ? ' downed' : ''),
  });

  // initiative : « + init » si non définie, sinon champ éditable (aligné à droite)
  let init;
  if (t.initiative == null) {
    init = el('button', { class: 'tl-add tl-init-slot', text: tr('tokens.addInit'), title: tr('tokens.addInitTitle') });
    init.addEventListener('click', async (e) => {
      e.stopPropagation();
      const v = await askPrompt(tr('tokens.initPrompt'), { type: 'number', step: '1' });
      if (v !== null && v.trim() !== '') { t.initiative = Math.round(+v) || 0; afterTokenEdit(); }
    });
  } else {
    init = el('input', { class: 'tl-init tl-init-slot', type: 'number', step: '1', value: t.initiative, title: tr('tokens.initTitle') });
    init.addEventListener('click', (e) => e.stopPropagation());
    init.addEventListener('change', () => {
      t.initiative = init.value === '' ? null : Math.round(+init.value);
      if (stage.selectedTokenId === t.id) $('#tp-init').value = t.initiative ?? '';
      afterTokenEdit();
    });
  }

  // DEF : « + DEF » si non définie, sinon petit champ éditable
  let def;
  if (t.def == null) {
    def = el('button', { class: 'tl-add tl-def-slot', text: tr('tokens.addDef'), title: tr('tokens.addDefTitle') });
    def.addEventListener('click', async (e) => {
      e.stopPropagation();
      const v = await askPrompt(tr('tokens.defPrompt'), { type: 'number', step: '1' });
      if (v !== null && v.trim() !== '') { t.def = Math.round(+v) || 0; afterTokenEdit(); }
    });
  } else {
    def = el('span', { class: 'tl-def tl-def-slot', title: tr('tokens.defTitle') }, [
      el('span', { class: 'tl-def-lbl', text: 'DEF' }),
      (() => {
        const inp = el('input', { type: 'number', step: '1', value: t.def });
        inp.addEventListener('click', (e) => e.stopPropagation());
        inp.addEventListener('change', () => {
          t.def = inp.value === '' ? null : Math.round(+inp.value);
          if (stage.selectedTokenId === t.id) $('#tp-def').value = t.def ?? '';
          afterTokenEdit();
        });
        return inp;
      })(),
    ]);
  }

  // type : « + type » si non défini, sinon badge PJ/PNJ (clic = bascule)
  let badge;
  if (!t.type) {
    badge = el('button', { class: 'tl-add', text: tr('tokens.addType'), title: tr('tokens.addTypeTitle') });
    badge.addEventListener('click', (e) => { e.stopPropagation(); t.type = 'pnj'; afterTokenEdit(); });
  } else {
    const isPj = t.type === 'pj';
    badge = el('button', {
      class: 'tl-type ' + (isPj ? 'tl-type-pj' : 'tl-type-pnj'),
      text: isPj ? 'PJ' : 'PNJ', title: tr('tokens.toggleType'),
    });
    badge.addEventListener('click', (e) => {
      e.stopPropagation();
      t.type = isPj ? 'pnj' : 'pj';
      if (stage.selectedTokenId === t.id) $('#tp-type').value = t.type;
      afterTokenEdit();
    });
  }

  const swatch = (t.imageRef && thumbUrls.get(t.imageRef))
    ? el('img', { class: 'tl-swatch', src: thumbUrls.get(t.imageRef), alt: '', title: tr('tokens.chooseImage') })
    : el('span', { class: 'tl-swatch', title: tr('tokens.chooseImage') });
  if (!t.imageRef) swatch.style.background = t.color || '#c0392b';
  swatch.addEventListener('click', (e) => { e.stopPropagation(); openAppearanceMenu(t, swatch); });

  let name;
  if (t.label) {
    name = el('span', { class: 'tl-name', text: t.label, title: t.label });
  } else {
    name = el('button', { class: 'tl-name tl-add', text: tr('tokens.addName') });
    name.addEventListener('click', async (e) => {
      e.stopPropagation();
      const v = ((await askPrompt(tr('tokens.namePrompt'))) || '').trim();
      if (v) { t.label = v; afterTokenEdit(); }
    });
  }

  const gear = el('button', { class: 'tl-btn', text: '⚙', title: tr('tokens.configTitle') });
  gear.addEventListener('click', (e) => { e.stopPropagation(); toggleTokenProps(t); });

  const eye = el('button', {
    class: 'tl-btn tl-eye' + (t.visibleToPlayers ? ' on' : ''),
    text: '👁', title: t.visibleToPlayers ? tr('tokens.visibleYes') : tr('tokens.visibleNo'),
  });
  eye.addEventListener('click', (e) => {
    e.stopPropagation();
    t.visibleToPlayers = !t.visibleToPlayers;
    afterTokenEdit();
  });

  const del = el('button', { class: 'tl-x', text: '✕', title: tr('tokens.deleteTitle') });
  del.addEventListener('click', (e) => { e.stopPropagation(); deleteTokens([t.id]); });

  const line2 = el('div', { class: 'tl-line2' });
  line2.append(gear, eye, del);

  const hpWrap = el('span', { class: 'tl-hp' });
  if (hasHp) {
    const bar = el('span', { class: 'tl-hpbar' }, [el('i')]);
    bar.firstChild.style.width = `${ratio * 100}%`;
    bar.firstChild.style.background = ratio > 0.5 ? '#3a9d54' : (ratio > 0.25 ? '#c8922e' : '#c0392b');
    const cur = el('input', { class: 'tl-hp-cur', type: 'number', min: '0', value: hp });
    cur.addEventListener('click', (e) => e.stopPropagation());
    cur.addEventListener('change', () => setTokenHp(t, +cur.value));
    const dmg = el('button', { class: 'tl-btn', text: '−', title: tr('tokens.dmgTitle', { n: amount() }) });
    dmg.addEventListener('click', (e) => { e.stopPropagation(); setTokenHp(t, (t.hp ?? t.hpMax) - amount()); });
    const heal = el('button', { class: 'tl-btn', text: '+', title: tr('tokens.healTitle', { n: amount() }) });
    heal.addEventListener('click', (e) => { e.stopPropagation(); setTokenHp(t, (t.hp ?? 0) + amount()); });
    hpWrap.append(dmg, bar, cur, el('span', { class: 'tl-hp-max', text: `/ ${t.hpMax}` }), heal);
  } else {
    const add = el('button', { class: 'tl-add', text: tr('tokens.addHp') });
    add.addEventListener('click', async (e) => {
      e.stopPropagation();
      const raw = await askPrompt(tr('tokens.hpMaxPrompt'), { value: '10', type: 'number', min: '0', step: '1' });
      if (raw === null) return;
      const v = Math.max(0, Math.round(+raw || 0));
      if (v > 0) { t.hpMax = v; t.hp = v; afterTokenEdit(); }
    });
    hpWrap.append(add);
  }

  row.addEventListener('click', (e) => {
    if (e.ctrlKey || e.metaKey) {
      stage.toggleSelected(t.id);
    } else if (e.shiftKey && stage.selectedTokenId) {
      const order = sortedTokens();
      const a = order.findIndex((x) => x.id === stage.selectedTokenId);
      const b = order.findIndex((x) => x.id === t.id);
      if (a >= 0 && b >= 0) {
        const [lo, hi] = a < b ? [a, b] : [b, a];
        const anchor = stage.selectedTokenId;
        stage.setSelection([...new Set([...stage.selectedIds, ...order.slice(lo, hi + 1).map((x) => x.id)])]);
        stage.selectedTokenId = anchor;
      }
    } else {
      stage.selectOnly(t.id);
      stage.centerOn(t.pos);
    }
    applySelectionUI();
  });

  line2.append(hpWrap);
  row.append(badge, swatch, name, def, init, line2);

  // ATK / DM : troisième ligne, affichée seulement si l'un des deux est renseigné.
  // Pas de bouton « + » ici : la ligne d'un token neuf en compte déjà trois.
  if (t.atk != null || t.dm) {
    const line3 = el('div', { class: 'tl-line3' });

    if (t.atk != null) {
      // Texte libre : le bonus porte son signe, et une attaque multiple s'écrit
      // « +4 / +6 » — ce qu'un champ numérique rejetterait en silence.
      const inp = el('input', { class: 'tl-atk-inp', type: 'text', maxlength: '16', value: atkText(t.atk) });
      inp.addEventListener('click', (e) => e.stopPropagation());
      inp.addEventListener('change', () => {
        t.atk = inp.value.trim() || null;
        if (stage.selectedTokenId === t.id) $('#tp-atk').value = atkText(t.atk);
        afterTokenEdit();
      });
      line3.append(el('span', { class: 'tl-stat', title: tr('tokens.atkTitle') }, [
        el('span', { class: 'tl-stat-lbl', text: 'ATK' }), inp,
      ]));
    }

    if (t.dm) {
      const inp = el('input', { class: 'tl-dm-inp', type: 'text', maxlength: '16', value: t.dm });
      markDmValidity(inp);
      inp.addEventListener('click', (e) => e.stopPropagation());
      inp.addEventListener('input', () => markDmValidity(inp));
      inp.addEventListener('change', () => {
        t.dm = inp.value.trim() || null;
        if (stage.selectedTokenId === t.id) $('#tp-dm').value = t.dm ?? '';
        afterTokenEdit();
      });
      line3.append(el('span', { class: 'tl-stat tl-stat-dm', title: tr('tokens.dmTitle') }, [
        el('span', { class: 'tl-stat-lbl', text: 'DM' }), inp,
      ]));
    }

    row.append(line3);
  }
  return row;
}

// ---------------------------------------------------------------- apparence du token sélectionné
/** Grille de la bibliothèque d'images, pour une cible quelconque : un token de la
 *  scène comme un modèle. `onChange` enregistre et redessine. */
function renderAppearanceInto(host, target, onChange) {
  if (!host) return;
  host.innerHTML = '';
  const sel = target;
  for (const t of tokenLib) {
    const wrap = el('div', { class: 'tl-wrap' });
    const img = el('img', {
      alt: t.name, title: tr('appearance.use', { name: t.name }), src: thumbUrls.get(t.id) || '',
    });
    if (sel && sel.imageRef === t.id) img.style.borderColor = 'var(--accent)';
    img.addEventListener('click', () => {
      if (!sel) return;
      sel.imageRef = t.id;
      onChange();
    });
    const del = el('button', { class: 'tl-del', text: '✕', title: tr('appearance.removeLibTitle') });
    del.addEventListener('click', async (e) => {
      e.stopPropagation();
      if (!(await askConfirm(tr('appearance.confirmRemoveLib', { name: t.name })))) return;
      await db.del('tokenLibrary', t.id);
      notifyLibrary();
      tokenImages.delete(t.id);
      for (const tk of stage.tokens) if (tk.imageRef === t.id) tk.imageRef = null;
      await afterTokenEdit();
      await reloadAll();
    });
    wrap.append(img, del);
    host.append(wrap);
  }
}

/** Apparence du token sélectionné, dans le panneau ⚙. */
function renderAppearance() {
  const sel = stage.tokens.find((x) => x.id === stage.selectedTokenId);
  renderAppearanceInto($('#tp-lib-grid'), sel, () => {
    afterTokenEdit();
    renderAppearance();
  });
}

// ---- menu rapide d'apparence (clic sur la pastille d'un token) ----
let appearanceTargetId = null;

function openAppearanceMenu(t, anchorEl) {
  const r = anchorEl.getBoundingClientRect();
  appearanceTargetId = t.id;
  stage.selectOnly(t.id);
  applySelectionUI();

  const menu = $('#token-appearance-menu');
  const grid = $('#tam-grid');
  grid.innerHTML = '';
  for (const lib of tokenLib) {
    const img = el('img', { alt: lib.name, title: tr('appearance.use', { name: lib.name }), src: thumbUrls.get(lib.id) || '' });
    if (t.imageRef === lib.id) img.style.borderColor = 'var(--accent)';
    img.addEventListener('click', () => setAppearance(lib.id));
    grid.append(img);
  }
  if (!tokenLib.length) grid.append(el('p', { class: 'tl-empty', text: tr('appearance.noImages') }));

  menu.classList.remove('hidden');
  const mw = 190;
  let left = r.right + 8;
  if (left + mw > window.innerWidth - 8) left = r.left - mw - 8;
  menu.style.left = `${Math.max(8, left)}px`;
  menu.style.top = `${Math.min(r.top, window.innerHeight - menu.offsetHeight - 8)}px`;

  setTimeout(() => document.addEventListener('pointerdown', closeAppearanceOnOutside), 0);
}

function closeAppearanceMenu() {
  $('#token-appearance-menu').classList.add('hidden');
  appearanceTargetId = null;
  document.removeEventListener('pointerdown', closeAppearanceOnOutside);
}
function closeAppearanceOnOutside(e) {
  if (!e.target.closest('#token-appearance-menu')) closeAppearanceMenu();
}

async function setAppearance(imageRef) {
  const t = stage.tokens.find((x) => x.id === appearanceTargetId);
  if (t) { t.imageRef = imageRef; await afterTokenEdit(); }
  closeAppearanceMenu();
}

// ---------------------------------------------------------------- canvas : interactions
function broadcastTokens() {
  if (selectedId === presentingId) push('tokens', { sceneId: selectedId, tokens: structuredClone(stage.tokens) });
}
const broadcastTokensThrottled = throttle(broadcastTokens, 60);
const broadcastFogStroke = throttle((seg, radius, mode) => {
  if (selectedId === presentingId) push('fogStroke', { sceneId: selectedId, seg, radius, mode });
}, 40);
const broadcastGridThrottled = throttle(() => {
  if (stage.scene && selectedId === presentingId) push('grid', { sceneId: selectedId, grid: stage.scene.grid });
}, 80);

/** Rectangle monde normalisé et borné à l'image, à partir de deux coins. */
function rectFromWorld(a, b) {
  const x0 = clamp(Math.min(a.x, b.x), 0, stage.imgW);
  const y0 = clamp(Math.min(a.y, b.y), 0, stage.imgH);
  const x1 = clamp(Math.max(a.x, b.x), 0, stage.imgW);
  const y1 = clamp(Math.max(a.y, b.y), 0, stage.imgH);
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/** Met à jour la règle de mesure entre deux points monde (a = origine, b = fin). */
function updateRuler(a, b) {
  const cell = stage.scene?.grid?.cellPx || 70;
  const dx = b.x - a.x, dy = b.y - a.y;
  const euclid = Math.hypot(dx, dy) / cell;
  const squares = Math.max(Math.abs(dx), Math.abs(dy)) / cell;
  const text = `${Math.round(squares)} ${tr('ruler.cells')} (~${euclid.toFixed(1)})`;
  stage.setRuler({ x0: a.x, y0: a.y, x1: b.x, y1: b.y, text });
}

function wireCanvas() {
  const cv = $('#gm-canvas');
  let mode = null;            // 'pan' | 'token-drag' | 'fog' | 'calibrate' | 'grid-move' | 'grid-size' | 'marquee'
  let last = null;            // dernier point écran
  let dragToken = null;
  let dragGroup = null;       // [{ id, x0, y0 }] pour un déplacement groupé
  let dragOrigin = null;      // point monde au début du drag de token
  let fogLastWorld = null;
  let calStart = null;
  let marqStart = null;       // point monde au début du rectangle de sélection
  let gridMoveStart = null;   // { world, offX, offY }
  let gridSizeStart = null;   // { y, cell }
  let rulerStart = null;      // point monde au début d'une mesure
  let frameStart = null;      // coin monde au début du tracé du cadre joueurs
  let framePrev = null;       // cadre joueurs avant le tracé (pour annuler un micro-clic)

  const isBrushTool = () => tool === 'reveal' || tool === 'hide';
  const updateBrush = (p) => {
    if (stage.scene && isBrushTool() && p) {
      stage.setBrushCursor(p, brushPx, tool === 'hide' ? 'hide' : 'reveal');
    } else if (stage.brushCursor) {
      stage.setBrushCursor(null);
    }
  };

  cv.addEventListener('contextmenu', (e) => e.preventDefault());
  cv.addEventListener('wheel', (e) => {
    e.preventDefault();
    const p = stage.localPoint(e);
    stage.zoomAt(e.deltaY < 0 ? 1.12 : 1 / 1.12, p);
    updateBrush(p);
  }, { passive: false });
  cv.addEventListener('pointerleave', () => stage.setBrushCursor(null));

  // double-clic sur un token = ouvrir ses propriétés ; ailleurs = ping
  cv.addEventListener('dblclick', (e) => {
    if (!stage.scene) return;
    const p = stage.localPoint(e);
    // Réservé à l'outil ✋ : avec ⛃ Token un clic POSE un token (on en poserait
    // deux avant d'ouvrir le panneau), et avec les pinceaux le double-clic fait
    // partie du geste de peinture.
    const hit = tool === 'move' ? stage.tokenAt(p) : null;
    if (hit) { openTokenProps(hit); return; }   // pas de ping : il désignerait la case aux joueurs
    const w = stage.screenToWorld(p);
    stage.addPing(w);
    if (selectedId === presentingId) push('ping', { sceneId: selectedId, x: w.x, y: w.y });
  });

  cv.addEventListener('pointerdown', (e) => {
    if (!stage.scene) return;
    cv.setPointerCapture(e.pointerId);
    const p = stage.localPoint(e);
    last = p;
    const wantPan = e.button === 1 || e.button === 2 || spaceHeld;

    if (calibrating && e.button === 0) {
      mode = 'calibrate';
      calStart = stage.screenToWorld(p);
      return;
    }
    // outil grille + clic droit maintenu : glisser vertical = taille de case
    if (tool === 'grid' && e.button === 2 && stage.fog) {
      mode = 'grid-size';
      gridSizeStart = { y: p.y, cell: stage.scene.grid.cellPx };
      return;
    }
    if (wantPan) { mode = 'pan'; return; }
    if (!stage.fog) { mode = 'pan'; return; }

    if (tool === 'move') {
      const multi = e.shiftKey || e.ctrlKey || e.metaKey;
      const hit = stage.tokenAt(p);
      if (hit) {
        if (multi) {
          stage.toggleSelected(hit.id);
          applySelectionUI();
          mode = null;
        } else {
          if (!stage.selectedIds.has(hit.id)) { stage.selectOnly(hit.id); applySelectionUI(); }
          mode = 'token-drag';
          dragToken = stage.tokens.find((x) => x.id === hit.id);
          dragOrigin = stage.screenToWorld(p);
          dragGroup = stage.selectedIds.size > 1
            ? stage.selectedTokens().map((t) => ({ id: t.id, x0: t.pos.x, y0: t.pos.y }))
            : null;
        }
      } else if (multi) {
        mode = 'marquee';
        marqStart = stage.screenToWorld(p);
      } else {
        stage.clearSelection();
        applySelectionUI();
        mode = 'pan';
      }
    } else if (tool === 'reveal' || tool === 'hide') {
      mode = 'fog';
      pushFogUndo(); // mémorise l'état d'avant le trait (Ctrl+Z)
      const w = stage.screenToWorld(p);
      const radius = (brushPx / 2) / stage.cam.zoom;
      stage.fog.strokeSeg(w, w, radius, tool === 'hide' ? 'hide' : 'reveal');
      broadcastFogStroke({ from: w, to: w }, radius, tool === 'hide' ? 'hide' : 'reveal');
      fogLastWorld = w;
      stage.invalidate();
    } else if (tool === 'token') {
      createTokenAt(stage.snapWorld(stage.screenToWorld(p)));
      mode = null;
    } else if (tool === 'grid') {
      mode = 'grid-move';
      const g = stage.scene.grid;
      gridMoveStart = { world: stage.screenToWorld(p), offX: g.offsetX, offY: g.offsetY };
    } else if (tool === 'frame') {
      mode = 'frame';
      frameStart = stage.screenToWorld(p);
      framePrev = stage.scene?.playerFrame ? { ...stage.scene.playerFrame } : null;
    } else if (tool === 'ruler') {
      mode = 'ruler';
      rulerStart = stage.snapWorld(stage.screenToWorld(p));
      updateRuler(rulerStart, rulerStart);
    }
  });

  cv.addEventListener('pointermove', (e) => {
    const p = stage.localPoint(e);
    updateBrush(p);
    if (!mode) return;
    const dx = p.x - last.x, dy = p.y - last.y;
    last = p;

    if (mode === 'pan') { stage.panBy(dx, dy); }
    else if (mode === 'token-drag' && dragToken) {
      const snapped = stage.snapWorld(stage.screenToWorld(p));
      if (dragGroup) {
        const dX = snapped.x - stage.snapWorld(dragOrigin).x;
        const dY = snapped.y - stage.snapWorld(dragOrigin).y;
        for (const g of dragGroup) {
          const tk = stage.tokens.find((x) => x.id === g.id);
          if (tk) tk.pos = { x: g.x0 + dX, y: g.y0 + dY };
        }
      } else {
        dragToken.pos = snapped;
      }
      stage.invalidate();
      broadcastTokensThrottled();
    } else if (mode === 'marquee' && marqStart) {
      const w = stage.screenToWorld(p);
      stage.setMarquee({ x0: marqStart.x, y0: marqStart.y, x1: w.x, y1: w.y });
    } else if (mode === 'ruler' && rulerStart) {
      updateRuler(rulerStart, stage.snapWorld(stage.screenToWorld(p)));
    } else if (mode === 'frame' && frameStart) {
      stage.setPlayerFrame(rectFromWorld(frameStart, stage.screenToWorld(p)));
    } else if (mode === 'fog') {
      const w = stage.screenToWorld(p);
      const radius = (brushPx / 2) / stage.cam.zoom;
      const m = tool === 'hide' ? 'hide' : 'reveal';
      stage.fog.strokeSeg(fogLastWorld, w, radius, m);
      broadcastFogStroke({ from: fogLastWorld, to: w }, radius, m);
      fogLastWorld = w;
      stage.invalidate();
    } else if (mode === 'calibrate' && calStart) {
      const w = stage.screenToWorld(p);
      stage.setCalibrateRect({ x0: calStart.x, y0: calStart.y, x1: w.x, y1: w.y });
    } else if (mode === 'grid-move' && gridMoveStart) {
      const g = stage.scene.grid;
      const cell = g.cellPx || 1;
      const wrap = (v) => ((v % cell) + cell) % cell;
      const w = stage.screenToWorld(p);
      g.offsetX = wrap(gridMoveStart.offX + (w.x - gridMoveStart.world.x));
      g.offsetY = wrap(gridMoveStart.offY + (w.y - gridMoveStart.world.y));
      stage.invalidate();
      syncGridPanel();
      broadcastGridThrottled();
    } else if (mode === 'grid-size' && gridSizeStart) {
      const g = stage.scene.grid;
      g.cellPx = clamp(Math.round(gridSizeStart.cell + (gridSizeStart.y - p.y)), 4, 2000);
      stage.invalidate();
      syncGridPanel();
      showHint(tr('hint.cellSize', { px: g.cellPx }));
      broadcastGridThrottled();
    }
  });

  cv.addEventListener('pointerup', async (e) => {
    try { cv.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
    const finished = mode;
    mode = null;

    if (finished === 'token-drag') {
      dragGroup = null; dragOrigin = null;
      await persistCurrentScene();
      broadcastTokens();
    } else if (finished === 'ruler') {
      // clic sans glisser : rien à mesurer, on efface
      if (stage.ruler && stage.ruler.x0 === stage.ruler.x1 && stage.ruler.y0 === stage.ruler.y1) {
        stage.setRuler(null);
      }
      rulerStart = null;
    } else if (finished === 'frame') {
      frameStart = null;
      const f = stage.scene?.playerFrame;
      const ok = f && f.w >= 60 && f.h >= 60;
      await commitPlayerFrame(ok ? f : framePrev);
    } else if (finished === 'marquee') {
      const m = stage.marquee;
      stage.setMarquee(null);
      marqStart = null;
      if (m) {
        const add = e.shiftKey || e.ctrlKey || e.metaKey;
        const inRect = stage.tokenIdsInWorldRect(m.x0, m.y0, m.x1, m.y1);
        stage.setSelection(add ? [...new Set([...stage.selectedIds, ...inRect])] : inRect);
      }
      applySelectionUI();
    } else if (finished === 'grid-move' || finished === 'grid-size') {
      gridMoveStart = null;
      gridSizeStart = null;
      hideHint();
      syncGridPanel();
      await persistCurrentScene();
      if (selectedId === presentingId) push('grid', { sceneId: selectedId, grid: stage.scene.grid });
    } else if (finished === 'fog') {
      updateFogUndoBtn();
      await commitFog();
    } else if (finished === 'calibrate' && calStart) {
      const end = stage.screenToWorld(stage.localPoint(e));
      const cell = Math.round(Math.max(Math.abs(end.x - calStart.x), Math.abs(end.y - calStart.y)));
      const start = calStart;
      calibrating = false;
      calStart = null;
      stage.setCalibrateRect(null);
      hideHint();
      if (cell >= 4) {
        const g = stage.scene.grid;
        g.cellPx = cell;
        g.offsetX = ((Math.min(start.x, end.x) % cell) + cell) % cell;
        g.offsetY = ((Math.min(start.y, end.y) % cell) + cell) % cell;
        syncGridPanel();
        stage.invalidate();
        await persistCurrentScene();
        if (selectedId === presentingId) push('grid', { sceneId: selectedId, grid: g });
      }
    }
  });
}

/** Crée un token à la position monde donnée et le sélectionne. `overrides` : champs
 *  pré-remplis (depuis un modèle). Le nom / les PV se règlent depuis la liste ou ⚙. */
async function createTokenAt(worldPos, overrides = {}) {
  if (!stage.scene) return;
  const t = {
    id: uid('t'),
    label: '',
    type: null,
    initiative: null,
    color: '#c0392b',
    imageRef: null,
    sizeCells: 1,
    visibleToPlayers: true,
    hpMax: null,
    hp: null,
    hpShare: 'off',
    ...overrides,
    id: uid('t'),
    pos: worldPos,
  };
  if (t.hpMax > 0) { if (t.hp == null) t.hp = t.hpMax; } else { t.hpMax = null; t.hp = null; }
  if (Array.isArray(t.conditions) && !t.conditions.length) delete t.conditions;
  stage.tokens.push(t);
  stage.selectOnly(t.id);
  applySelectionUI();
  setTool('move');
  hideHint();
  await afterTokenEdit();
}

/** Bouton « + Ajouter un token » : pose un token au centre de la vue. */
function quickAddToken() {
  if (!stage.scene) return;
  createTokenAt(stage.snapWorld(stage.screenToWorld({ x: stage.cssW / 2, y: stage.cssH / 2 })));
}

// ---------------------------------------------------------------- édition d'un modèle
/** Modèle actuellement ouvert dans #tpl-props. Sert aussi de cible à l'import
 *  d'image : sans lui, #file-token affecterait l'image au token sélectionné. */
let editingTpl = null;

function setTplPropsOpen(open) {
  $('#tpl-props').classList.toggle('hidden', !open);
  if (!open) editingTpl = null;
}

function openTplProps(tpl) {
  editingTpl = tpl;
  // un seul panneau de propriétés à la fois
  $('#token-props').classList.add('hidden');
  $('#multi-props').classList.add('hidden');
  $('#tplp-name').value = tpl.name || '';
  $('#tplp-type').value = tpl.type === 'pj' || tpl.type === 'pnj' ? tpl.type : '';
  $('#tplp-init').value = tpl.initiative ?? '';
  $('#tplp-def').value = tpl.def ?? '';
  $('#tplp-atk').value = atkText(tpl.atk);
  $('#tplp-dm').value = tpl.dm ?? '';
  markDmValidity($('#tplp-dm'));
  $('#tplp-color').value = tpl.color || '#c0392b';
  $('#tplp-size').value = tpl.sizeCells || 1;
  $('#tplp-hpmax').value = tpl.hpMax ?? '';
  $('#tplp-hpshare').value = tpl.hpShare || 'off';
  setTplPropsOpen(true);
  renderTplAppearance();
  renderTplConditions();
}

/** Enregistre le modèle ouvert et rafraîchit sa puce : le nom et la couleur y
 *  sont visibles, la liste doit donc être redessinée.
 *
 *  Surtout, ne PAS passer par reloadAll() : il remplacerait le tableau templates
 *  par des objets neufs, et editingTpl devrait être réaffecté. Or les boutons
 *  d'apparence et d'états gardent une fermeture sur l'objet qu'ils ont reçu au
 *  rendu — après un échange, ils muteraient un orphelin et leurs clics seraient
 *  sans effet. editingTpl est l'élément même du tableau : le muter suffit. */
async function persistTpl() {
  if (!editingTpl) return;
  await db.put('templates', editingTpl);
  templates.sort((a, b) => (a.name || '').localeCompare(b.name || '', 'fr', { numeric: true }));
  renderTemplates();
  notifyLibrary();
}
const persistTplSoon = debounce(persistTpl, 200);

function renderTplAppearance() {
  renderAppearanceInto($('#tplp-lib-grid'), editingTpl, () => {
    persistTpl().then(renderTplAppearance);
  });
}
function renderTplConditions() {
  renderConditionsInto($('#tplp-cond-presets'), $('#tplp-cond-list'), editingTpl, () => {
    persistTpl().then(renderTplConditions);
  });
}

function wireTplProps() {
  const apply = debounce(() => {
    if (!editingTpl) return;
    editingTpl.name = $('#tplp-name').value.trim() || editingTpl.name;
    editingTpl.type = ['pj', 'pnj'].includes($('#tplp-type').value) ? $('#tplp-type').value : null;
    editingTpl.initiative = $('#tplp-init').value === '' ? null : Math.round(+$('#tplp-init').value);
    editingTpl.def = $('#tplp-def').value === '' ? null : Math.round(+$('#tplp-def').value);
    editingTpl.atk = $('#tplp-atk').value.trim() || null;
    editingTpl.dm = $('#tplp-dm').value.trim() || null;
    markDmValidity($('#tplp-dm'));
    editingTpl.color = $('#tplp-color').value;
    editingTpl.sizeCells = clamp(+$('#tplp-size').value || 1, 0.25, 8);
    editingTpl.hpMax = Math.max(0, Math.round(+$('#tplp-hpmax').value || 0)) || null;
    editingTpl.hpShare = $('#tplp-hpshare').value;
    persistTplSoon();
  }, 150);
  ['#tplp-name', '#tplp-init', '#tplp-def', '#tplp-atk', '#tplp-dm', '#tplp-color', '#tplp-size', '#tplp-hpmax']
    .forEach((sel) => $(sel).addEventListener('input', apply));
  ['#tplp-type', '#tplp-hpshare'].forEach((sel) => $(sel).addEventListener('change', apply));

  $('#tplp-appear-disc').addEventListener('click', () => {
    if (!editingTpl) return;
    editingTpl.imageRef = null;
    persistTpl().then(renderTplAppearance);
  });
  $('#tplp-import').addEventListener('click', () => $('#file-token').click());
  $('#tplp-close').addEventListener('click', () => setTplPropsOpen(false));
  $('#tplp-delete').addEventListener('click', async () => {
    if (!editingTpl) return;
    const { id, name } = editingTpl;
    if (!(await askConfirm(tr('templates.confirmDelete', { name })))) return;
    setTplPropsOpen(false);
    await db.del('templates', id);
    notifyLibrary();
    await reloadAll();
  });
}

// ---------------------------------------------------------------- modèles de créature
function renderTemplates() {
  const host = $('#template-list');
  if (!host) return;
  host.innerHTML = '';
  for (const tpl of templates) {
    const chip = el('div', { class: 'tpl-chip', title: tr('templates.placeTitle', { name: tpl.name }) });
    const sw = (tpl.imageRef && thumbUrls.get(tpl.imageRef))
      ? el('img', { class: 'tpl-sw', src: thumbUrls.get(tpl.imageRef), alt: '' })
      : el('span', { class: 'tpl-sw' });
    if (!tpl.imageRef) sw.style.background = tpl.color || '#c0392b';
    // ✎ plutôt qu'un double-clic : un clic simple pose déjà un token, un
    // double-clic en poserait donc deux avant d'ouvrir le panneau.
    const ed = el('button', { class: 'tpl-edit', text: '✎', title: tr('templates.editTitle') });
    ed.addEventListener('click', (e) => { e.stopPropagation(); openTplProps(tpl); });
    const x = el('button', { class: 'tpl-x', text: '✕', title: tr('templates.deleteTitle') });
    x.addEventListener('click', async (e) => {
      e.stopPropagation();
      if (await askConfirm(tr('templates.confirmDelete', { name: tpl.name }))) {
        await db.del('templates', tpl.id);
        notifyLibrary();
        await reloadAll();
      }
    });
    chip.append(sw, el('span', { class: 'tpl-name', text: tpl.name }), ed, x);
    chip.addEventListener('click', () => {
      if (!stage.scene) return;
      createTokenAt(stage.snapWorld(stage.screenToWorld({ x: stage.cssW / 2, y: stage.cssH / 2 })), templateToToken(tpl));
    });
    host.append(chip);
  }
}

async function saveTokenAsTemplate() {
  const t = stage.tokens.find((x) => x.id === stage.selectedTokenId);
  if (!t) return;
  const name = ((await askPrompt(tr('templates.namePrompt'), { value: t.label || '' })) || '').trim();
  if (!name) return;
  await db.put('templates', {
    id: uid('tpl'),
    name,
    color: t.color || '#c0392b',
    type: t.type ?? null,
    initiative: t.initiative ?? null,
    def: t.def ?? null,
    atk: t.atk ?? null,
    dm: t.dm ?? null,
    sizeCells: t.sizeCells || 1,
    hpMax: t.hpMax || null,
    hpShare: t.hpShare || 'off',
    conditions: Array.isArray(t.conditions) ? [...t.conditions] : [],
    imageRef: t.imageRef || null,
  });
  notifyLibrary();
  await reloadAll();
  showHint(tr('templates.saved', { name }));
}

// ---------------------------------------------------------------- bibliothèque de tokens (atelier)
// Tout ce qui relie la régie à l'atelier de tokens (tokens.html, fenêtre séparée) :
// ouverture de l'atelier, fenêtre « Bibliothèque » pour poser des tokens, et
// messages de synchro (voir library.js).

/** Prévient l'atelier qu'un modèle ou une image a changé côté régie. */
function notifyLibrary(extra = {}) {
  bus.send({ t: MSG_LIBRARY, ...extra });
}

function wireLibrary() {
  $('#btn-open-tokens').addEventListener('click', () => openTokensWindow());
  $('#btn-library').addEventListener('click', openLibraryModal);
  $('#lib-close').addEventListener('click', closeLibraryModal);
  $('#lib-workshop').addEventListener('click', () => openTokensWindow());
  $('#library-modal').addEventListener('click', (e) => { if (e.target.id === 'library-modal') closeLibraryModal(); });
  ['#lib-search', '#lib-type', '#lib-tag'].forEach((sel) => $(sel).addEventListener('input', renderLibraryGrid));
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !$('#library-modal').classList.contains('hidden')) {
      e.stopPropagation();
      closeLibraryModal();
    }
  }, true);

  // l'atelier signale sa présence ; on lui dit si une carte est ouverte
  bus.on('wsPing', () => bus.send({ t: 'gmPong', hasScene: !!stage.scene }));

  // l'atelier a modifié la bibliothèque : on recharge, en oubliant les images recadrées
  bus.on(MSG_LIBRARY, async (m) => {
    for (const id of [...(m.changedImages || []), ...(m.removedImages || [])]) {
      tokenImages.get(id)?.close?.();
      tokenImages.delete(id);
      const url = thumbUrls.get(id);
      if (url) { URL.revokeObjectURL(url); thumbUrls.delete(id); }
    }
    const editingId = editingTpl?.id;
    await reloadAll();
    // reloadAll remplace le tableau templates : on rebranche le panneau ouvert
    if (editingId) {
      const fresh = templates.find((x) => x.id === editingId);
      if (fresh) openTplProps(fresh); else setTplPropsOpen(false);
    }
    stage.invalidate();
    renderTokenList();
    if (!$('#library-modal').classList.contains('hidden')) renderLibraryGrid();
  });

  // l'atelier demande de poser des tokens sur la carte ouverte
  bus.on(MSG_PLACE, async (m) => {
    const raw = await db.get('templates', m.tplId);
    const count = clamp(Math.round(m.count || 1), 1, 20);
    const ok = !!(raw && stage.scene);
    if (ok) await placeTemplate(normalizeTemplate(raw), count);
    bus.send({ t: MSG_PLACED, tplId: m.tplId, count, ok });
  });
}

function openLibraryModal() {
  const tagSel = $('#lib-tag');
  const prev = tagSel.value;
  tagSel.innerHTML = '';
  tagSel.append(el('option', { value: '', text: tr('ws.tagAll') }));
  for (const g of allTags(templates)) tagSel.append(el('option', { value: g, text: g }));
  tagSel.value = [...tagSel.options].some((o) => o.value === prev) ? prev : '';
  $('#library-modal').classList.remove('hidden');
  renderLibraryGrid();
  $('#lib-search').focus();
}

function closeLibraryModal() {
  $('#library-modal').classList.add('hidden');
}

function renderLibraryGrid() {
  const host = $('#lib-grid');
  host.innerHTML = '';
  const list = templates.map(normalizeTemplate)
    .filter((x) => matchesTemplate(x, $('#lib-search').value, $('#lib-type').value, $('#lib-tag').value));
  for (const tpl of list) {
    const card = el('button', { class: 'ws-card', title: tr('templates.placeTitle', { name: tpl.name }) });
    const url = tpl.imageRef && thumbUrls.get(tpl.imageRef);
    const sw = url ? el('img', { class: 'ws-card-img', src: url, alt: '' }) : el('span', { class: 'ws-card-img' });
    sw.style.borderColor = tpl.color;
    if (!url) sw.style.background = tpl.color;
    const bits = [tpl.type?.toUpperCase(), tpl.hpMax ? `${tr('ws.hpShort')} ${tpl.hpMax}` : null, tpl.def != null ? `DEF ${tpl.def}` : null];
    card.append(sw,
      el('span', { class: 'ws-card-name', text: tpl.name }),
      el('span', { class: 'ws-card-stats', text: bits.filter(Boolean).join(' · ') }));
    card.addEventListener('click', async () => {
      const n = clamp(Math.round(+$('#lib-count').value || 1), 1, 20);
      if (await placeTemplate(tpl, n)) showHint(tr('ws.placed', { n, name: tpl.name }));
    });
    host.append(card);
  }
  if (!list.length) {
    host.append(el('p', { class: 'tl-empty', text: templates.length ? tr('ws.noMatch') : tr('lib.empty') }));
  }
}

/** Pose `count` tokens d'un modèle autour du centre de la vue, en petit carré,
 *  numérotés à la suite de ceux qui portent déjà ce nom (« Gobelin 3 », …). */
async function placeTemplate(tpl, count = 1) {
  if (!stage.scene) { showHint(tr('lib.noScene')); return false; }
  const base = templateToToken(tpl);
  const center = stage.snapWorld(stage.screenToWorld({ x: stage.cssW / 2, y: stage.cssH / 2 }));
  const step = (stage.scene.grid?.cellPx || 70) * (base.sizeCells || 1);
  const cols = Math.ceil(Math.sqrt(count));
  const rows = Math.ceil(count / cols);

  const name = tpl.name || '';
  const re = new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?: (\\d+))?$`);
  let last = 0;
  for (const t of stage.tokens) {
    const mm = name && re.exec(t.label || '');
    if (mm) last = Math.max(last, mm[1] ? +mm[1] : 1);
  }
  const numbered = name && (count > 1 || last > 0);

  const ids = [];
  for (let i = 0; i < count; i++) {
    const cx = (i % cols) - (cols - 1) / 2;
    const cy = Math.floor(i / cols) - (rows - 1) / 2;
    const t = {
      visibleToPlayers: true,
      ...base,
      label: numbered ? `${name} ${last + i + 1}` : name,
      conditions: [...base.conditions],
      id: uid('t'),
      pos: stage.snapWorld({ x: center.x + cx * step, y: center.y + cy * step }),
    };
    if (!(t.hpMax > 0)) { t.hpMax = null; t.hp = null; }
    if (!t.conditions.length) delete t.conditions;
    stage.tokens.push(t);
    ids.push(t.id);
  }
  stage.setSelection(ids);
  applySelectionUI();
  setTool('move');
  await afterTokenEdit();
  return true;
}

// ---------------------------------------------------------------- clavier
let spaceHeld = false;
let _toolBeforeRuler = 'move';

/** Ctrl+Alt+M : active / désactive l'outil règle de mesure. */
function toggleRuler() {
  if (tool === 'ruler') {
    setTool(_toolBeforeRuler || 'move');
  } else {
    _toolBeforeRuler = tool;
    setTool('ruler');
  }
}

/** Raccourcis à lettre, tous préfixés par Ctrl+Alt : une frappe isolée ne doit
 *  plus lancer la recherche de texte du navigateur. Indexés sur la touche
 *  physique (e.code), pas sur le caractère produit. */
const CTRL_ALT_KEYS = {
  v: () => setTool('move'),
  r: () => setTool('reveal'),
  h: () => setTool('hide'),
  t: () => setTool('token'),
  g: () => toggleConfig(),
  a: () => quickAddToken(),
  n: () => advanceTurn(1),
  f: () => stage.fit(),
  m: () => toggleRuler(),
  b: () => toggleNotes(),          // b comme bloc-notes : n est pris par « combattant suivant »
};

function wireKeyboard() {
  window.addEventListener('keydown', (e) => {
    if (e.target?.matches?.('input, textarea, select, [contenteditable="true"]')) return;
    if (e.code === 'Space') { spaceHeld = true; $('#gm-canvas').style.cursor = 'grab'; return; }
    if (!stage.scene) return;
    const k = e.key.toLowerCase();

    // Testé AVANT les branches (e.ctrlKey || e.metaKey || e.altKey) qui suivent,
    // sinon Ctrl+Alt+Z y retomberait au lieu d'être ignoré.
    // On lit e.code et non e.key : sur plusieurs dispositions, Ctrl+Alt se comporte
    // comme AltGr et compose un autre caractère (« é », « € »…), ce qui donnerait
    // un e.key inutilisable. La touche physique, elle, ne bouge pas.
    if (e.ctrlKey && e.altKey) {
      const action = e.code.startsWith('Key') ? CTRL_ALT_KEYS[e.code.slice(3).toLowerCase()] : null;
      if (action) { e.preventDefault(); action(); }
      return;
    }

    // Ctrl/Cmd+Z : annuler le dernier coup de pinceau de brouillard
    if ((e.ctrlKey || e.metaKey) && k === 'z' && !e.shiftKey) {
      e.preventDefault();
      undoLast();
      return;
    }
    // Ctrl/Cmd+D : dupliquer le(s) token(s) sélectionné(s)
    if ((e.ctrlKey || e.metaKey) && k === 'd') {
      e.preventDefault();
      duplicateSelectedTokens();
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return; // laisse les raccourcis navigateur
    if ((e.key === 'Delete' || e.key === 'Backspace') && stage.selectedIds.size) {
      deleteTokens(new Set(stage.selectedIds));
    }
    // flèches : décale le(s) token(s) sélectionné(s) d'une case
    if (e.key.startsWith('Arrow') && stage.selectedIds.size) {
      e.preventDefault();
      const cell = stage.scene?.grid?.cellPx || 70;
      const dx = (e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0) * cell;
      const dy = (e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0) * cell;
      for (const t of stage.selectedTokens()) t.pos = { x: t.pos.x + dx, y: t.pos.y + dy };
      stage.invalidate();
      afterTokenEdit();
    }
    if (e.key === 'Escape') {
      stage.clearSelection();
      applySelectionUI();
      // Replie la multi-sélection de cartes sur la seule carte ouverte.
      if (sceneSel.size > 1) { sceneSel = selectedId ? new Set([selectedId]) : new Set(); renderSidebar(); }
      stage.setRuler(null);
      if (tool === 'frame' || tool === 'ruler') setTool('move');
      closeFloaties(); closeAppearanceMenu(); calibrating = false; stage.setCalibrateRect(null); hideHint();
    }
  });
  window.addEventListener('keyup', (e) => {
    if (e.code === 'Space') { spaceHeld = false; setTool(tool); }
  });
}

// ---------------------------------------------------------------- hint
let hintTimer = null;
function showHint(msg) {
  clearTimeout(hintTimer);
  const h = $('#hint');
  h.textContent = msg;
  h.classList.add('show');
  hintTimer = setTimeout(() => h.classList.remove('show'), 4000);
}
function hideHint() { clearTimeout(hintTimer); $('#hint').classList.remove('show'); }
