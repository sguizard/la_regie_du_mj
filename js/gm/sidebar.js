// La Régie du MJ — Copyright (C) 2026 Sébastien Guizard — GPL-3.0-or-later
// ===== Régie : barre latérale (decks, cartes, sauvegarde) =====

import { $, uid, el, $$ } from '../util.js';
import * as db from '../db.js';
import { importScenes } from '../import.js';
import { t as tr } from '../i18n.js';
import { buildBackup, isEmptyBackup, isBackupFormat, restoreBackup } from '../backup.js';
import * as sheets from '../sheets.js';
import { scenesOfDeck as filterDeckScenes, visibleSceneOrder as sceneOrder, copyScene, nextSceneOrder as nextOrderIn } from '../model/scenes.js';
import { S } from './state.js';
import { askPrompt, showHint, askConfirm } from './ui.js';
import { reloadAll, selectScene, thumbUrls, tokenImages } from './scene.js';
import { setBlackout, refreshStorage } from './topbar.js';
import { setConfigOpen } from './toolbar.js';
import { resetCombatUI } from './combat.js';
import { setNotesOpen } from './notes.js';
import { clearUndo } from './fog.js';
import { renderTokenList } from './tokens.js';
import { quickAddToken } from './canvas.js';

// Decks pliés, par id (chaîne vide pour « Sans deck »). Doit vivre hors du DOM :
// renderDeckList() reconstruit la liste entière, ce qui effacerait la classe CSS.
export const collapsedDecks = new Set();

