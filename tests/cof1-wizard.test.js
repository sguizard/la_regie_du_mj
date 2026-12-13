import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stepErrors, sheetFromWizard, WIZARD_STEPS } from '../js/model/cof1-wizard.js';
import { computeSheet } from '../js/model/cof1-sheet.js';
import { PACK_FORMAT, PACK_VERSION } from '../js/model/cof1-pack.js';

// Pack INVENTÉ (noms fictifs) ; chiffres de l'exemple « Krush ».
const voie = (id, nom, effets1 = []) => ({ id, nom, capacites: [1, 2, 3, 4, 5].map((r) => ({ rang: r, nom: `${nom} ${r}`, effets: r === 1 ? effets1 : [] })) });
const pack = {
  format: PACK_FORMAT, version: PACK_VERSION,
  races: [
    { id: 'orc', nom: 'Orque', mods: { FOR: 2, INT: -2, CHA: -2 }, capaciteRaciale: { nom: 'Nyctalope' } },
    { id: 'mixte', nom: 'Mixte', mods: {}, capaciteRaciale: { nom: 'Héritage' }, choix: { libelle: 'Héritage', options: [{ id: 'a', libelle: 'Option A' }, { id: 'b', libelle: 'Option B' }] } },
  ],
  profils: [
    { id: 'p1', nom: 'Bretteur', deVie: 10, caracMagie: null, equipementDepart: ['épée', 'dague'], voies: [
      voie('p1.vif', 'Voie vive', [{ type: 'initiative', valeur: 3 }]),
      voie('p1.dur', 'Voie dure', [{ type: 'pv', paliers: { 1: 3 } }]),
      voie('p1.x', 'Voie trois'),
    ] },
    { id: 'p2', nom: 'Mage', deVie: 4, caracMagie: 'INT', voies: [voie('p2.a', 'Voie arcane')] },
  ],
  equipement: { armures: [{ id: 'maille', nom: 'Maille', def: 5 }], boucliers: [{ id: 'grand', nom: 'Grand', def: 2 }] },
};
const choix = () => ({
  name: ' Krush ', player: 'Seb', raceId: 'orc', profilId: 'p1',
  caracBase: { FOR: 15, DEX: 11, CON: 16, INT: 10, SAG: 13, CHA: 10 },
  voies: ['p1.vif', 'p1.dur'], armureId: 'maille', bouclierId: 'grand',
});

test('étapes : chaque étape valide passe', () => {
  for (const st of WIZARD_STEPS) assert.deepEqual(stepErrors(pack, st, choix()), [], st);
});

test('étapes : erreurs bloquantes', () => {
  assert.equal(stepErrors(pack, 'identite', { name: '  ' }).length, 1);
  assert.equal(stepErrors(pack, 'race', { raceId: 'zz' }).length, 1);
  assert.match(stepErrors(pack, 'race', { raceId: 'mixte' })[0], /Héritage/);
  assert.deepEqual(stepErrors(pack, 'race', { raceId: 'mixte', raceOption: 'b' }), []);
  assert.equal(stepErrors(pack, 'profil', { profilId: null }).length, 1);
  assert.equal(stepErrors(pack, 'caracs', { caracBase: { FOR: 30 } }).length, 6);
  assert.match(stepErrors(pack, 'capacites', { ...choix(), voies: ['p1.vif'] })[0], /exactement 2/);
  assert.match(stepErrors(pack, 'capacites', { ...choix(), voies: ['p1.vif', 'p1.vif'] })[0], /exactement 2/);
  assert.match(stepErrors(pack, 'capacites', { ...choix(), voies: ['p1.vif', 'p2.a'] })[0], /profil/);
});

test('sheetFromWizard : fiche Krush, puis calcul', () => {
  const f = sheetFromWizard(pack, choix());
  assert.equal(f.name, 'Krush');
  assert.equal(f.people, 'Orque');
  assert.equal(f.profile, 'Bretteur');
  assert.deepEqual(f.chars, { FOR: 17, DEX: 11, CON: 16, INT: 8, SAG: 13, CHA: 8 });
  assert.deepEqual(f.voies, [
    { name: 'Voie vive', rank: 1, caps: ['Voie vive 1', 'Voie vive 2', 'Voie vive 3', 'Voie vive 4', 'Voie vive 5'] },
    { name: 'Voie dure', rank: 1, caps: ['Voie dure 1', 'Voie dure 2', 'Voie dure 3', 'Voie dure 4', 'Voie dure 5'] },
  ]);
  assert.deepEqual(f.items.map((i) => [i.nom, i.categorie, i.def, i.equipe]), [['Maille', 'armure', 5, true], ['Grand', 'bouclier', 2, true]]);
  assert.equal(f.equipment, 'épée\ndague');
  assert.equal(f.notes, 'Capacité raciale — Nyctalope');
  assert.deepEqual(computeSheet(pack, f)?.values, { init: 14, def: 17, hpMax: 16, atkContact: '+4', atkDistance: '+1', atkMagic: '' });
});

test('sheetFromWizard : option raciale, sans armure', () => {
  const f = sheetFromWizard(pack, { ...choix(), raceId: 'mixte', raceOption: 'a', armureId: null, bouclierId: null });
  assert.equal(f.notes, 'Capacité raciale — Héritage : Option A');
  assert.deepEqual(f.items, []);
  assert.equal(f.equipment, 'épée\ndague');
  assert.throws(() => sheetFromWizard(pack, { ...choix(), profilId: 'zz' }));
});
