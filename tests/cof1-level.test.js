import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pointsSpent, sheetPoints, candidateVoies, canPick, picksCost, applyLevelUp, undoLevelUp } from '../js/model/cof1-level.js';
import { computeSheet } from '../js/model/cof1-sheet.js';
import { PACK_FORMAT, PACK_VERSION } from '../js/model/cof1-pack.js';

// Pack INVENTÉ.
const voie = (id, nom, effets1 = []) => ({ id, nom, capacites: [1, 2, 3, 4, 5].map((r) => ({ rang: r, nom: `${nom} ${r}`, effets: r === 1 ? effets1 : [] })) });
const pack = {
  format: PACK_FORMAT, version: PACK_VERSION,
  races: [{ id: 'orc', mods: {} }],
  profils: [{ id: 'p1', deVie: 10, caracMagie: null, voies: [
    voie('p1.a', 'Voie A', [{ type: 'initiative', valeur: 3 }]), voie('p1.b', 'Voie B', [{ type: 'pv', paliers: { 1: 3, 3: 3 } }]), voie('p1.c', 'Voie C'),
  ] }],
};
const caps = (n) => [1, 2, 3, 4, 5].map((r) => `${n} ${r}`);
const niv1 = () => ({
  raceId: 'orc', profilId: 'p1', level: 1, hpRolls: null,
  chars: { FOR: 17, DEX: 11, CON: 16, INT: 8, SAG: 13, CHA: 8 },
  voies: [{ name: 'Voie A', rank: 1, caps: caps('Voie A') }, { name: 'Voie B', rank: 1, caps: caps('Voie B') }],
  levels: [],
});

test('points : rangs 1 de création gratuits, 1 ou 2 points selon le rang', () => {
  assert.equal(pointsSpent(niv1().voies), 0);
  assert.equal(pointsSpent([{ name: 'x', rank: 3 }, { name: 'y', rank: 1 }]), 1 + 1 + 2 + 1 - 2);
  assert.deepEqual(sheetPoints({ level: 3, voies: [{ name: 'x', rank: 3 }] }), { budget: 4, spent: 3, remaining: 1 });
});

test('candidateVoies : Voies de la fiche puis Voies du profil non prises', () => {
  const c = candidateVoies(pack, niv1());
  assert.deepEqual(c.map((v) => [v.name, v.rank]), [['Voie A', 1], ['Voie B', 1], ['Voie C', 0]]);
  assert.deepEqual(c[2].caps, caps('Voie C'));
});

test('canPick : rang ≤ niveau, points, Voie complète', () => {
  const c = candidateVoies(pack, niv1());
  assert.equal(canPick(c, 2, 2, [], 0).ok, true);                // A2 : 1 pt
  assert.match(canPick(c, 2, 2, [0], 0).reason, /niveau 3/);      // A3 au niveau 2
  assert.equal(canPick(c, 2, 2, [0], 2).ok, true);               // C1 : 1 pt
  assert.match(canPick(c, 2, 2, [0, 2], 1).reason, /Points/);     // plus de points
  assert.equal(picksCost(c, [0, 0]), 1 + 2);
  assert.match(canPick([{ name: 'x', rank: 5, caps: [] }], 9, 9, [], 0).reason, /complète/);
});

test('applyLevelUp / undoLevelUp : niveau, jets, Voies, historique', () => {
  const s1 = niv1();
  const up = applyLevelUp(pack, s1, { hdRoll: 7, picks: [1, 2] }); // B2 + nouvelle Voie C1
  assert.equal(up.level, 2);
  assert.equal(up.hpRolls, 7);
  assert.deepEqual(up.voies.map((v) => [v.name, v.rank]), [['Voie A', 1], ['Voie B', 2], ['Voie C', 1]]);
  assert.deepEqual(up.levels, [{ level: 2, hdRoll: 7, picks: [1, 2], added: [2] }]);
  const s2 = { ...s1, ...up };
  assert.deepEqual(sheetPoints(s2), { budget: 2, spent: 2, remaining: 0 });
  assert.equal(computeSheet(pack, s2)?.values.hpMax, 10 + 7 + 2 * 3 + 3);

  const s3 = { ...s2, ...applyLevelUp(pack, s2, { hdRoll: 4, picks: [1] }) }; // B3 : 2 pts
  assert.equal(computeSheet(pack, s3)?.values.hpMax, 10 + 11 + 3 * 3 + 6);
  assert.throws(() => applyLevelUp(pack, s3, { hdRoll: 1, picks: [0, 0, 0] }));

  const back = { ...s3, ...undoLevelUp(s3) };
  assert.equal(back.level, 2);
  assert.equal(back.hpRolls, 7);
  assert.deepEqual(back.voies.map((v) => [v.name, v.rank]), [['Voie A', 1], ['Voie B', 2], ['Voie C', 1]]);
  const back1 = { ...back, ...undoLevelUp(back) };
  assert.equal(back1.level, 1);
  assert.equal(back1.hpRolls, null);
  assert.deepEqual(back1.voies.map((v) => [v.name, v.rank]), [['Voie A', 1], ['Voie B', 1]]);
  assert.equal(undoLevelUp(back1), null);
});
