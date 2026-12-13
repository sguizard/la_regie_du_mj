// La Régie du MJ — Copyright (C) 2026 Sébastien Guizard — GPL-3.0-or-later
// ===== Régie : tokens (sélection, propriétés, états, apparence) =====

import { removeTokens, atkText, setHp } from '../model/tokens.js';
import { $, uid, el, clamp } from '../util.js';
import { t as tr } from '../i18n.js';
import * as sheets from '../sheets.js';
import * as db from '../db.js';
import { S } from './state.js';
import { askPrompt, askConfirm } from './ui.js';
import { persistCurrentScene, broadcastTokens, thumbUrls, tokenImages, reloadAll } from './scene.js';
import { refreshCombatAfterTokenChange, broadcastCombatWindow } from './combat.js';
import { pushDeletedTokens } from './fog.js';
import { markDmValidity, sortedTokens, tokenListRow } from './token-list.js';
import { notifyLibrary } from './templates.js';

/** Supprime des tokens (par ids) en enregistrant l'action pour Ctrl+Z. */
export async function deleteTokens(ids) {
  const set = ids instanceof Set ? ids : new Set(ids);
  const [kept, removed] = removeTokens(S.stage.tokens, set);
  if (!removed.length) return;
  pushDeletedTokens(removed);
  S.stage.tokens = kept;
  for (const id of set) S.stage.selectedIds.delete(id);
  S.stage.selectedTokenId = [...S.stage.selectedIds].pop() ?? null;
  $('#token-props').classList.add('hidden');
  applySelectionUI();
  await afterTokenEdit();
}

/** Ouvre les propriétés du token, ou les referme si elles sont déjà ouvertes pour lui. */
export function toggleTokenProps(t) {
  const panel = $('#token-props');
  const openForThis = !panel.classList.contains('hidden') && S.stage.selectedTokenId === t.id;
  if (openForThis) panel.classList.add('hidden');
  else openTokenProps(t);
}

/** Affiche le bon panneau selon le nombre de tokens sélectionnés. */
export function applySelectionUI() {
  const n = S.stage.selectedIds.size;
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
  broadcastCombatWindow();
}

/** Duplique le(s) token(s) sélectionné(s), décalé(s) d'une case, et sélectionne les copies. */
export async function duplicateSelectedTokens() {
  const originals = S.stage.selectedTokens();
  if (!originals.length || !S.stage.scene) return;
  const cell = S.stage.scene.grid?.cellPx || 70;
  const newIds = [];
  for (const src of originals) {
    const copy = structuredClone(src);
    copy.id = uid('t');
    copy.pos = S.stage.snapWorld({ x: src.pos.x + cell, y: src.pos.y + cell });
    S.stage.tokens.push(copy);
    newIds.push(copy.id);
  }
  const propsOpen = !$('#token-props').classList.contains('hidden');
  S.stage.setSelection(newIds);
  if (newIds.length === 1 && propsOpen) {
    openTokenProps(S.stage.tokens.find((t) => t.id === newIds[0]));
  } else {
    applySelectionUI();
  }
  await afterTokenEdit();
}

