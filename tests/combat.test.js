import { test } from 'node:test';
import assert from 'node:assert/strict';
import { combatants, isDowned, advanceTurn, revalidateTurn, initiativePayload, newCombatState } from '../js/model/combat.js';

const tk = (id, initiative, label = id, extra = {}) => ({ id, label, initiative, hpMax: null, hp: null, ...extra });

test('combatants : initiative décroissante, puis nom naturel, sans init exclus', () => {
  const list = combatants([tk('a', 10, 'Gobelin 10'), tk('b', 12), tk('c', null), tk('d', 10, 'Gobelin 2'), tk('e', 10, '')]);
  assert.deepEqual(list.map((t) => t.id), ['b', 'd', 'a', 'e']);
});

test('isDowned : seulement avec des PV max', () => {
  assert.equal(isDowned(tk('a', 1, 'a', { hpMax: 10, hp: 0 })), true);
  assert.equal(isDowned(tk('a', 1, 'a', { hpMax: 10, hp: 3 })), false);
  assert.equal(isDowned(tk('a', 1, 'a', { hpMax: 10, hp: null })), false);
  assert.equal(isDowned(tk('a', 1, 'a', { hpMax: null, hp: 0 })), false);
});

test('advanceTurn : nouveau round au bout, retour borné à 1', () => {
  const list = [tk('a', 3), tk('b', 2)];
  const cs = { ...newCombatState(), on: true, turnId: 'a' };
  advanceTurn(cs, list, 1);
  assert.deepEqual([cs.turnId, cs.round], ['b', 1]);
  advanceTurn(cs, list, 1);
  assert.deepEqual([cs.turnId, cs.round], ['a', 2]);
  advanceTurn(cs, list, -1);
  assert.deepEqual([cs.turnId, cs.round], ['b', 1]);
  advanceTurn(cs, list, -1);
  advanceTurn(cs, list, -1);
  assert.deepEqual([cs.turnId, cs.round], ['b', 1]);
});

test('advanceTurn : tour inconnu = premier combattant ; liste vide = rien', () => {
  const cs = { ...newCombatState(), turnId: 'zz' };
  advanceTurn(cs, [tk('a', 3), tk('b', 2)], 1);
  assert.equal(cs.turnId, 'a');
  const empty = { ...newCombatState(), turnId: 'x' };
  advanceTurn(empty, [], 1);
  assert.equal(empty.turnId, 'x');
});

test('revalidateTurn', () => {
  const cs = { ...newCombatState(), turnId: 'gone' };
  assert.equal(revalidateTurn(cs, [tk('a', 1)]), true);
  assert.equal(cs.turnId, 'a');
  assert.equal(revalidateTurn(cs, [tk('a', 1)]), false);
  assert.equal(revalidateTurn(cs, []), true);
  assert.equal(cs.turnId, null);
});

test('initiativePayload : visible seulement si actif ET montré aux joueurs', () => {
  assert.deepEqual(initiativePayload(null), { on: false, turnId: null, round: 1 });
  assert.equal(initiativePayload({ on: true, showPlayers: false, turnId: 'a', round: 2 }).on, false);
  assert.deepEqual(initiativePayload({ on: true, showPlayers: true, turnId: 'a', round: 2 }), { on: true, turnId: 'a', round: 2 });
});

test('combatWindowPayload : combattants triés, autres tokens à part, tour masqué hors combat', async () => {
  const { combatWindowPayload } = await import('../js/model/combat.js');
  const toks = [tk('a', 5, 'Alda', { hpMax: 10, hp: 0, conditions: ['à terre'] }), tk('b', 12, 'Borin'), tk('c', null, 'Ciel')];
  const cs = { on: true, showPlayers: false, turnId: 'b', round: 3 };
  const p = combatWindowPayload(cs, toks, 'Crypte');
  assert.deepEqual(p.list.map((t) => t.id), ['b', 'a']);
  assert.equal(p.list[1].downed, true);
  assert.deepEqual(p.list[1].conditions, ['à terre']);
  assert.deepEqual(p.others.map((t) => t.id), ['c']);
  assert.equal(p.turnId, 'b');
  assert.equal(p.round, 3);
  assert.equal(combatWindowPayload({ ...cs, on: false }, toks, 'Crypte').turnId, null);
  const none = combatWindowPayload(null, [], null);
  assert.equal(none.hasScene, false);
  assert.equal(none.on, false);
});
