// La Régie du MJ — Copyright (C) 2026 Sébastien Guizard — GPL-3.0-or-later
// ===== Atelier de tokens (fenêtre séparée) =====
// Crée et entretient la bibliothèque de tokens : un « token » de la bibliothèque
// est un modèle (store `templates`) avec son image cadrée (store `tokenLibrary`).
// La régie lit la même base ; on la prévient de chaque changement par le canal
// de synchro, et on peut lui demander de poser des tokens sur la carte ouverte.

import { $, $$, el, uid, clamp, debounce, makeThumbnail, downscaleImage } from './util.js';
import * as db from './db.js';
import { Bus } from './sync.js';
import { initI18n, t as tr, getLang, setLang, availableLangs } from './i18n.js';
import {
  MSG_LIBRARY, MSG_PLACE, MSG_PLACED, DEFAULT_COLOR,
  normalizeTemplate, matchesTemplate, allTags, sortTemplates,
} from './library.js';
import { TokenFramer, exportToken, defaultFrame } from './token-frame.js';

const MAX_SOURCE_SIDE = 1024;   // image d'origine conservée pour recadrer
const CONDITION_PRESETS = ['☠️', '😵', '💤', '🔥', '🩸', '⬇️', '🕸️', '🛡️', '⚡', '🐌'];
const LANG_NAMES = { fr: 'Français', en: 'English', es: 'Español' };

let templates = [];               // modèles normalisés, triés par nom
let images = [];                  // lignes de tokenLibrary
const thumbUrls = new Map();      // id image -> objectURL
let current = null;               // modèle en cours d'édition (élément de `templates`)
let currentImage = null;          // ligne tokenLibrary de l'image du modèle en cours
let framer;
let bus;
let gmAlive = 0;                  // horodatage du dernier signe de vie de la régie
let gmHasScene = false;

// ---------------------------------------------------------------- démarrage
init();

async function init() {
  initI18n();
  document.title = tr('ws.title');
  wireLangSelect();
  await db.openDB();
  bus = new Bus();
  framer = new TokenFramer($('#ws-frame'), onFrameChange);

  bus.on(MSG_LIBRARY, () => reload());
  bus.on('gmPong', (m) => { gmAlive = performance.now(); gmHasScene = !!m.hasScene; updateGmPill(); });
  bus.on(MSG_PLACED, (m) => {
    const tpl = templates.find((x) => x.id === m.tplId);
    showHint(m.ok
      ? tr('ws.placed', { n: m.count, name: tpl?.name || '' })
      : tr('ws.placeNoScene'));
  });
  const ping = () => bus.send({ t: 'wsPing' });
  ping();
  setInterval(() => { ping(); updateGmPill(); }, 2500);

  wireToolbar();
  wireEditor();
  wireUndo();
  window.addEventListener('langchange', () => {
    updateUndoBtn();
    document.title = tr('ws.title');
    renderTagFilter();
    renderGrid();
    updateGmPill();
    if (current) renderConditions();
  });
  window.addEventListener('resize', () => framer.draw());

  await reload();
  const wanted = new URLSearchParams(location.search).get('tpl');
  if (wanted && templates.some((x) => x.id === wanted)) await select(wanted);
}

function wireLangSelect() {
  const sel = $('#lang-select');
  for (const l of availableLangs()) sel.append(el('option', { value: l, text: LANG_NAMES[l] || l.toUpperCase() }));
  sel.value = getLang();
  sel.addEventListener('change', () => setLang(sel.value));
  window.addEventListener('langchange', () => { sel.value = getLang(); });
}

function updateGmPill() {
  const on = gmAlive > 0 && performance.now() - gmAlive < 6000;
  const pill = $('#ws-gm-status');
  pill.classList.toggle('pill-on', on);
  pill.classList.toggle('pill-off', !on);
  pill.textContent = on
    ? (gmHasScene ? tr('ws.gmReady') : tr('ws.gmNoScene'))
    : tr('ws.gmClosed');
  $('#ws-place').disabled = !(on && gmHasScene);
}

