// La Régie du MJ — Copyright (C) 2026 Sébastien Guizard — GPL-3.0-or-later
// ===== Régie : modèles de créature =====

import { $, debounce, clamp, el, uid } from '../util.js';
import { atkText } from '../model/tokens.js';
import * as db from '../db.js';
import { t as tr } from '../i18n.js';
import { S } from './state.js';
import { askConfirm, askPrompt, showHint } from './ui.js';
import { reloadAll, thumbUrls } from './scene.js';
import { renderAppearanceInto, renderConditionsInto } from './tokens.js';
import { markDmValidity } from './token-list.js';
import { createTokenAt } from './canvas.js';

export function setTplPropsOpen(open) {
  $('#tpl-props').classList.toggle('hidden', !open);
  if (!open) S.editingTpl = null;
}

function openTplProps(tpl) {
  S.editingTpl = tpl;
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
export async function persistTpl() {
  if (!S.editingTpl) return;
  await db.put('templates', S.editingTpl);
  S.templates.sort((a, b) => (a.name || '').localeCompare(b.name || '', 'fr', { numeric: true }));
  renderTemplates();
}

const persistTplSoon = debounce(persistTpl, 200);

export function renderTplAppearance() {
  renderAppearanceInto($('#tplp-lib-grid'), S.editingTpl, () => {
    persistTpl().then(renderTplAppearance);
  });
}

function renderTplConditions() {
  renderConditionsInto($('#tplp-cond-presets'), $('#tplp-cond-list'), S.editingTpl, () => {
    persistTpl().then(renderTplConditions);
  });
}

export function wireTplProps() {
  const apply = debounce(() => {
    if (!S.editingTpl) return;
    S.editingTpl.name = $('#tplp-name').value.trim() || S.editingTpl.name;
    S.editingTpl.type = ['pj', 'pnj'].includes($('#tplp-type').value) ? $('#tplp-type').value : null;
    S.editingTpl.initiative = $('#tplp-init').value === '' ? null : Math.round(+$('#tplp-init').value);
    S.editingTpl.def = $('#tplp-def').value === '' ? null : Math.round(+$('#tplp-def').value);
    S.editingTpl.atk = $('#tplp-atk').value.trim() || null;
    S.editingTpl.dm = $('#tplp-dm').value.trim() || null;
    markDmValidity($('#tplp-dm'));
    S.editingTpl.color = $('#tplp-color').value;
    S.editingTpl.sizeCells = clamp(+$('#tplp-size').value || 1, 0.25, 8);
    S.editingTpl.hpMax = Math.max(0, Math.round(+$('#tplp-hpmax').value || 0)) || null;
    S.editingTpl.hpShare = $('#tplp-hpshare').value;
    persistTplSoon();
  }, 150);
  ['#tplp-name', '#tplp-init', '#tplp-def', '#tplp-atk', '#tplp-dm', '#tplp-color', '#tplp-size', '#tplp-hpmax']
    .forEach((sel) => $(sel).addEventListener('input', apply));
  ['#tplp-type', '#tplp-hpshare'].forEach((sel) => $(sel).addEventListener('change', apply));

  $('#tplp-appear-disc').addEventListener('click', () => {
    if (!S.editingTpl) return;
    S.editingTpl.imageRef = null;
    persistTpl().then(renderTplAppearance);
  });
  $('#tplp-import').addEventListener('click', () => $('#file-token').click());
  $('#tplp-close').addEventListener('click', () => setTplPropsOpen(false));
  $('#tplp-delete').addEventListener('click', async () => {
    if (!S.editingTpl) return;
    const { id, name } = S.editingTpl;
    if (!(await askConfirm(tr('templates.confirmDelete', { name })))) return;
    setTplPropsOpen(false);
    await db.del('templates', id);
    await reloadAll();
  });
}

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
    // ✎ plutôt qu'un double-clic : un clic simple pose déjà un token, un
    // double-clic en poserait donc deux avant d'ouvrir le panneau.
    const ed = el('button', { class: 'tpl-edit', text: '✎', title: tr('templates.editTitle') });
    ed.addEventListener('click', (e) => { e.stopPropagation(); openTplProps(tpl); });
    const x = el('button', { class: 'tpl-x', text: '✕', title: tr('templates.deleteTitle') });
    x.addEventListener('click', async (e) => {
      e.stopPropagation();
      if (await askConfirm(tr('templates.confirmDelete', { name: tpl.name }))) {
        await db.del('templates', tpl.id);
        await reloadAll();
      }
    });
    chip.append(sw, el('span', { class: 'tpl-name', text: tpl.name }), ed, x);
    chip.addEventListener('click', () => {
      if (!S.stage.scene) return;
      createTokenAt(S.stage.snapWorld(S.stage.screenToWorld({ x: S.stage.cssW / 2, y: S.stage.cssH / 2 })), {
        label: tpl.name,
        color: tpl.color,
        type: tpl.type ?? null,
        initiative: tpl.initiative ?? null,
        def: tpl.def ?? null,
        atk: tpl.atk ?? null,
        dm: tpl.dm ?? null,
        sizeCells: tpl.sizeCells || 1,
        hpMax: tpl.hpMax || null,
        hp: tpl.hpMax || null,
        hpShare: tpl.hpShare || 'off',
        conditions: [...(tpl.conditions || [])],
        imageRef: tpl.imageRef || null,
      });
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
  await reloadAll();
  showHint(tr('templates.saved', { name }));
}
