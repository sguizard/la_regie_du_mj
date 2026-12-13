// La Régie du MJ — Copyright (C) 2026 Sébastien Guizard — GPL-3.0-or-later
// ===== Régie : panneaux flottants (déplacement, redimensionnement) =====

import { clamp } from '../util.js';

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
export function applyPanelPos(panel, pos) {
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
export function resetPanelPos(panel) {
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
export function makeDraggable(panel, handle, onDrop) {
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
export function makeResizable(panel, handle, onDrop) {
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