// ---------------------------------------------------------------- sidebar
export function wireSidebar() {
  $('#btn-add-map').addEventListener('click', () => $('#file-map').click());
  $('#btn-add-deck').addEventListener('click', addDeck);
  $('#btn-add-token').addEventListener('click', quickAddToken);
  $('#tl-sort').addEventListener('change', (e) => {
    S.tlSort = e.target.value;
    db.setMeta('tokenSort', S.tlSort);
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
  const order = S.decks.reduce((m, d) => Math.max(m, d.order), 0) + 1;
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
  S.selectedId = S.presentingId = null;
  await db.setMeta('gmSceneId', null);
  await db.setMeta('presentingSceneId', null);
  if (S.blackout) await setBlackout(false);
  S.stage.setScene(null, null);
  S.bus.send({ t: 'clear' });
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
  await sheets.reloadSheets();
  refreshStorage();
  showHint(tr('backup.done'));
}

export function renderSidebar() { renderDeckList(); }

// ---------------------------------------------------------------- sélection de cartes
/** Cartes d'un deck, filtrées par la recherche et triées comme à l'affichage. */
function scenesOfDeck(deckId) {
  return filterDeckScenes(S.scenes, deckId, $('#search').value);
}

/** Ordre à plat des cartes telles qu'affichées — sert de repère à la plage Maj. */
function visibleSceneOrder() {
  return sceneOrder(S.scenes, S.decks, $('#search').value);
}

/** Retire de la sélection les cartes qui n'existent plus. */
export function pruneSceneSel() {
  for (const id of [...S.sceneSel]) if (!S.scenes.some((s) => s.id === id)) S.sceneSel.delete(id);
}

/** Cartes sélectionnées, dans l'ordre d'affichage (l'ordre du Set ne veut rien dire). */
function selectedScenes() {
  return visibleSceneOrder().filter((s) => S.sceneSel.has(s.id));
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
      const d = S.decks.find((x) => x.id === deckId);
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
  for (const d of S.decks) {
    const sec = deckSection(d.id, d.name, true);
    if (sec) host.append(sec);
  }
}

function sceneRow(s) {
  const row = el('div', {
    class: 'scene-row' + (s.id === S.selectedId ? ' selected' : '') + (s.id === S.presentingId ? ' presenting' : '')
      + (S.sceneSel.has(s.id) ? ' sel' : ''),
    draggable: 'true',
  });
  const thumb = el('img', { class: 'scene-thumb', alt: '' });
  if (thumbUrls.has(s.id)) thumb.src = thumbUrls.get(s.id);
  const label = el('span', { class: 'scene-label', text: s.name, title: s.name });

  // ⧉ et ✕ agissent sur toute la sélection quand cette ligne en fait partie.
  const inSel = () => S.sceneSel.has(s.id) && S.sceneSel.size > 1;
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
      if (S.sceneSel.has(s.id)) S.sceneSel.delete(s.id); else S.sceneSel.add(s.id);
      renderSidebar();
    } else if (e.shiftKey && S.selectedId) {
      const order = visibleSceneOrder();
      const a = order.findIndex((x) => x.id === S.selectedId);
      const b = order.findIndex((x) => x.id === s.id);
      if (a >= 0 && b >= 0) {
        const [lo, hi] = a < b ? [a, b] : [b, a];
        for (const x of order.slice(lo, hi + 1)) S.sceneSel.add(x.id);
        renderSidebar();
      }
    } else {
      S.sceneSel = new Set([s.id]);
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
    if (name && name !== s.name) { s.name = name; await db.put('scenes', s); if (s.id === S.selectedId) $('#scene-name').textContent = name; }
    else label.textContent = s.name;
  });
  label.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); label.blur(); } });

  row.addEventListener('dragstart', (e) => {
    // Glisser une ligne hors sélection ramène la sélection à cette seule ligne
    // (même règle que les tokens sur le plateau).
    if (!S.sceneSel.has(s.id)) { S.sceneSel = new Set([s.id]); renderSidebar(); }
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

  const siblings = S.scenes.filter((x) => (x.deckId ?? null) === deckId && !ids.includes(x.id))
    .sort((a, b) => a.order - b.order);
  const idx = afterScene ? siblings.findIndex((x) => x.id === afterScene.id) + 1 : siblings.length;
  siblings.splice(idx, 0, ...moving);
  siblings.forEach((x, i) => { x.order = i + 1; touched.add(x); });

  for (const src of sourceDecks) {
    if (src === deckId) continue;
    S.scenes.filter((x) => (x.deckId ?? null) === src).sort((a, b) => a.order - b.order)
      .forEach((x, i) => { x.order = i + 1; touched.add(x); });
  }

  await Promise.all([...touched].map((x) => db.put('scenes', x)));
  await reloadAll();
}

/** Réordonne un deck : l'insère avant ou après `targetId`. */
async function moveDeck(dragId, targetId, before) {
  const dragged = S.decks.find((d) => d.id === dragId);
  if (!dragged || dragId === targetId) return;

  const rest = S.decks.filter((d) => d.id !== dragId);
  const at = rest.findIndex((d) => d.id === targetId);
  if (at < 0) return;
  rest.splice(before ? at : at + 1, 0, dragged);
  rest.forEach((d, i) => { d.order = i + 1; });

  await Promise.all(rest.map((d) => db.put('decks', d)));
  await reloadAll();
}

async function removeDeck(deckId) {
  if (!(await askConfirm(tr('confirm.deleteDeck')))) return;
  for (const s of S.scenes.filter((x) => x.deckId === deckId)) { s.deckId = null; await db.put('scenes', s); }
  await db.del('decks', deckId);
  collapsedDecks.delete(deckId);
  await reloadAll();
}

/** Copie d'une carte, placée en fin de son deck. `nextOrder` évite les collisions
 *  d'ordre quand on duplique plusieurs cartes du même deck d'un seul coup. */
function sceneCopy(s, nextOrder) {
  return copyScene(s, { id: uid('scene'), name: `${s.name} ${tr('scene.copySuffix')}`, order: nextOrder });
}

/** Prochain `order` libre dans un deck. */
function nextSceneOrder(deckId) {
  return nextOrderIn(S.scenes, deckId);
}

async function duplicateScene(id) {
  const s = S.scenes.find((x) => x.id === id);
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
  S.sceneSel = new Set(copies.map((c) => c.id));
  await reloadAll();
  refreshStorage();
}

async function deleteScene(id) {
  const s = S.scenes.find((x) => x.id === id);
  if (!s) return;
  if (!(await askConfirm(tr('confirm.deleteScene', { name: s.name })))) return;
  await removeScenes([id]);
}

/** Suppression groupée : une seule confirmation, qui annonce le nombre de cartes. */
async function deleteScenes(ids) {
  const list = ids.filter((id) => S.scenes.some((s) => s.id === id));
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
    S.sceneSel.delete(id);
  }

  if (ids.includes(S.presentingId)) {
    S.presentingId = null;
    await db.setMeta('presentingSceneId', null);
    S.bus.send({ t: 'clear' });
  }
  if (ids.includes(S.selectedId)) {
    S.selectedId = null;
    await db.setMeta('gmSceneId', null);
    S.stage.setScene(null, null);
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
