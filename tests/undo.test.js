import { test } from 'node:test';
import assert from 'node:assert/strict';
import { UndoTimeline } from '../js/model/undo.js';

test('UndoTimeline : bornée, retire le dernier brouillard seulement', () => {
  const u = new UndoTimeline(3);
  u.push({ kind: 'fog' });
  u.push({ kind: 'del', tokens: [] });
  u.push({ kind: 'fog' });
  u.push({ kind: 'del', tokens: [] });
  assert.equal(u.size, 3);
  assert.equal(u.removeLast('fog'), true);
  assert.deepEqual(u.entries.map((e) => e.kind), ['del', 'del']);
  assert.equal(u.removeLast('fog'), false);
  assert.equal(u.pop().kind, 'del');
  u.clear();
  assert.equal(u.pop(), undefined);
});
