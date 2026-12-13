// La Régie du MJ — Copyright (C) 2026 Sébastien Guizard — GPL-3.0-or-later
// ===== Régie : interactions souris sur la carte =====

import { clamp, $, uid } from '../util.js';
import { t as tr } from '../i18n.js';
import { newToken } from '../model/tokens.js';
import { S } from './state.js';
import { showHint, hideHint } from './ui.js';
import { push, broadcastFogStroke, broadcastTokenMovesThrottled, broadcastGridThrottled, persistCurrentScene, broadcastTokens } from './scene.js';
import { syncGridPanel, commitPlayerFrame, setTool } from './toolbar.js';
import { pushFogUndo, updateFogUndoBtn, commitFog } from './fog.js';
import { openTokenProps, applySelectionUI, afterTokenEdit } from './tokens.js';

/** Rectangle monde normalisé et borné à l'image, à partir de deux coins. */
function rectFromWorld(a, b) {
  const x0 = clamp(Math.min(a.x, b.x), 0, S.stage.imgW);
  const y0 = clamp(Math.min(a.y, b.y), 0, S.stage.imgH);
  const x1 = clamp(Math.max(a.x, b.x), 0, S.stage.imgW);
  const y1 = clamp(Math.max(a.y, b.y), 0, S.stage.imgH);
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/** Met à jour la règle de mesure entre deux points monde (a = origine, b = fin). */
function updateRuler(a, b) {
  const cell = S.stage.scene?.grid?.cellPx || 70;
  const dx = b.x - a.x, dy = b.y - a.y;
  const euclid = Math.hypot(dx, dy) / cell;
  const squares = Math.max(Math.abs(dx), Math.abs(dy)) / cell;
  const text = `${Math.round(squares)} ${tr('ruler.cells')} (~${euclid.toFixed(1)})`;
  S.stage.setRuler({ x0: a.x, y0: a.y, x1: b.x, y1: b.y, text });
}

export function wireCanvas() {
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

  const isBrushTool = () => S.tool === 'reveal' || S.tool === 'hide';
  const updateBrush = (p) => {
    if (S.stage.scene && isBrushTool() && p) {
      S.stage.setBrushCursor(p, S.brushPx, S.tool === 'hide' ? 'hide' : 'reveal');
    } else if (S.stage.brushCursor) {
      S.stage.setBrushCursor(null);
    }
  };

  cv.addEventListener('contextmenu', (e) => e.preventDefault());
  cv.addEventListener('wheel', (e) => {
    e.preventDefault();
    const p = S.stage.localPoint(e);
    S.stage.zoomAt(e.deltaY < 0 ? 1.12 : 1 / 1.12, p);
    updateBrush(p);
  }, { passive: false });
  cv.addEventListener('pointerleave', () => S.stage.setBrushCursor(null));

  // double-clic sur un token = ouvrir ses propriétés ; ailleurs = ping
  cv.addEventListener('dblclick', (e) => {
    if (!S.stage.scene) return;
    const p = S.stage.localPoint(e);
    // Réservé à l'outil ✋ : avec ⛃ Token un clic POSE un token (on en poserait
    // deux avant d'ouvrir le panneau), et avec les pinceaux le double-clic fait
    // partie du geste de peinture.
    const hit = S.tool === 'move' ? S.stage.tokenAt(p) : null;
    if (hit) { openTokenProps(hit); return; }   // pas de ping : il désignerait la case aux joueurs
    const w = S.stage.screenToWorld(p);
    S.stage.addPing(w);
    if (S.selectedId === S.presentingId) push('ping', { sceneId: S.selectedId, x: w.x, y: w.y });
  });

  cv.addEventListener('pointerdown', (e) => {
    if (!S.stage.scene) return;
    cv.setPointerCapture(e.pointerId);
    const p = S.stage.localPoint(e);
    last = p;
    const wantPan = e.button === 1 || e.button === 2 || S.spaceHeld;

    if (S.calibrating && e.button === 0) {
      mode = 'calibrate';
      calStart = S.stage.screenToWorld(p);
      return;
    }
    // outil grille + clic droit maintenu : glisser vertical = taille de case
    if (S.tool === 'grid' && e.button === 2 && S.stage.fog) {
      mode = 'grid-size';
      gridSizeStart = { y: p.y, cell: S.stage.scene.grid.cellPx };
      return;
    }
    if (wantPan) { mode = 'pan'; return; }
    if (!S.stage.fog) { mode = 'pan'; return; }

    if (S.tool === 'move') {
      const multi = e.shiftKey || e.ctrlKey || e.metaKey;
      const hit = S.stage.tokenAt(p);
      if (hit) {
        if (multi) {
          S.stage.toggleSelected(hit.id);
          applySelectionUI();
          mode = null;
        } else {
          if (!S.stage.selectedIds.has(hit.id)) { S.stage.selectOnly(hit.id); applySelectionUI(); }
          mode = 'token-drag';
          dragToken = S.stage.tokens.find((x) => x.id === hit.id);
          dragOrigin = S.stage.screenToWorld(p);
          dragGroup = S.stage.selectedIds.size > 1
            ? S.stage.selectedTokens().map((t) => ({ id: t.id, x0: t.pos.x, y0: t.pos.y }))
            : null;
        }
      } else if (multi) {
        mode = 'marquee';
        marqStart = S.stage.screenToWorld(p);
      } else {
        S.stage.clearSelection();
        applySelectionUI();
        mode = 'pan';
      }
    } else if (S.tool === 'reveal' || S.tool === 'hide') {
      mode = 'fog';
      pushFogUndo(); // mémorise l'état d'avant le trait (Ctrl+Z)
      const w = S.stage.screenToWorld(p);
      const radius = (S.brushPx / 2) / S.stage.cam.zoom;
      S.stage.fog.strokeSeg(w, w, radius, S.tool === 'hide' ? 'hide' : 'reveal');
      broadcastFogStroke({ from: w, to: w }, radius, S.tool === 'hide' ? 'hide' : 'reveal');
      fogLastWorld = w;
      S.stage.invalidate();
    } else if (S.tool === 'token') {
      createTokenAt(S.stage.snapWorld(S.stage.screenToWorld(p)));
      mode = null;
    } else if (S.tool === 'grid') {
      mode = 'grid-move';
      const g = S.stage.scene.grid;
      gridMoveStart = { world: S.stage.screenToWorld(p), offX: g.offsetX, offY: g.offsetY };
    } else if (S.tool === 'frame') {
      mode = 'frame';
      frameStart = S.stage.screenToWorld(p);
      framePrev = S.stage.scene?.playerFrame ? { ...S.stage.scene.playerFrame } : null;
    } else if (S.tool === 'ruler') {
      mode = 'ruler';
      rulerStart = S.stage.snapWorld(S.stage.screenToWorld(p));
      updateRuler(rulerStart, rulerStart);
    }
  });

  cv.addEventListener('pointermove', (e) => {
    const p = S.stage.localPoint(e);
    updateBrush(p);
    if (!mode) return;
    const dx = p.x - last.x, dy = p.y - last.y;
    last = p;

    if (mode === 'pan') { S.stage.panBy(dx, dy); }
    else if (mode === 'token-drag' && dragToken) {
      const snapped = S.stage.snapWorld(S.stage.screenToWorld(p));
      if (dragGroup) {
        const dX = snapped.x - S.stage.snapWorld(dragOrigin).x;
        const dY = snapped.y - S.stage.snapWorld(dragOrigin).y;
        for (const g of dragGroup) {
          const tk = S.stage.tokens.find((x) => x.id === g.id);
          if (tk) tk.pos = { x: g.x0 + dX, y: g.y0 + dY };
        }
      } else {
        dragToken.pos = snapped;
      }
      S.stage.invalidate();
      broadcastTokenMovesThrottled(dragGroup ? dragGroup.map((g) => g.id) : [dragToken.id]);
    } else if (mode === 'marquee' && marqStart) {
      const w = S.stage.screenToWorld(p);
      S.stage.setMarquee({ x0: marqStart.x, y0: marqStart.y, x1: w.x, y1: w.y });
    } else if (mode === 'ruler' && rulerStart) {
      updateRuler(rulerStart, S.stage.snapWorld(S.stage.screenToWorld(p)));
    } else if (mode === 'frame' && frameStart) {
      S.stage.setPlayerFrame(rectFromWorld(frameStart, S.stage.screenToWorld(p)));
    } else if (mode === 'fog') {
      const w = S.stage.screenToWorld(p);
      const radius = (S.brushPx / 2) / S.stage.cam.zoom;
      const m = S.tool === 'hide' ? 'hide' : 'reveal';
      S.stage.fog.strokeSeg(fogLastWorld, w, radius, m);
      broadcastFogStroke({ from: fogLastWorld, to: w }, radius, m);
      fogLastWorld = w;
      S.stage.invalidate();
    } else if (mode === 'calibrate' && calStart) {
      const w = S.stage.screenToWorld(p);
      S.stage.setCalibrateRect({ x0: calStart.x, y0: calStart.y, x1: w.x, y1: w.y });
    } else if (mode === 'grid-move' && gridMoveStart) {
      const g = S.stage.scene.grid;
      const cell = g.cellPx || 1;
      const wrap = (v) => ((v % cell) + cell) % cell;
      const w = S.stage.screenToWorld(p);
      g.offsetX = wrap(gridMoveStart.offX + (w.x - gridMoveStart.world.x));
      g.offsetY = wrap(gridMoveStart.offY + (w.y - gridMoveStart.world.y));
      S.stage.invalidate();
      syncGridPanel();
      broadcastGridThrottled();
    } else if (mode === 'grid-size' && gridSizeStart) {
      const g = S.stage.scene.grid;
      g.cellPx = clamp(Math.round(gridSizeStart.cell + (gridSizeStart.y - p.y)), 4, 2000);
      S.stage.invalidate();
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
      if (S.stage.ruler && S.stage.ruler.x0 === S.stage.ruler.x1 && S.stage.ruler.y0 === S.stage.ruler.y1) {
        S.stage.setRuler(null);
      }
      rulerStart = null;
    } else if (finished === 'frame') {
      frameStart = null;
      const f = S.stage.scene?.playerFrame;
      const ok = f && f.w >= 60 && f.h >= 60;
      await commitPlayerFrame(ok ? f : framePrev);
    } else if (finished === 'marquee') {
      const m = S.stage.marquee;
      S.stage.setMarquee(null);
      marqStart = null;
      if (m) {
        const add = e.shiftKey || e.ctrlKey || e.metaKey;
        const inRect = S.stage.tokenIdsInWorldRect(m.x0, m.y0, m.x1, m.y1);
        S.stage.setSelection(add ? [...new Set([...S.stage.selectedIds, ...inRect])] : inRect);
      }
      applySelectionUI();
    } else if (finished === 'grid-move' || finished === 'grid-size') {
      gridMoveStart = null;
      gridSizeStart = null;
      hideHint();
      syncGridPanel();
      await persistCurrentScene();
      if (S.selectedId === S.presentingId) push('grid', { sceneId: S.selectedId, grid: S.stage.scene.grid });
    } else if (finished === 'fog') {
      S.stage.fog?.commitUndo();
      updateFogUndoBtn();
      await commitFog();
    } else if (finished === 'calibrate' && calStart) {
      const end = S.stage.screenToWorld(S.stage.localPoint(e));
      const cell = Math.round(Math.max(Math.abs(end.x - calStart.x), Math.abs(end.y - calStart.y)));
      const start = calStart;
      S.calibrating = false;
      calStart = null;
      S.stage.setCalibrateRect(null);
      hideHint();
      if (cell >= 4) {
        const g = S.stage.scene.grid;
        g.cellPx = cell;
        g.offsetX = ((Math.min(start.x, end.x) % cell) + cell) % cell;
        g.offsetY = ((Math.min(start.y, end.y) % cell) + cell) % cell;
        syncGridPanel();
        S.stage.invalidate();
        await persistCurrentScene();
        if (S.selectedId === S.presentingId) push('grid', { sceneId: S.selectedId, grid: g });
      }
    }
  });
}

/** Crée un token à la position monde donnée et le sélectionne. `overrides` : champs
 *  pré-remplis (depuis un modèle). Le nom / les PV se règlent depuis la liste ou ⚙. */
export async function createTokenAt(worldPos, overrides = {}) {
  if (!S.stage.scene) return;
  const t = newToken(worldPos, overrides, () => uid('t'));
  S.stage.tokens.push(t);
  S.stage.selectOnly(t.id);
  applySelectionUI();
  setTool('move');
  hideHint();
  await afterTokenEdit();
}

/** Bouton « + Ajouter un token » : pose un token au centre de la vue. */
export function quickAddToken() {
  if (!S.stage.scene) return;
  createTokenAt(S.stage.snapWorld(S.stage.screenToWorld({ x: S.stage.cssW / 2, y: S.stage.cssH / 2 })));
}