export function openTokenProps(t) {
  S.stage.selectOnly(t.id);
  $('#multi-props').classList.add('hidden');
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
  renderSheetSelect(t);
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
  const t = S.stage.tokens.find((x) => x.id === S.stage.selectedTokenId);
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
export async function afterTokenEdit() {
  // un token lié à une fiche PJ y remonte ses PV / DEF / initiative / nom
  if (sheets.pullFromTokens(S.stage.tokens)) refreshOpenTokenProps();
  S.stage.invalidate();
  renderTokenList();
  refreshCombatAfterTokenChange();
  await persistCurrentScene();
  broadcastTokens();
}

export function setTokenHp(t, value) {
  if (!setHp(t, value)) return;
  if (S.stage.selectedTokenId === t.id) $('#tp-hp').value = t.hp;
  afterTokenEdit();
}

// ---------------------------------------------------------------- fiches PJ
/** Une fiche a été modifiée et a réécrit des tokens de la scène : même chose
 *  qu'afterTokenEdit, sans remonter vers la fiche (elle vient de faire foi). */
export async function refreshAfterSheetEdit() {
  S.stage.invalidate();
  renderTokenList();
  refreshCombatAfterTokenChange();
  refreshOpenTokenProps();
  await persistCurrentScene();
  broadcastTokens();
}

/** Rafraîchit les champs partagés du panneau du token, s'il est ouvert. */
function refreshOpenTokenProps() {
  if ($('#token-props').classList.contains('hidden')) return;
  const t = S.stage.tokens.find((x) => x.id === S.stage.selectedTokenId);
  if (!t) return;
  const set = (sel, v) => { if (document.activeElement !== $(sel)) $(sel).value = v; };
  set('#tp-label', t.label || '');
  set('#tp-type', t.type === 'pj' || t.type === 'pnj' ? t.type : '');
  set('#tp-init', t.initiative ?? '');
  set('#tp-def', t.def ?? '');
  set('#tp-hp', t.hp ?? '');
  set('#tp-hpmax', t.hpMax ?? '');
  set('#tp-atk', atkText(t.atk));
}

function renderSheetSelect(t) {
  const sel = $('#tp-sheet');
  sel.innerHTML = '';
  sel.append(el('option', { value: '', text: tr('sheets.none') }));
  for (const s of sheets.allSheets()) sel.append(el('option', { value: s.id, text: s.name || tr('misc.unnamed') }));
  sel.append(el('option', { value: '__new', text: tr('sheets.createFromToken') }));
  sel.value = t.sheetId && sheets.getSheet(t.sheetId) ? t.sheetId : '';
  $('#tp-sheet-open').disabled = !sel.value;
}

export function wireSheetLink() {
  const selectedToken = () => S.stage.tokens.find((x) => x.id === S.stage.selectedTokenId);
  $('#tp-sheet').addEventListener('change', async (e) => {
    const t = selectedToken();
    if (!t) return;
    const v = e.target.value;
    if (v === '__new') {
      const s = await sheets.createSheetFromToken(t);
      sheets.openSheet(s.id);
    } else {
      await sheets.linkToken(t, v || null);
    }
    renderSheetSelect(t);
    refreshOpenTokenProps();
    await refreshAfterSheetEdit();
  });
  $('#tp-sheet-open').addEventListener('click', () => {
    const t = selectedToken();
    if (t?.sheetId) sheets.openSheet(t.sheetId);
  });
}

// ---------------------------------------------------------------- édition groupée
export function wireMultiProps() {
  const sel = () => S.stage.selectedTokens();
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
  $('#mp-delete').addEventListener('click', () => deleteTokens(new Set(S.stage.selectedIds)));
  $('#multi-props-close').addEventListener('click', () => $('#multi-props').classList.add('hidden'));
}

export function renderTokenList() {
  const host = $('#tl-rows');
  if (!host || !S.stage.scene) return;
  host.innerHTML = '';
  $('#tl-title').textContent = tr('tokens.title', { n: S.stage.tokens.length });
  if (!S.stage.tokens.length) {
    host.append(el('p', { class: 'tl-empty', text: tr('tokens.empty') }));
    return;
  }
  for (const t of sortedTokens()) host.append(tokenListRow(t));
}

// ---------------------------------------------------------------- apparence du token sélectionné
/** Grille de la bibliothèque d'images, pour une cible quelconque : un token de la
 *  scène comme un modèle. `onChange` enregistre et redessine. */
function renderAppearanceInto(host, target, onChange) {
  if (!host) return;
  host.innerHTML = '';
  const sel = target;
  for (const t of S.tokenLib) {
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
      for (const tk of S.stage.tokens) if (tk.imageRef === t.id) tk.imageRef = null;
      await afterTokenEdit();
      await reloadAll();
    });
    wrap.append(img, del);
    host.append(wrap);
  }
}

/** Apparence du token sélectionné, dans le panneau ⚙. */
export function renderAppearance() {
  const sel = S.stage.tokens.find((x) => x.id === S.stage.selectedTokenId);
  renderAppearanceInto($('#tp-lib-grid'), sel, () => {
    afterTokenEdit();
    renderAppearance();
  });
}

// ---- menu rapide d'apparence (clic sur la pastille d'un token) ----
let appearanceTargetId = null;

export function openAppearanceMenu(t, anchorEl) {
  const r = anchorEl.getBoundingClientRect();
  appearanceTargetId = t.id;
  S.stage.selectOnly(t.id);
  applySelectionUI();

  const menu = $('#token-appearance-menu');
  const grid = $('#tam-grid');
  grid.innerHTML = '';
  for (const lib of S.tokenLib) {
    const img = el('img', { alt: lib.name, title: tr('appearance.use', { name: lib.name }), src: thumbUrls.get(lib.id) || '' });
    if (t.imageRef === lib.id) img.style.borderColor = 'var(--accent)';
    img.addEventListener('click', () => setAppearance(lib.id));
    grid.append(img);
  }
  if (!S.tokenLib.length) grid.append(el('p', { class: 'tl-empty', text: tr('appearance.noImages') }));

  menu.classList.remove('hidden');
  const mw = 190;
  let left = r.right + 8;
  if (left + mw > window.innerWidth - 8) left = r.left - mw - 8;
  menu.style.left = `${Math.max(8, left)}px`;
  menu.style.top = `${Math.min(r.top, window.innerHeight - menu.offsetHeight - 8)}px`;

  setTimeout(() => document.addEventListener('pointerdown', closeAppearanceOnOutside), 0);
}

export function closeAppearanceMenu() {
  $('#token-appearance-menu').classList.add('hidden');
  appearanceTargetId = null;
  document.removeEventListener('pointerdown', closeAppearanceOnOutside);
}

function closeAppearanceOnOutside(e) {
  if (!e.target.closest('#token-appearance-menu')) closeAppearanceMenu();
}

export async function setAppearance(imageRef) {
  const t = S.stage.tokens.find((x) => x.id === appearanceTargetId);
  if (t) { t.imageRef = imageRef; await afterTokenEdit(); }
  closeAppearanceMenu();
}