// ---------------------------------------------------------------- données
async function reload() {
  const [tpls, imgs] = await Promise.all([db.getAll('templates'), db.getAll('tokenLibrary')]);
  templates = sortTemplates(tpls.map(normalizeTemplate));
  images = imgs;
  // l'image en cours d'édition doit rester l'objet du tableau (sinon on modifierait une copie périmée)
  if (currentImage) currentImage = images.find((i) => i.id === currentImage.id) || null;
  for (const [id, url] of thumbUrls) {
    if (!images.some((i) => i.id === id)) { URL.revokeObjectURL(url); thumbUrls.delete(id); }
  }
  for (const i of images) {
    if (!thumbUrls.has(i.id) && i.thumbBlob) thumbUrls.set(i.id, URL.createObjectURL(i.thumbBlob));
  }
  // le modèle édité a pu être modifié ou supprimé ailleurs (régie)
  if (current) {
    const fresh = templates.find((x) => x.id === current.id);
    if (fresh) { current = fresh; fillEditor(); } else { current = null; showEditor(false); }
  }
  renderTagFilter();
  renderGrid();
  renderImages();
}

function notify(extra = {}) {
  bus.send({ t: MSG_LIBRARY, ...extra });
}

async function saveTemplate(tpl = current) {
  if (!tpl) return;
  await db.put('templates', { ...tpl });
  notify();
  flashSaved();
}

function setThumb(id, blob) {
  const old = thumbUrls.get(id);
  if (old) URL.revokeObjectURL(old);
  thumbUrls.set(id, URL.createObjectURL(blob));
}

function baseName(file) {
  return (file.name || '').replace(/\.[a-z0-9]+$/i, '').replace(/[_-]+/g, ' ').trim() || tr('misc.unnamed');
}

/** Image importée -> ligne tokenLibrary cadrée par défaut (source conservée). */
async function createImage(file) {
  const sourceBlob = await downscaleImage(file.slice(0, file.size, file.type), MAX_SOURCE_SIDE);
  const bmp = await createImageBitmap(sourceBlob);
  const frame = defaultFrame();
  const imageBlob = await exportToken(bmp, frame);
  bmp.close?.();
  const thumbBlob = await makeThumbnail(imageBlob, 128);
  const row = { id: uid('tok'), name: baseName(file), imageBlob, thumbBlob, sourceBlob, frame };
  await db.put('tokenLibrary', row);
  images.push(row);
  setThumb(row.id, thumbBlob);
  return row;
}

async function removeTemplates(ids) {
  for (const id of ids) await db.del('templates', id);
  templates = templates.filter((x) => !ids.includes(x.id));
  if (current && ids.includes(current.id)) { current = null; showEditor(false); }
  notify();
}

function blankTemplate(name) {
  return normalizeTemplate({ id: uid('tpl'), name: name || tr('ws.newName') });
}

// ---------------------------------------------------------------- barre du haut + bibliothèque
function wireToolbar() {
  $('#ws-new').addEventListener('click', async () => {
    await flushPending();
    const tpl = blankTemplate();
    pushUndo('ws.undoCreate', () => removeTemplates([tpl.id]));
    templates.push(tpl);
    sortTemplates(templates);
    await saveTemplate(tpl);
    renderGrid();
    await select(tpl.id);
    $('#ws-name').select();
  });
  $('#ws-import').addEventListener('click', () => $('#ws-file').click());
  $('#ws-file').addEventListener('change', async (e) => {
    await createFromFiles([...e.target.files]);
    e.target.value = '';
  });
  $('#ws-search').addEventListener('input', renderGrid);
  $('#ws-type-filter').addEventListener('change', renderGrid);
  $('#ws-tag-filter').addEventListener('change', renderGrid);

  const drop = $('#ws-drop');
  const lib = $('.ws-lib');
  lib.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('drag-over'); });
  lib.addEventListener('dragleave', (e) => { if (!lib.contains(e.relatedTarget)) drop.classList.remove('drag-over'); });
  lib.addEventListener('drop', async (e) => {
    e.preventDefault();
    drop.classList.remove('drag-over');
    await createFromFiles([...e.dataTransfer.files]);
  });
}

/** Un token par image : nom tiré du fichier, image cadrée au centre. */
async function createFromFiles(files) {
  const imgs = files.filter((f) => f.type.startsWith('image/'));
  if (!imgs.length) return;
  await flushPending();
  let last = null;
  const createdIds = [];
  pushUndo('ws.undoCreate', () => removeTemplates(createdIds));
  for (const f of imgs) {
    const row = await createImage(f);
    const tpl = blankTemplate(row.name);
    tpl.imageRef = row.id;
    templates.push(tpl);
    createdIds.push(tpl.id);
    await db.put('templates', { ...tpl });
    last = tpl;
  }
  sortTemplates(templates);
  notify();
  renderTagFilter();
  renderGrid();
  renderImages();
  if (last) await select(last.id);
  showHint(tr('ws.created', { n: imgs.length }));
}

