// La Régie du MJ — Copyright (C) 2026 Sébastien Guizard — GPL-3.0-or-later
// ===== Régie : barre d'outils, grille, cadre joueurs =====

import { $$, $, clamp, debounce, wheelScrollsNumbers } from '../util.js';
import * as db from '../db.js';
import { t as tr } from '../i18n.js';
import { importTokens } from '../import.js';
import { defaultGrid } from '../stage.js';
import { S } from './state.js';
import { showHint } from './ui.js';
import { persistCurrentScene, push, reloadAll } from './scene.js';
import { makeDraggable, makeResizable } from './panels.js';
import { toggleNotes, setNotesOpen, addNote } from './notes.js';
import { bulkFog, fogUndo } from './fog.js';
import { afterTokenEdit, renderAppearance, setAppearance, closeAppearanceMenu, duplicateSelectedTokens, deleteTokens } from './tokens.js';
import { markDmValidity } from './token-list.js';
import { notifyLibrary, saveTokenAsTemplate } from './templates.js';

// ---------------------------------------------------------------- barre d'outils
export function wireToolbar() {
  $$('.tool[data-tool]').forEach((b) => b.addEventListener('click', () => setTool(b.dataset.tool)));
  $('#brush-size').addEventListener('input', (e) => {
    S.brushPx = +e.target.value;
    if (S.stage.brushCursor) { S.stage.brushCursor.r = S.brushPx / 2; S.stage.invalidate(); }
  });
  $('#btn-reveal-all').addEventListener('click', () => bulkFog('reveal'));
  $('#btn-hide-all').addEventListener('click', () => bulkFog('hide'));
  $('#btn-fog-undo').addEventListener('click', fogUndo);

  $('#btn-frame-view').addEventListener('click', frameToCurrentView);
  $('#btn-frame-full').addEventListener('click', () => commitPlayerFrame(null));

  $('#btn-config').addEventListener('click', toggleConfig);
  $('#config-panel-close').addEventListener('click', () => setConfigOpen(false));
  $('#btn-notes').addEventListener('click', toggleNotes);
  const keepNotesBox = (box) => { S.notesPos = box; db.setMeta('notesPanelPos', box); };
  makeDraggable($('#notes-panel'), $('#notes-panel').querySelector('h3'), keepNotesBox);
  makeResizable($('#notes-panel'), $('#notes-resize'), keepNotesBox);
  $('#notes-close').addEventListener('click', () => setNotesOpen(false));
  $('#notes-add').addEventListener('click', addNote);
  $('#token-props-close').addEventListener('click', () => $('#token-props').classList.add('hidden'));

  // grille — application visuelle immédiate, persistance / diffusion différée
  const applyGridVisual = () => {
    const g = S.stage.scene.grid;
    g.cellPx = clamp(+$('#grid-size').value || 70, 4, 2000);
    g.offsetX = +$('#grid-offx').value || 0;
    g.offsetY = +$('#grid-offy').value || 0;
    g.color = $('#grid-color').value;
    g.opacity = clamp((+$('#grid-opacity').value || 0) / 100, 0, 1);
    g.width = clamp(+$('#grid-width').value || 1, 0.5, 6);
    g.subdiv = clamp(Math.round(+$('#grid-subdiv').value || 1), 1, 8);
    g.snap = $('#grid-snap').checked;
    g.showToPlayers = $('#grid-show').checked;
    S.stage.invalidate();
  };
  const gridPersist = debounce(async () => {
    await persistCurrentScene();
    if (S.selectedId === S.presentingId) push('grid', { sceneId: S.selectedId, grid: S.stage.scene.grid });
  }, 200);
  const onGridInput = () => { applyGridVisual(); gridPersist(); };
  ['#grid-size', '#grid-offx', '#grid-offy', '#grid-color', '#grid-opacity', '#grid-width']
    .forEach((s) => $(s).addEventListener('input', onGridInput));
  ['#grid-snap', '#grid-show', '#grid-subdiv'].forEach((s) => $(s).addEventListener('change', onGridInput));
  $('#btn-calibrate').addEventListener('click', () => {
    S.calibrating = true;
    showHint(tr('hint.calibrate'));
  });

  // props token
  const selectedToken = () => S.stage.tokens.find((x) => x.id === S.stage.selectedTokenId);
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
    if (S.stage.selectedTokenId) deleteTokens([S.stage.selectedTokenId]);
  });
}

