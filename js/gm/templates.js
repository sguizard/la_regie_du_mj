// La Régie du MJ — Copyright (C) 2026 Sébastien Guizard — GPL-3.0-or-later
// ===== Régie : modèles de créature =====

import { $, el, uid, clamp } from '../util.js';
import { t as tr } from '../i18n.js';
import { openTokensWindow, templateToToken, MSG_LIBRARY, MSG_PLACE, normalizeTemplate, MSG_PLACED, allTags, matchesTemplate } from '../library.js';
import * as db from '../db.js';
import { S } from './state.js';
import { askConfirm, askPrompt, showHint } from './ui.js';
import { thumbUrls, reloadAll, tokenImages } from './scene.js';
import { setTool } from './toolbar.js';
import { renderTokenList, applySelectionUI, afterTokenEdit } from './tokens.js';
import { createTokenAt } from './canvas.js';

// ---------------------------------------------------------------- modèles de créature
export function renderTemplates() {
  const host = $('#template-list');
  if (!host) return;
  host.innerHTML = '';
  for (const tpl of S.templates) {
    const chip = el('div', { class: 'tpl-chip', title: tr('templates.placeTitle', { name: tpl.name }) });
    const sw = (tpl.imageRef && thumbUrls.get(tpl.imageRef))
      ? el('img', { class: 'tpl-sw', src: thumbUrls.get(tpl.imageRef), alt: '' })
      : el('span', { class: 'tpl-sw' });
    if (!tpl.imageRef) sw.style.background = tpl.color || '#c0392b';
    // ✎ : le modèle s'édite dans l'atelier de tokens (fenêtre séparée)
    const ed = el('button', { class: 'tpl-edit', text: '✎', title: tr('templates.editTitle') });
    ed.addEventListener('click', (e) => { e.stopPropagation(); openTokensWindow(tpl.id); });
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
      if (!S.stage.scene) return;
      createTokenAt(S.stage.snapWorld(S.stage.screenToWorld({ x: S.stage.cssW / 2, y: S.stage.cssH / 2 })), templateToToken(tpl));
    });
    host.append(chip);
  }
}

export async function saveTokenAsTemplate() {
  const t = S.stage.tokens.find((x) => x.id === S.stage.selectedTokenId);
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
export function notifyLibrary(extra = {}) {
  S.bus.send({ t: MSG_LIBRARY, ...extra });
}

export function wireLibrary() {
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
  S.bus.on('wsPing', () => S.bus.send({ t: 'gmPong', hasScene: !!S.stage.scene }));

  // l'atelier a modifié la bibliothèque : on recharge, en oubliant les images recadrées
  S.bus.on(MSG_LIBRARY, async (m) => {
    for (const id of [...(m.changedImages || []), ...(m.removedImages || [])]) {
      tokenImages.get(id)?.close?.();
      tokenImages.delete(id);
      const url = thumbUrls.get(id);
      if (url) { URL.revokeObjectURL(url); thumbUrls.delete(id); }
    }
    await reloadAll();
    S.stage.invalidate();
    renderTokenList();
    if (!$('#library-modal').classList.contains('hidden')) renderLibraryGrid();
  });

  // l'atelier demande de poser des tokens sur la carte ouverte
  S.bus.on(MSG_PLACE, async (m) => {
    const raw = await db.get('templates', m.tplId);
    const count = clamp(Math.round(m.count || 1), 1, 20);
    const ok = !!(raw && S.stage.scene);
    if (ok) await placeTemplate(normalizeTemplate(raw), count);
    S.bus.send({ t: MSG_PLACED, tplId: m.tplId, count, ok });
  });
}

function openLibraryModal() {
  const tagSel = $('#lib-tag');
  const prev = tagSel.value;
  tagSel.innerHTML = '';
  tagSel.append(el('option', { value: '', text: tr('ws.tagAll') }));
  for (const g of allTags(S.templates)) tagSel.append(el('option', { value: g, text: g }));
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
  const list = S.templates.map(normalizeTemplate)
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
    host.append(el('p', { class: 'tl-empty', text: S.templates.length ? tr('ws.noMatch') : tr('lib.empty') }));
  }
}

/** Pose `count` tokens d'un modèle autour du centre de la vue, en petit carré
 *  (`overrides` : champs imposés, ex. les PV courants d'une fiche),
 *  numérotés à la suite de ceux qui portent déjà ce nom (« Gobelin 3 », …). */
export async function placeTemplate(tpl, count = 1, overrides = {}) {
  if (!S.stage.scene) { showHint(tr('lib.noScene')); return false; }
  const base = { ...templateToToken(tpl), ...overrides };
  const center = S.stage.snapWorld(S.stage.screenToWorld({ x: S.stage.cssW / 2, y: S.stage.cssH / 2 }));
  const step = (S.stage.scene.grid?.cellPx || 70) * (base.sizeCells || 1);
  const cols = Math.ceil(Math.sqrt(count));
  const rows = Math.ceil(count / cols);

  const name = tpl.name || '';
  const re = new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?: (\\d+))?$`);
  let last = 0;
  for (const t of S.stage.tokens) {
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
      pos: S.stage.snapWorld({ x: center.x + cx * step, y: center.y + cy * step }),
    };
    if (!(t.hpMax > 0)) { t.hpMax = null; t.hp = null; }
    if (!t.conditions.length) delete t.conditions;
    S.stage.tokens.push(t);
    ids.push(t.id);
  }
  S.stage.setSelection(ids);
  applySelectionUI();
  setTool('move');
  await afterTokenEdit();
  return true;
}