function renderTagFilter() {
  const sel = $('#ws-tag-filter');
  const prev = sel.value;
  sel.innerHTML = '';
  sel.append(el('option', { value: '', text: tr('ws.tagAll') }));
  for (const g of allTags(templates)) sel.append(el('option', { value: g, text: g }));
  sel.value = [...sel.options].some((o) => o.value === prev) ? prev : '';
}

function statLine(tpl) {
  const bits = [];
  if (tpl.type) bits.push(tpl.type.toUpperCase());
  if (tpl.hpMax) bits.push(`${tr('ws.hpShort')} ${tpl.hpMax}`);
  if (tpl.def != null) bits.push(`DEF ${tpl.def}`);
  if (tpl.initiative != null) bits.push(`Init ${tpl.initiative}`);
  return bits.join(' · ');
}

function swatch(tpl, cls) {
  const url = tpl.imageRef && thumbUrls.get(tpl.imageRef);
  const node = url ? el('img', { class: cls, src: url, alt: '' }) : el('span', { class: cls });
  node.style.borderColor = tpl.color || DEFAULT_COLOR;
  if (!url) node.style.background = tpl.color || DEFAULT_COLOR;
  return node;
}

function renderGrid() {
  const host = $('#ws-grid');
  host.innerHTML = '';
  const q = $('#ws-search').value;
  const type = $('#ws-type-filter').value;
  const tag = $('#ws-tag-filter').value;
  const list = templates.filter((x) => matchesTemplate(x, q, type, tag));
  for (const tpl of list) {
    const card = el('button', { class: 'ws-card' + (current?.id === tpl.id ? ' sel' : ''), title: tpl.name });
    card.append(
      swatch(tpl, 'ws-card-img'),
      el('span', { class: 'ws-card-name', text: tpl.name || tr('misc.unnamed') }),
      el('span', { class: 'ws-card-stats', text: statLine(tpl) }),
    );
    card.addEventListener('click', () => select(tpl.id));
    host.append(card);
  }
  if (!list.length) host.append(el('p', { class: 'tl-empty', text: templates.length ? tr('ws.noMatch') : tr('ws.libraryEmpty') }));
  $('#ws-count').textContent = tr('ws.total', { n: templates.length });
}

// ---------------------------------------------------------------- éditeur
function showEditor(on) {
  $('#ws-editor').classList.toggle('hidden', !on);
  $('#ws-empty').classList.toggle('hidden', on);
  if (on) framer.draw();
}

async function select(id, { keepFocus = false } = {}) {
  if (!keepFocus) await flushPending();
  current = templates.find((x) => x.id === id) || null;
  showEditor(!!current);
  if (!current) return;
  fillEditor();
  await loadCurrentImage();
  renderGrid();
}

function fillEditor() {
  const c = current;
  $('#ws-name').value = c.name;
  $('#ws-type').value = c.type || '';
  $('#ws-color').value = c.color;
  $('#ws-size').value = c.sizeCells;
  $('#ws-init').value = c.initiative ?? '';
  $('#ws-def').value = c.def ?? '';
  $('#ws-hpmax').value = c.hpMax ?? '';
  $('#ws-atk').value = c.atk ?? '';
  $('#ws-dm').value = c.dm ?? '';
  $('#ws-hpshare').value = c.hpShare;
  $('#ws-tags').value = c.tags.join(', ');
  $('#ws-notes').value = c.notes;
  framer.ringColor = c.color;
  renderConditions();
  renderImages();
}

/** Charge dans le cadreur l'image du modèle (sa source si on l'a gardée). */
async function loadCurrentImage() {
  currentImage = images.find((i) => i.id === current?.imageRef) || null;
  let bmp = null;
  const blob = currentImage?.sourceBlob || currentImage?.imageBlob;
  if (blob) { try { bmp = await createImageBitmap(blob); } catch { /* image illisible */ } }
  framer.setSource(bmp, currentImage?.frame);
  frameBefore = { ...framer.frame };
  syncFrameControls();
}

function syncFrameControls() {
  const f = framer.frame;
  const has = !!framer.bmp;
  $('#ws-zoom').value = f.zoom;
  $('#ws-bg-on').checked = !!f.bg;
  if (f.bg) $('#ws-bg').value = f.bg;
  for (const s of ['#ws-zoom', '#ws-bg-on', '#ws-bg', '#ws-recenter']) $(s).disabled = !has;
}

