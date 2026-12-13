// La Régie du MJ — Copyright (C) 2026 Sébastien Guizard — GPL-3.0-or-later
// ===== Cadrage d'une image de token (atelier) =====
// Une image source quelconque devient une image carrée de 512 px, cadrée :
// on la déplace et on la zoome, on choisit éventuellement un fond. La régie
// découpe déjà les tokens en disque et trace le liseré à la couleur du token :
// l'export reste donc carré, et seul l'aperçu simule ce rendu.
//
// frame = { x, y, zoom, bg }
//   x, y      décalage du centre de l'image, en fraction de la taille du token
//   zoom      1 = l'image couvre juste le cadre
//   bg        couleur de fond sous l'image ('' = transparent)

import { uid, makeThumbnail, downscaleImage } from './util.js';

export const TOKEN_SIZE = 512;
/** Image d'origine conservée pour recadrer (côté max). */
export const MAX_SOURCE_SIDE = 1024;

export function defaultFrame() {
  return { x: 0, y: 0, zoom: 1, bg: '' };
}

function drawFramed(ctx, size, bmp, f) {
  if (f.bg) { ctx.fillStyle = f.bg; ctx.fillRect(0, 0, size, size); }
  if (!bmp) return;
  const cover = Math.max(size / bmp.width, size / bmp.height) * (f.zoom || 1);
  const w = bmp.width * cover, h = bmp.height * cover;
  const cx = size / 2 + (f.x || 0) * size;
  const cy = size / 2 + (f.y || 0) * size;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bmp, cx - w / 2, cy - h / 2, w, h);
}

/** Aperçu : hors du disque en transparence, disque net, liseré à la couleur du token
 *  (même épaisseur relative que dans stage.js : 9 % du rayon). */
export function renderPreview(ctx, size, bmp, f, ringColor) {
  ctx.clearRect(0, 0, size, size);
  const r = size / 2 - size * 0.03;
  ctx.save();
  ctx.globalAlpha = 0.25;
  drawFramed(ctx, size, bmp, f);
  ctx.restore();
  ctx.save();
  ctx.beginPath();
  ctx.arc(size / 2, size / 2, r, 0, Math.PI * 2);
  ctx.clip();
  ctx.clearRect(0, 0, size, size);
  if (bmp || f.bg) drawFramed(ctx, size, bmp, f);
  else { ctx.fillStyle = ringColor; ctx.fill(); }
  ctx.restore();
  ctx.beginPath();
  ctx.arc(size / 2, size / 2, r, 0, Math.PI * 2);
  ctx.lineWidth = Math.max(2, r * 0.09);
  ctx.strokeStyle = ringColor || '#c0392b';
  ctx.stroke();
}

/** Image importée -> ligne du store `tokenLibrary`, cadrée par défaut, source
 *  conservée (atelier de tokens, portraits des fiches). Non enregistrée. */
export async function libraryRowFromFile(file, name) {
  const sourceBlob = await downscaleImage(file.slice(0, file.size, file.type), MAX_SOURCE_SIDE);
  const bmp = await createImageBitmap(sourceBlob);
  const frame = defaultFrame();
  const imageBlob = await exportToken(bmp, frame);
  bmp.close?.();
  const thumbBlob = await makeThumbnail(imageBlob, 128);
  return { id: uid('tok'), name, imageBlob, thumbBlob, sourceBlob, frame };
}

/** Rendu final en PNG (Blob), carré. */
export async function exportToken(bmp, frame, size = TOKEN_SIZE) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  drawFramed(c.getContext('2d'), size, bmp, frame);
  return new Promise((res) => c.toBlob(res, 'image/png'));
}

/**
 * Éditeur interactif : glisser pour déplacer, molette pour zoomer.
 * `onChange(frame)` est appelé à chaque modification.
 */
export class TokenFramer {
  constructor(canvas, onChange) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.onChange = onChange;
    this.bmp = null;
    this.frame = defaultFrame();
    this.ringColor = '#c0392b';
    this._wire();
  }

  setSource(bmp, frame) {
    this.bmp = bmp;
    this.frame = { ...defaultFrame(), ...(frame || {}) };
    this.draw();
  }

  set(patch) {
    Object.assign(this.frame, patch);
    this.draw();
    this.onChange?.(this.frame);
  }

  draw() {
    const dpr = window.devicePixelRatio || 1;
    const css = this.canvas.clientWidth || 256;
    const px = Math.round(css * dpr);
    if (this.canvas.width !== px) { this.canvas.width = px; this.canvas.height = px; }
    renderPreview(this.ctx, px, this.bmp, this.frame, this.ringColor);
  }

  _wire() {
    const c = this.canvas;
    let drag = null;
    c.addEventListener('pointerdown', (e) => {
      if (!this.bmp) return;
      c.setPointerCapture(e.pointerId);
      drag = { x: e.clientX, y: e.clientY, fx: this.frame.x, fy: this.frame.y };
    });
    c.addEventListener('pointermove', (e) => {
      if (!drag) return;
      const s = c.clientWidth || 256;
      this.set({ x: drag.fx + (e.clientX - drag.x) / s, y: drag.fy + (e.clientY - drag.y) / s });
    });
    const end = () => { drag = null; };
    c.addEventListener('pointerup', end);
    c.addEventListener('pointercancel', end);
    c.addEventListener('wheel', (e) => {
      if (!this.bmp) return;
      e.preventDefault();
      const z = Math.min(8, Math.max(0.2, this.frame.zoom * Math.exp(-e.deltaY * 0.0015)));
      this.set({ zoom: z });
    }, { passive: false });
    c.addEventListener('dblclick', () => this.set({ x: 0, y: 0, zoom: 1 }));
  }
}
