// La Régie du MJ — Copyright (C) 2026 Sébastien Guizard — GPL-3.0-or-later
// ===== Masque de brouillard de guerre =====
// Le masque est un canvas hors-écran, résolution plafonnée.
// Zones OPAQUES (peintes en blanc) = révélées.
// Zones TRANSPARENTES = cachées.
// @ts-check

/** @typedef {import('./model/types.js').Point} Point */
/** @typedef {import('./model/fog-history.js').PxRect} PxRect */

import { FogHistory, clampRect, strokeBounds, unionRect, rgbaToAlpha, alphaToRgba } from './model/fog-history.js';

const MAX_SIDE = 2048;

export class FogMask {
  /** @param {number} imgW @param {number} imgH dimensions natives de la battlemap */
  constructor(imgW, imgH) {
    this.imgW = imgW;
    this.imgH = imgH;
    const scale = Math.min(1, MAX_SIDE / Math.max(imgW, imgH));
    this.w = Math.max(1, Math.round(imgW * scale));
    this.h = Math.max(1, Math.round(imgH * scale));
    this.scale = this.w / imgW; // monde -> masque
    this.canvas = document.createElement('canvas');
    this.canvas.width = this.w;
    this.canvas.height = this.h;
    this.ctx = /** @type {CanvasRenderingContext2D} */ (this.canvas.getContext('2d'));
    this.ctx.lineCap = 'round';
    this.ctx.lineJoin = 'round';
    this._history = new FogHistory();
    /** @type {HTMLCanvasElement | null} */
    this._before = null;   // copie du masque au début de l'action en cours (allouée au besoin)
    /** @type {PxRect | null} */
    this._dirty = null;    // rectangle touché par l'action en cours, px du masque
    this._editing = false;
    // état initial : tout caché (canvas transparent)
  }

  /** Début d'une action annulable (coup de pinceau, tout révéler…). Une copie GPU du
   *  masque est prise ; seul le rectangle réellement touché sera gardé à la fin. */
  pushUndo() {
    this.commitUndo();
    if (!this._before) {
      this._before = document.createElement('canvas');
      this._before.width = this.w;
      this._before.height = this.h;
    }
    const b = /** @type {CanvasRenderingContext2D} */ (this._before.getContext('2d'));
    b.globalCompositeOperation = 'copy';
    b.drawImage(this.canvas, 0, 0);
    this._dirty = null;
    this._editing = true;
  }

  /** Fin de l'action : range dans l'historique l'alpha d'avant du rectangle touché. */
  commitUndo() {
    if (!this._editing) return;
    this._editing = false;
    const r = this._dirty && clampRect(this._dirty, this.w, this.h);
    this._dirty = null;
    if (!r || !this._before) return;
    try {
      const img = /** @type {CanvasRenderingContext2D} */ (this._before.getContext('2d')).getImageData(r.x, r.y, r.w, r.h);
      this._history.push({ ...r, alpha: rgbaToAlpha(img.data) });
    } catch { /* getImageData peut échouer sur de très grands canvas — on renonce à l'undo */ }
  }

  /** @param {PxRect} rect */
  _touch(rect) { if (this._editing) this._dirty = unionRect(this._dirty, rect); }

  get canUndo() { return this._editing ? !!this._dirty || this._history.size > 0 : this._history.size > 0; }

  /** Octets gardés pour l'annulation (diagnostic). */
  get undoBytes() { return this._history.bytes; }

  /** Restaure l'état précédent. Renvoie false s'il n'y a rien à annuler. */
  undo() {
    this.commitUndo();
    const p = this._history.pop();
    if (!p) return false;
    this.ctx.globalCompositeOperation = 'source-over';
    this.ctx.putImageData(new ImageData(alphaToRgba(p.alpha), p.w, p.h), p.x, p.y);
    return true;
  }

  clearUndo() { this._history.clear(); this._editing = false; this._dirty = null; }

  /** Peint un segment de pinceau en coordonnées MONDE.
   *  @param {Point} fromWorld @param {Point} toWorld @param {number} worldRadius @param {'reveal' | 'hide'} mode */
  strokeSeg(fromWorld, toWorld, worldRadius, mode) {
    const c = this.ctx;
    const s = this.scale;
    c.globalCompositeOperation = mode === 'hide' ? 'destination-out' : 'source-over';
    c.strokeStyle = '#fff';
    c.fillStyle = '#fff';
    c.lineWidth = Math.max(1, worldRadius * 2 * s);
    c.beginPath();
    c.moveTo(fromWorld.x * s, fromWorld.y * s);
    c.lineTo(toWorld.x * s, toWorld.y * s);
    c.stroke();
    // pastille aux extrémités pour un clic simple
    c.beginPath();
    c.arc(toWorld.x * s, toWorld.y * s, Math.max(0.5, worldRadius * s), 0, Math.PI * 2);
    c.fill();
    c.globalCompositeOperation = 'source-over';
    this._touch(strokeBounds({ x: fromWorld.x * s, y: fromWorld.y * s }, { x: toWorld.x * s, y: toWorld.y * s }, worldRadius * s));
  }

  revealAll() {
    this._touch({ x: 0, y: 0, w: this.w, h: this.h });
    this.ctx.globalCompositeOperation = 'source-over';
    this.ctx.fillStyle = '#fff';
    this.ctx.fillRect(0, 0, this.w, this.h);
  }

  hideAll() {
    this._touch({ x: 0, y: 0, w: this.w, h: this.h });
    this.ctx.clearRect(0, 0, this.w, this.h);
  }

  /** @returns {Promise<Blob | null>} */
  toBlob() {
    return new Promise((res) => this.canvas.toBlob(res, 'image/png'));
  }

  /** @param {Blob | null} blob */
  async loadBlob(blob) {
    this.hideAll();
    this.clearUndo(); // charger une scène = historique d'annulation remis à zéro
    if (!blob) return;
    const bmp = await createImageBitmap(blob);
    this.ctx.globalCompositeOperation = 'source-over';
    this.ctx.drawImage(bmp, 0, 0, this.w, this.h);
    bmp.close?.();
  }
}