function readFields() {
  const c = current;
  if (!c) return;
  c.name = $('#ws-name').value.trim() || c.name;
  c.type = ['pj', 'pnj'].includes($('#ws-type').value) ? $('#ws-type').value : null;
  c.color = $('#ws-color').value;
  c.sizeCells = clamp(+$('#ws-size').value || 1, 0.25, 8);
  c.initiative = $('#ws-init').value === '' ? null : Math.round(+$('#ws-init').value);
  c.def = $('#ws-def').value === '' ? null : Math.round(+$('#ws-def').value);
  c.hpMax = Math.max(0, Math.round(+$('#ws-hpmax').value || 0)) || null;
  c.atk = $('#ws-atk').value.trim() || null;
  c.dm = $('#ws-dm').value.trim() || null;
  c.hpShare = $('#ws-hpshare').value;
  c.tags = [...new Set($('#ws-tags').value.split(',').map((s) => s.trim()).filter(Boolean))];
  c.notes = $('#ws-notes').value;
  framer.ringColor = c.color;
  framer.draw();
}

// Enregistrements différés : on les force avant de changer de modèle ou de poser.
let pendingFields = false;
let pendingImage = false;
let fieldsBurst = false;   // une étape d'annulation déjà ouverte pour la saisie en cours
let frameBurst = false;
const saveFieldsSoon = debounce(async () => {
  fieldsBurst = false;
  if (!pendingFields) return;
  pendingFields = false;
  await saveTemplate();
  sortTemplates(templates);
  renderTagFilter();
  renderGrid();
}, 300);
const saveImageSoon = debounce(() => { frameBurst = false; if (pendingImage) saveImage(); }, 400);

async function flushPending() {
  fieldsBurst = false;
  frameBurst = false;
  if (pendingFields) { pendingFields = false; await saveTemplate(); }
  if (pendingImage) await saveImage();
}

function wireEditor() {
  const onField = () => {
    if (!current) return;
    if (!fieldsBurst) { snapshotTemplate(current, 'ws.undoEdit'); fieldsBurst = true; }
    readFields();
    pendingFields = true;
    saveFieldsSoon();
  };
  ['#ws-name', '#ws-color', '#ws-size', '#ws-init', '#ws-def', '#ws-hpmax', '#ws-atk', '#ws-dm', '#ws-tags', '#ws-notes']
    .forEach((s) => $(s).addEventListener('input', onField));
  ['#ws-type', '#ws-hpshare'].forEach((s) => $(s).addEventListener('change', onField));

  // cadrage
  $('#ws-zoom').addEventListener('input', () => framer.set({ zoom: +$('#ws-zoom').value }));
  const applyBg = () => framer.set({ bg: $('#ws-bg-on').checked ? $('#ws-bg').value : '' });
  $('#ws-bg-on').addEventListener('change', applyBg);
  $('#ws-bg').addEventListener('input', () => { $('#ws-bg-on').checked = true; applyBg(); });
  $('#ws-recenter').addEventListener('click', () => framer.set({ x: 0, y: 0, zoom: 1 }));

  $('#ws-change-image').addEventListener('click', () => $('#ws-file-one').click());
  $('#ws-file-one').addEventListener('change', async (e) => {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f || !current) return;
    const row = await createImage(f);
    await useImage(row.id);
  });
  $('#ws-disc').addEventListener('click', () => useImage(null));

  $('#ws-place').addEventListener('click', placeOnMap);
  $('#ws-dup').addEventListener('click', duplicateCurrent);
  $('#ws-delete').addEventListener('click', deleteCurrent);
}

let frameBefore = null;      // cadrage d'avant le geste en cours
function onFrameChange(f) {
  $('#ws-zoom').value = f.zoom;
  if (!frameBurst && currentImage && frameBefore) {
    const row = currentImage;
    const before = frameBefore;
    pushUndo('ws.undoFrame', async () => { await applyFrame(row, before); });
    frameBurst = true;
  }
  pendingImage = true;
  saveImageSoon();
}

/** Ré-exporte l'image cadrée sous le même id : les tokens déjà posés suivent. */
async function saveImage() {
  pendingImage = false;
  const row = currentImage;
  if (!row || !framer.bmp) return;
  if (!row.sourceBlob) row.sourceBlob = row.imageBlob;   // ancienne image : on garde l'original
  row.frame = { ...framer.frame };
  frameBefore = { ...row.frame };
  row.imageBlob = await exportToken(framer.bmp, row.frame);
  row.thumbBlob = await makeThumbnail(row.imageBlob, 128);
  await db.put('tokenLibrary', row);
  setThumb(row.id, row.thumbBlob);
  notify({ changedImages: [row.id] });
  renderGrid();
  renderImages();
  flashSaved();
}

