import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeItem, buildCatalog, filterCatalog, inventoryEntry, equippedDefense, equippedWeapons } from '../js/model/cof1-items.js';
import { computeSheet } from '../js/model/cof1-sheet.js';
import { validatePack, PACK_FORMAT, PACK_VERSION } from '../js/model/cof1-pack.js';

// Données INVENTÉES.
const pack = {
  format: PACK_FORMAT, version: PACK_VERSION,
  races: [{ id: 'orc', mods: {} }],
  profils: [{ id: 'p1', deVie: 10, caracMagie: null, voies: [] }],
  equipement: {
    armes: [{ id: 'lame', nom: 'Lame', des: '1d8', carac: 'FOR', prix: '6 pa' }, { id: 'arc', nom: 'Arc', des: '1d6', carac: 'DEX', portee: '30 m' }],
    armures: [{ id: 'maille', nom: 'Maille', def: 5 }, { id: 'cuir', nom: 'Cuir', def: 2 }],
    boucliers: [{ id: 'pavois', nom: 'Pavois', def: 2 }],
  },
  objets: [{ id: 'corde', nom: 'Corde', categorie: 'materiel', prix: '2 pa', note: 'Solide' }],
};

test('normalizeItem : champs selon la catégorie, objets invalides rejetés', () => {
  assert.equal(normalizeItem({ id: 'x' }), null);
  assert.equal(normalizeItem({ nom: 'x' }), null);
  assert.deepEqual(normalizeItem({ id: 'a', nom: ' Hache ', categorie: 'arme', carac: 'zz', critMin: '19', des: '', def: 3 }),
    { id: 'a', nom: 'Hache', categorie: 'arme', des: '1d4', carac: 'FOR', critMin: 19 });
  assert.deepEqual(normalizeItem({ id: 'b', nom: 'Bouclier', categorie: 'bouclier', def: '-2', des: '1d6' }), { id: 'b', nom: 'Bouclier', categorie: 'bouclier', def: 0 });
  assert.equal(normalizeItem({ id: 'c', nom: 'Truc', categorie: 'bizarre' })?.categorie, 'autre');
});

test('buildCatalog / filterCatalog : pack + objets perso, recherche sans accents', () => {
  const cat = buildCatalog(pack, [{ id: 'u1', nom: 'Épée runique', categorie: 'arme', des: '1d10' }, { nom: 'invalide' }]);
  assert.deepEqual(cat.map((i) => i.id), ['lame', 'arc', 'maille', 'cuir', 'pavois', 'corde', 'u1']);
  assert.equal(cat[0].prix, '6 pa');
  assert.equal(cat.at(-1)?.custom, true);
  assert.deepEqual(filterCatalog(cat, { q: 'epee' }).map((i) => i.id), ['u1']);
  assert.deepEqual(filterCatalog(cat, { q: 'solide' }).map((i) => i.id), ['corde']);
  assert.deepEqual(filterCatalog(cat, { categorie: 'armure' }).map((i) => i.id), ['maille', 'cuir']);
  assert.equal(buildCatalog(null).length, 0);
});

test('pack : objets validés', () => {
  assert.equal(validatePack(pack).ok, true);
  assert.match(validatePack({ ...pack, objets: [{ id: 'x' }] }).erreurs[0], /sans nom/);
  assert.match(validatePack({ ...pack, objets: 'non' }).erreurs[0], /liste/);
});

test('inventaire : ligne autonome, équipement, calcul de la fiche', () => {
  const cat = buildCatalog(pack);
  const e = inventoryEntry(cat[0], 'i1', 2);
  assert.deepEqual(e, { nom: 'Lame', categorie: 'arme', prix: '6 pa', des: '1d8', carac: 'FOR', uid: 'i1', itemId: 'lame', qte: 2, equipe: false });
  const items = [
    { ...e, equipe: true },
    { ...inventoryEntry(cat[1], 'i2'), equipe: true },
    { ...inventoryEntry(cat[2], 'i3'), equipe: true },
    { ...inventoryEntry(cat[3], 'i4'), equipe: true },     // la meilleure armure compte
    { ...inventoryEntry(cat[4], 'i5'), equipe: false },
  ];
  assert.deepEqual(equippedDefense(items), { armure: 5, bouclier: null });
  assert.deepEqual(equippedWeapons(items).map((w) => w.uid), ['i1', 'i2']);

  const sheet = { raceId: 'orc', profilId: 'p1', level: 1, chars: { FOR: 17, DEX: 11, CON: 16 }, armorDef: 1, shieldDef: 2, items };
  const r = computeSheet(pack, sheet);
  assert.equal(r?.values.def, 10 + 0 + 5 + 2); // armure de l'inventaire, bouclier saisi
  assert.deepEqual(r?.defDepuisInventaire, { armure: true, bouclier: false });
  assert.deepEqual(r?.armes, [
    { uid: 'i1', nom: 'Lame', score: 4, dm: '1d8 +3', critMin: 20, portee: null },
    { uid: 'i2', nom: 'Arc', score: 1, dm: '1d6', critMin: 20, portee: '30 m' },
  ]);
  assert.equal(computeSheet(pack, { ...sheet, items: [] })?.values.def, 10 + 1 + 2);
});
