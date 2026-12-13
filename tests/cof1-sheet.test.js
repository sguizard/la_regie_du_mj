import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeSheet, normVoie, voieParNom } from '../js/model/cof1-sheet.js';
import { PACK_FORMAT, PACK_VERSION } from '../js/model/cof1-pack.js';

// Pack INVENTÉ ; chiffres de l'exemple « Krush » du livre.
const voie = (id, nom, effets1 = []) => ({ id, nom, capacites: [1, 2, 3, 4, 5].map((r) => ({ rang: r, effets: r === 1 ? effets1 : [] })) });
const pack = {
  format: PACK_FORMAT, version: PACK_VERSION,
  races: [{ id: 'orc', mods: { FOR: 2, INT: -2, CHA: -2 } }, { id: 'petit', mods: { DEX: 2 }, capaciteRaciale: { effets: [{ type: 'def', valeur: 1 }] } }],
  profils: [
    { id: 'p1', deVie: 10, caracMagie: null, voies: [
      voie('p1.vif', 'Voie du vif éclair', [{ type: 'initiative', valeur: 3 }]),
      voie('p1.dur', "Voie de l'endurance", [{ type: 'pv', paliers: { 1: 3, 3: 3, 5: 3 } }]),
    ] },
    { id: 'p2', deVie: 4, caracMagie: 'INT', voies: [voie('p2.x', 'Voie des arcanes')] },
  ],
};
const krush = (over = {}) => ({
  raceId: 'orc', profilId: 'p1', level: 1,
  chars: { FOR: 17, DEX: 11, CON: 16, INT: 8, SAG: 13, CHA: 8 }, // valeurs finales
  voies: [{ name: 'Voie du vif éclair', rank: 1 }, { name: 'endurance', rank: 1 }],
  armorDef: 5, shieldDef: 2,
  ...over,
});

test('normVoie / voieParNom : préfixe, accents, casse, autres profils', () => {
  assert.equal(normVoie("Voie de l’Endurance"), "endurance");
  assert.equal(normVoie('  VOIE DU vif  Éclair '), 'vif eclair');
  assert.equal(voieParNom(pack, 'p1', 'vif eclair')?.id, 'p1.vif');
  assert.equal(voieParNom(pack, 'p1', 'arcanes')?.id, 'p2.x');
  assert.equal(voieParNom(pack, 'p1', 'inconnue'), null);
  assert.equal(voieParNom(pack, 'p1', ''), null);
});

test('Krush : valeurs finales saisies, mods raciaux non réappliqués', () => {
  const r = computeSheet(pack, krush());
  assert.deepEqual(r?.values, { init: 14, def: 17, hpMax: 16, atkContact: '+4', atkDistance: '+1', atkMagic: '' });
  assert.deepEqual(r?.voiesInconnues, []);
  assert.deepEqual(r?.caracsManquantes, []);
  assert.equal(r?.jetsManquants, false);
});

test('niveau 3 : jets de Dé de vie, paliers de PV, attaques', () => {
  const r = computeSheet(pack, krush({ level: 3, hpRolls: 11, voies: [{ name: 'endurance', rank: 3 }] }));
  assert.equal(r?.values.hpMax, 10 + 11 + 3 * 3 + 6);
  assert.equal(r?.values.init, 11);
  assert.equal(r?.values.atkContact, '+6');
  assert.equal(computeSheet(pack, krush({ level: 3 }))?.jetsManquants, true);
});

test('effet racial hors mods, magie, Voies inconnues, carac. manquantes', () => {
  const r = computeSheet(pack, { raceId: 'petit', profilId: 'p2', level: 2, chars: { INT: 15, DEX: 14, CON: 9 },
    voies: [{ name: 'Voie des arcanes', rank: 2 }, { name: 'Voie maison', rank: 1 }, { name: 'vide', rank: 0 }] });
  assert.equal(r?.values.def, 10 + 2 + 1);
  assert.equal(r?.values.atkMagic, '+4');
  assert.equal(r?.values.atkDistance, '+4');
  assert.equal(r?.values.atkContact, '+2'); // FOR absente → 10
  assert.deepEqual(r?.voiesInconnues, ['Voie maison']);
  assert.deepEqual(r?.caracsManquantes, ['FOR', 'SAG', 'CHA']);
});

test('race ou profil absents : pas de calcul', () => {
  assert.equal(computeSheet(pack, krush({ raceId: null })), null);
  assert.equal(computeSheet(pack, krush({ profilId: 'zz' })), null);
});