async function useImage(imageId) {
  if (!current) return;
  await flushPending();
  if (current.imageRef === imageId) return;
  snapshotTemplate(current, 'ws.undoImage');
  current.imageRef = imageId;
  await saveTemplate();
  await loadCurrentImage();
  renderGrid();
  renderImages();
}

function renderImages() {
  const host = $('#ws-images');
  host.innerHTML = '';
  for (const row of images) {
    const wrap = el('div', { class: 'tl-wrap' });
    const img = el('img', { alt: row.name, title: tr('appearance.use', { name: row.name }), src: thumbUrls.get(row.id) || '' });
    if (current?.imageRef === row.id) img.style.borderColor = 'var(--accent)';
    img.addEventListener('click', () => useImage(row.id));
    const del = el('button', { class: 'tl-del', text: '✕', title: tr('appearance.removeLibTitle') });
    del.addEventListener('click', (e) => { e.stopPropagation(); deleteImage(row); });
    wrap.append(img, del);
    host.append(wrap);
  }
  if (!images.length) host.append(el('p', { class: 'tl-empty', text: tr('appearance.noImages') }));
}

async function deleteImage(row) {
  const users = templates.filter((x) => x.imageRef === row.id);
  const msg = users.length
    ? tr('ws.confirmDeleteImageUsed', { name: row.name, n: users.length })
    : tr('appearance.confirmRemoveLib', { name: row.name });
  if (!(await askConfirm(msg))) return;
  await flushPending();
  const rowCopy = { ...row };
  const userIds = users.map((u) => u.id);
  pushUndo('ws.undoDeleteImage', async () => {
    await db.put('tokenLibrary', rowCopy);
    for (const id of userIds) {
      const u = templates.find((x) => x.id === id);
      if (u) { u.imageRef = rowCopy.id; await db.put('templates', { ...u }); }
    }
    notify({ changedImages: [rowCopy.id] });
  });
  for (const u of users) { u.imageRef = null; await db.put('templates', { ...u }); }
  await db.del('tokenLibrary', row.id);
  images = images.filter((i) => i.id !== row.id);
  notify({ removedImages: [row.id] });
  if (current && users.includes(current)) await loadCurrentImage();
  await reload();
}

function renderConditions() {
  const host = $('#ws-cond-presets');
  host.innerHTML = '';
  if (!current) return;
  const conds = current.conditions;
  const all = [...CONDITION_PRESETS, ...conds.filter((c) => !CONDITION_PRESETS.includes(c))];
  for (const c of all) {
    const b = el('button', { class: 'cond-btn' + (conds.includes(c) ? ' active' : ''), text: c });
    b.addEventListener('click', async () => {
      snapshotTemplate(current, 'ws.undoEdit');
      const i = conds.indexOf(c);
      if (i >= 0) conds.splice(i, 1); else conds.push(c);
      renderConditions();
      await saveTemplate();
    });
    host.append(b);
  }
}

async function duplicateCurrent() {
  if (!current) return;
  await flushPending();
  const copy = normalizeTemplate({ ...structuredClone(current), id: uid('tpl'), name: tr('ws.copyName', { name: current.name }) });
  const srcId = current.id;
  pushUndo('ws.undoCreate', async () => { await removeTemplates([copy.id]); return srcId; });
  templates.push(copy);
  sortTemplates(templates);
  await saveTemplate(copy);
  await select(copy.id);
}

async function deleteCurrent() {
  if (!current) return;
  if (!(await askConfirm(tr('templates.confirmDelete', { name: current.name })))) return;
  await flushPending();
  const id = current.id;
  const before = structuredClone(current);
  pushUndo('ws.undoDelete', async () => (await restoreTemplate(before)).id);
  current = null;
  await db.del('templates', id);
  templates = templates.filter((x) => x.id !== id);
  notify();
  showEditor(false);
  renderTagFilter();
  renderGrid();
}

async function placeOnMap() {
  if (!current) return;
  await flushPending();
  const count = clamp(Math.round(+$('#ws-place-count').value || 1), 1, 20);
  bus.send({ t: MSG_PLACE, tplId: current.id, count });
}

