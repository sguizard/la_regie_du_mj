import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FogHistory, unionRect, clampRect, strokeBounds, rgbaToAlpha, alphaToRgba } from '../js/model/fog-history.js';

test('unionRect / clampRect', () => {
  assert.equal(unionRect(null, null), null);
  assert.deepEqual(unionRect({ x: 0, y: 0, w: 2, h: 2 }, { x: 5, y: 1, w: 1, h: 4 }), { x: 0, y: 0, w: 6, h: 5 });
  assert.deepEqual(clampRect({ x: -3.5, y: 2.2, w: 10, h: 3 }, 5, 5), { x: 0, y: 2, w: 5, h: 3 });
  assert.equal(clampRect({ x: 6, y: 0, w: 3, h: 3 }, 5, 5), null);
});

test('strokeBounds couvre le segment et le rayon', () => {
  const r = strokeBounds({ x: 10, y: 20 }, { x: 30, y: 5 }, 4);
  assert.ok(r.x <= 10 - 4 && r.y <= 5 - 4);
  assert.ok(r.x + r.w >= 30 + 4 && r.y + r.h >= 20 + 4);
});

test('alpha seul : aller-retour sans perte', () => {
  const rgba = new Uint8ClampedArray([255, 255, 255, 0, 255, 255, 255, 128, 255, 255, 255, 255]);
  const a = rgbaToAlpha(rgba);
  assert.deepEqual([...a], [0, 128, 255]);
  assert.deepEqual([...alphaToRgba(a)], [...rgba]);
});

const patch = (bytes) => ({ x: 0, y: 0, w: bytes, h: 1, alpha: new Uint8Array(bytes) });

test('FogHistory : plafond en nombre, les plus anciens tombent', () => {
  const h = new FogHistory({ maxEntries: 3, maxBytes: 1e9 });
  for (let i = 1; i <= 5; i++) h.push({ ...patch(i), x: i });
  assert.equal(h.size, 3);
  assert.equal(h.bytes, 3 + 4 + 5);
  assert.equal(h.pop().x, 5);
  assert.equal(h.bytes, 3 + 4);
});

test('FogHistory : plafond en octets, en gardant au moins la dernière action', () => {
  const h = new FogHistory({ maxEntries: 12, maxBytes: 100 });
  h.push(patch(60));
  h.push(patch(30));
  assert.equal(h.size, 2);
  h.push(patch(50));
  assert.equal(h.size, 2);
  assert.equal(h.bytes, 80);
  h.push(patch(500));      // seule, elle dépasse : on la garde quand même
  assert.equal(h.size, 1);
  h.clear();
  assert.deepEqual([h.size, h.bytes, h.pop()], [0, 0, undefined]);
});

test('Mémoire : 12 coups de pinceau vs 12 copies complètes (2048²)', () => {
  const full = 2048 * 2048 * 4 * 12;
  const h = new FogHistory();
  // pinceau de 90 px sur une diagonale de 400 px : rectangle ~500 × 500
  for (let i = 0; i < 12; i++) h.push(patch(500 * 500));
  assert.ok(h.bytes * 50 < full, `${h.bytes} o vs ${full} o`);
});
