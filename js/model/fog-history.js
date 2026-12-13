// La Régie du MJ — Copyright (C) 2026 Sébastien Guizard — GPL-3.0-or-later
// ===== Historique d'annulation du brouillard (logique pure, sans canvas) =====
// @ts-check
//
// Avant : 12 copies RGBA du masque entier (2048² × 4 o = 16 Mo chacune, ~190 Mo).
// Maintenant : on ne garde, pour chaque action, que le rectangle touché, et
// seulement sa couche alpha (le masque est blanc ; seule l'opacité compte).
// Un coup de pinceau typique pèse quelques dizaines de Ko ; « tout révéler »
// 4 Mo au pire. Un plafond en octets s'ajoute au plafond en nombre d'actions.

/** @typedef {{ x: number, y: number, w: number, h: number }} PxRect  px du masque, entiers */
/** @typedef {PxRect & { alpha: Uint8Array }} FogPatch  alpha d'AVANT l'action, ligne par ligne */

/** Union de deux rectangles (null = vide). @param {PxRect | null} a @param {PxRect | null} b */
export function unionRect(a, b) {
  if (!a) return b;
  if (!b) return a;
  const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
}

/** Rectangle entier, borné à [0, w] × [0, h] ; null s'il est vide.
 *  @param {PxRect} r @param {number} w @param {number} h @returns {PxRect | null} */
export function clampRect(r, w, h) {
  const x0 = Math.max(0, Math.floor(r.x)), y0 = Math.max(0, Math.floor(r.y));
  const x1 = Math.min(w, Math.ceil(r.x + r.w)), y1 = Math.min(h, Math.ceil(r.y + r.h));
  return x1 > x0 && y1 > y0 ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null;
}

/** Boîte englobante d'un segment de pinceau de rayon `r` (px du masque), avec une
 *  marge pour l'anticrénelage. @param {{x:number,y:number}} a @param {{x:number,y:number}} b @param {number} r */
export function strokeBounds(a, b, r) {
  const m = r + 2;
  const x = Math.min(a.x, b.x) - m, y = Math.min(a.y, b.y) - m;
  return { x, y, w: Math.abs(a.x - b.x) + 2 * m, h: Math.abs(a.y - b.y) + 2 * m };
}

/** Couche alpha d'un tableau RGBA (ImageData.data). @param {Uint8ClampedArray} rgba */
export function rgbaToAlpha(rgba) {
  const n = rgba.length >> 2;
  const out = new Uint8Array(n);
  for (let i = 0; i < n; i++) out[i] = rgba[i * 4 + 3];
  return out;
}

/** RGBA blanc à partir d'une couche alpha (pour putImageData). @param {Uint8Array} alpha */
export function alphaToRgba(alpha) {
  const out = new Uint8ClampedArray(alpha.length * 4);
  for (let i = 0; i < alpha.length; i++) {
    const j = i * 4;
    out[j] = 255; out[j + 1] = 255; out[j + 2] = 255; out[j + 3] = alpha[i];
  }
  return out;
}

export const DEFAULT_MAX_ENTRIES = 12;
export const DEFAULT_MAX_BYTES = 32 * 1024 * 1024;

/** Pile bornée de patchs : les plus anciens tombent quand un plafond est dépassé. */
export class FogHistory {
  /** @param {{ maxEntries?: number, maxBytes?: number }} [opts] */
  constructor({ maxEntries = DEFAULT_MAX_ENTRIES, maxBytes = DEFAULT_MAX_BYTES } = {}) {
    this.maxEntries = maxEntries;
    this.maxBytes = maxBytes;
    /** @type {FogPatch[]} */
    this._stack = [];
    this.bytes = 0;
  }

  get size() { return this._stack.length; }

  /** @param {FogPatch} patch */
  push(patch) {
    this._stack.push(patch);
    this.bytes += patch.alpha.byteLength;
    while (this._stack.length > this.maxEntries
      || (this.bytes > this.maxBytes && this._stack.length > 1)) {
      const old = /** @type {FogPatch} */ (this._stack.shift());
      this.bytes -= old.alpha.byteLength;
    }
  }

  /** @returns {FogPatch | undefined} */
  pop() {
    const p = this._stack.pop();
    if (p) this.bytes -= p.alpha.byteLength;
    return p;
  }

  clear() { this._stack = []; this.bytes = 0; }
}