// ---------------------------------------------------------------- annulation (Ctrl+Z)
// Pile d'actions inverses. Une saisie continue (taper un nom, glisser l'image)
// ne compte que pour une étape : on mémorise l'état d'avant au premier changement.
const UNDO_MAX = 100;
const undoStack = [];

function pushUndo(label, undo) {
  undoStack.push({ label, undo });
  if (undoStack.length > UNDO_MAX) undoStack.shift();
  updateUndoBtn();
}

function updateUndoBtn() {
  const b = $('#ws-undo');
  if (!b) return;
  const last = undoStack[undoStack.length - 1];
  b.disabled = !last;
  b.title = last ? tr('ws.undoTitle', { what: tr(last.label) }) : tr('ws.undoNothing');
}

/** Mémorise l'état d'un modèle avant modification (restauration complète). */
function snapshotTemplate(tpl, label) {
  const before = structuredClone(tpl);
  pushUndo(label, () => restoreTemplate(before));
}

async function restoreTemplate(before) {
  let tpl = templates.find((x) => x.id === before.id);
  if (tpl) {
    for (const k of Object.keys(tpl)) delete tpl[k];
    Object.assign(tpl, structuredClone(before));
  } else {
    tpl = structuredClone(before);
    templates.push(tpl);
  }
  sortTemplates(templates);
  await db.put('templates', { ...tpl });
  notify();
  return tpl;
}

/** Ré-exporte une image avec un cadrage donné (hors éditeur si besoin). */
async function applyFrame(row, frame) {
  row.frame = { ...frame };
  let bmp = (currentImage === row) ? framer.bmp : null;
  const ownBmp = !bmp;
  if (!bmp) bmp = await createImageBitmap(row.sourceBlob || row.imageBlob);
  row.imageBlob = await exportToken(bmp, row.frame);
  if (ownBmp) bmp.close?.();
  row.thumbBlob = await makeThumbnail(row.imageBlob, 128);
  await db.put('tokenLibrary', row);
  setThumb(row.id, row.thumbBlob);
  notify({ changedImages: [row.id] });
}

async function undoLast() {
  const entry = undoStack.pop();
  updateUndoBtn();
  if (!entry) { showHint(tr('ws.undoNothing')); return; }
  // les saisies en attente appartiennent à l'étape qu'on annule : on les abandonne
  pendingFields = false;
  pendingImage = false;
  fieldsBurst = false;
  frameBurst = false;
  const focusId = await entry.undo();
  await reload();
  const id = focusId ?? current?.id;
  if (id && templates.some((x) => x.id === id)) await select(id, { keepFocus: true });
  else if (current && !templates.some((x) => x.id === current.id)) { current = null; showEditor(false); }
  renderGrid();
  showHint(tr('ws.undone', { what: tr(entry.label) }));
}

function wireUndo() {
  $('#ws-undo').addEventListener('click', undoLast);
  document.addEventListener('keydown', (e) => {
    if (!$('#confirm-modal').classList.contains('hidden')) return;
    const k = e.key.toLowerCase();
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && k === 'z') {
      // y compris dans un champ texte : une seule annulation, celle de l'atelier
      e.preventDefault();
      if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
      undoLast();
    }
  });
  updateUndoBtn();
}

// ---------------------------------------------------------------- petits retours visuels
let savedTimer = null;
function flashSaved() {
  const s = $('#ws-saved');
  s.textContent = tr('ws.saved');
  s.classList.add('show');
  clearTimeout(savedTimer);
  savedTimer = setTimeout(() => s.classList.remove('show'), 1200);
}

let hintTimer = null;
function showHint(msg) {
  clearTimeout(hintTimer);
  const h = $('#hint');
  h.textContent = msg;
  h.classList.add('show');
  hintTimer = setTimeout(() => h.classList.remove('show'), 3500);
}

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
      document.removeEventListener('keydown', onKey, true);
      resolve(v);
    };
    const onOk = () => done(true);
    const onCancel = () => done(false);
    const onKey = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); done(false); }
      else if (e.key === 'Enter') { e.preventDefault(); done(true); }
    };
    ok.addEventListener('click', onOk);
    cancel.addEventListener('click', onCancel);
    document.addEventListener('keydown', onKey, true);
  });
}

// pour les tests manuels
if (new URLSearchParams(location.search).has('debug')) {
  window.__ws = { get templates() { return templates; }, get images() { return images; }, select, $$ };
}