/** Molette de la souris sur un champ numérique / curseur = ajuste la valeur.
 *  Sauf dans les listes qu'on fait défiler (liste des tokens, fiches PJ) : là, la
 *  molette sert à défiler, et modifier une valeur au passage serait un accident. */
const WHEEL_SCROLL_ZONES = '#tl-rows, #sheets-panel';

export function wireWheelNumbers() {
  for (const zone of $$(WHEEL_SCROLL_ZONES)) wheelScrollsNumbers(zone);
  document.addEventListener('wheel', (e) => {
    const el = e.target;
    if (!(el instanceof HTMLInputElement) || (el.type !== 'number' && el.type !== 'range')) return;
    if (el.closest(WHEEL_SCROLL_ZONES)) return;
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

export function setTool(t) {
  S.tool = t;
  $$('.tool[data-tool]').forEach((b) => b.classList.toggle('active', b.dataset.tool === t));
  $('#fog-group').classList.toggle('hidden', t !== 'reveal' && t !== 'hide');
  $('#frame-group').classList.toggle('hidden', t !== 'frame');
  if (t !== 'reveal' && t !== 'hide') S.stage?.setBrushCursor(null);
  S.stage?.setFrameEditing(t === 'frame');
  if (t !== 'ruler') S.stage?.setRuler(null);
  if (t === 'frame') { updateFrameGroupUI(); showHint(tr('frame.hint')); }
  if (t === 'ruler') showHint(tr('ruler.hint'));
  const cursor = t === 'move' ? 'default' : (t === 'token' ? 'copy' : (t === 'grid' ? 'move' : 'crosshair'));
  $('#gm-canvas').style.cursor = cursor;
}

export function updateFrameGroupUI() {
  const custom = !!S.stage.scene?.playerFrame;
  const el = $('#frame-state');
  el.textContent = tr(custom ? 'frame.stateCustom' : 'frame.stateFull');
  el.classList.toggle('on', custom);
  $('#btn-frame-full').disabled = !custom;
}

/** Enregistre le cadre « vue joueurs » de la scène, le persiste et le diffuse. */
export async function commitPlayerFrame(rect) {
  if (!S.stage.scene) return;
  S.stage.setPlayerFrame(rect);
  updateFrameGroupUI();
  await persistCurrentScene();
  if (S.selectedId === S.presentingId) push('frame', { sceneId: S.selectedId, frame: rect || null });
}

/** « Cadrer sur ma vue » : la portion de carte visible dans la régie devient le cadre joueurs. */
function frameToCurrentView() {
  if (!S.stage.scene || !S.stage.image) return;
  const tl = S.stage.screenToWorld({ x: 0, y: 0 });
  const br = S.stage.screenToWorld({ x: S.stage.cssW, y: S.stage.cssH });
  const x = clamp(Math.min(tl.x, br.x), 0, S.stage.imgW);
  const y = clamp(Math.min(tl.y, br.y), 0, S.stage.imgH);
  const w = clamp(Math.max(tl.x, br.x), 0, S.stage.imgW) - x;
  const h = clamp(Math.max(tl.y, br.y), 0, S.stage.imgH) - y;
  if (w < 40 || h < 40) return;
  commitPlayerFrame({ x, y, w, h });
}

export function setConfigOpen(open) {
  $('#config-panel').classList.toggle('hidden', !open);
  $('#btn-config').classList.toggle('active', open);
  if (open) syncGridPanel();
}

export function toggleConfig() {
  setConfigOpen($('#config-panel').classList.contains('hidden'));
}

export function closeFloaties() {
  setConfigOpen(false);
  setNotesOpen(false);
}

export function syncGridPanel() {
  if (!S.stage.scene) return;
  const d = defaultGrid();
  const g = S.stage.scene.grid || d;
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
