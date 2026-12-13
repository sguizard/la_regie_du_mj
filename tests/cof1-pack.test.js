import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validatePack, contextePour, voieDuPack, voiesEffectives, PACK_FORMAT, PACK_VERSION } from '../js/model/cof1-pack.js';
import * as R from '../js/model/cof1.js';

// Pack INVENTÉ (aucune donnée du livre).
const voie = (id, effets1 = []) => ({ id, capacites: [1, 2, 3, 4, 5].map((r) => ({ rang: r, effets: r === 1 ? effets1 : [] })) });
const pack = () => ({
  format: PACK_FORMAT, version: PACK_VERSION,
  races: [{ id: 'r1', mods: { FOR: 2, INT: -2 } }, { id: 'r2', mods: {}, capaciteRaciale: { effets: [{ type: 'def', valeur: 1 }] } }],
  profils: [
    { id: 'p1', deVie: 10, caracMagie: null, voies: [voie('p1.a', [{ type: 'initiative', valeur: 3 }]), voie('p1.b'), voie('p1.c')],
      voiesVariantes: [{ remplace: 'p1.c', voie: voie('p1.c-bis') }] },
    { id: 'p2', deVie: 4, caracMagie: 'INT', voies: [voie('p2.a'), voie('p2.b')] },
  ],
  dieux: [], equipement: { armes: [], armures: [], boucliers: [] },
});

test('validatePack : pack correct accepté', () => {
  assert.deepEqual(validatePack(pack()), { ok: true, erreurs: [] });
});

test('validatePack : format, version, contenu vide', () => {
  assert.equal(validatePack(null).ok, false);
  assert.equal(validatePack([]).ok, false);
  assert.match(validatePack({ ...pack(), format: 'autre' }).erreurs[0], /Format/);
  assert.match(validatePack({ ...pack(), version: 2 }).erreurs[0], /Version 2/);
  assert.match(validatePack({ ...pack(), races: [] }).erreurs.join(), /Aucune race/);
});

test('validatePack : erreurs de structure détaillées', () => {
  const p = pack();
  p.races.push({ id: 'r1', mods: { XYZ: 1 } });
  p.profils[0].deVie = 7;
  p.profils[1].caracMagie = 'MAG';
  p.profils[1].voies[0].capacites[0].rang = 9;
  p.profils[1].voies[1].capacites[0].effets = [{ type: 'vol' }];
  const { ok, erreurs } = validatePack(p);
  assert.equal(ok, false);
  for (const re of [/Race en double : r1/, /mod invalide XYZ/, /Dé de vie invalide \(7\)/, /carac. de magie/, /rang invalide/, /effet inconnu « vol »/]) {
    assert.match(erreurs.join('\n'), re);
  }
});

test('voies : recherche (variantes comprises) et substitution', () => {
  const p = pack();
  assert.equal(voieDuPack(p, 'p2.b')?.id, 'p2.b');
  assert.equal(voieDuPack(p, 'p1.c-bis')?.id, 'p1.c-bis');
  assert.equal(voieDuPack(p, 'zz'), null);
  assert.deepEqual(voiesEffectives(p.profils[0]).map((v) => v.id), ['p1.a', 'p1.b', 'p1.c']);
  assert.deepEqual(voiesEffectives(p.profils[0], ['p1.c-bis']).map((v) => v.id), ['p1.a', 'p1.b', 'p1.c-bis']);
});

test('contextePour : branche le moteur sur le pack', () => {
  const perso = { raceId: 'r1', profilId: 'p1', niveau: 1, caracBase: { FOR: 15, DEX: 11, CON: 16 },
    capacites: [{ voieId: 'p1.a', rang: 1, source: 'niv1' }] };
  const ctx = contextePour(pack(), perso);
  assert.equal(ctx.race?.id, 'r1');
  assert.equal(R.caracFinale(ctx, 'FOR'), 17);
  assert.equal(R.initiative(ctx), 14);
  assert.equal(R.pvMax(ctx).total, 13);
  assert.deepEqual(ctx.voiesExternes?.map((v) => v.id), ['p2.a', 'p2.b']);

  const inconnu = contextePour(pack(), { ...perso, raceId: 'zz', profilId: null });
  assert.equal(inconnu.race, null);
  assert.equal(inconnu.profil, null);
  assert.equal(R.attaqueMagique(inconnu), null);
});
