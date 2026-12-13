import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as R from '../js/model/cof1.js';

// Données de test INVENTÉES (aucun texte ni nom de capacité du livre) : seuls
// les chiffres reproduisent l'exemple de création du livre (guerrier demi-orque
// « Krush », p.15-19), pour vérifier le moteur sur des valeurs connues.
const raceOrque = { id: 'race-a', mods: { FOR: 2, INT: -2, CHA: -2 } };
const raceTaille = { id: 'race-b', mods: { DEX: 2, FOR: -2 }, capaciteRaciale: { effets: [{ type: 'def', valeur: 1 }] } };
const rangs = (prefix) => [1, 2, 3, 4, 5].map((r) => ({ rang: r, nom: `${prefix}${r}`, effets: [] }));
const profilD10 = {
  id: 'profil-d10', deVie: 10, caracMagie: null,
  voies: [
    { id: 'p.a', capacites: [{ rang: 1, effets: [{ type: 'initiative', valeur: 3 }] }, ...rangs('a').slice(1)] },
    { id: 'p.b', capacites: [{ rang: 1, effets: [{ type: 'pv', paliers: { 1: 3, 3: 3, 5: 3 } }] }, ...rangs('b').slice(1)] },
    { id: 'p.c', capacites: [{ rang: 1, effets: [{ type: 'def', parRang: 1 }] }, ...rangs('c').slice(1)] },
    { id: 'p.d', capacites: [...rangs('d').slice(0, 4), { rang: 5, effets: [{ type: 'caracValeur', carac: 'CON', valeur: 2 }] }] },
  ],
};
const voieExterne = { id: 'autre.x', capacites: rangs('x') };

/** Krush niveau 1 : FOR 15 DEX 11 CON 16 INT 10 SAG 13 CHA 10, cotte de mailles +5. */
function krush(over = {}) {
  return {
    perso: {
      niveau: 1,
      caracBase: { FOR: 15, DEX: 11, CON: 16, INT: 10, SAG: 13, CHA: 10 },
      capacites: [
        { voieId: 'p.a', rang: 1, source: 'niv1', niveauPris: 1 },
        { voieId: 'p.b', rang: 1, source: 'niv1', niveauPris: 1 },
      ],
      progression: [],
      armure: { defBonus: 5 }, bouclier: { defBonus: 0 }, defDivers: 0,
      ...over,
    },
    race: raceOrque,
    profil: profilD10,
  };
}

test('mod : table du livre, y compris les valeurs basses', () => {
  const attendu = { 1: -4, 2: -4, 3: -4, 4: -3, 5: -3, 6: -2, 7: -2, 8: -1, 9: -1, 10: 0, 11: 0,
    12: 1, 13: 1, 14: 2, 15: 2, 16: 3, 17: 3, 18: 4, 19: 4, 20: 5, 21: 5, 22: 6, 23: 6 };
  for (const [v, m] of Object.entries(attendu)) assert.equal(R.mod(Number(v)), m, `valeur ${v}`);
  assert.equal(R.mod(0), -4);
});

test('Krush : carac. finales et Mod. (mods raciaux appliqués, base intacte)', () => {
  const ctx = krush();
  assert.deepEqual(R.modsFinaux(ctx), { FOR: 3, DEX: 0, CON: 3, INT: -1, SAG: 1, CHA: -1 });
  assert.equal(R.caracFinale(ctx, 'FOR'), 17);
  assert.equal(R.caracFinale(ctx, 'INT'), 8);
  assert.equal(ctx.perso.caracBase.FOR, 15);
});

test('Krush : DEF 15, 17 avec grand bouclier', () => {
  assert.equal(R.defense(krush()).total, 15);
  assert.equal(R.defense(krush({ bouclier: { defBonus: 2 } })).total, 17);
});

test('Krush : PV 16, Init. 14, attaques +4 / +1 / pas de magie', () => {
  const ctx = krush();
  assert.equal(R.pvMax(ctx).total, 16); // 10 + 3 CON + 3 effet
  assert.equal(R.initiative(ctx), 14);  // 11 + 3
  assert.equal(R.attaqueContact(ctx), 4);
  assert.equal(R.attaqueDistance(ctx), 1);
  assert.equal(R.attaqueMagique(ctx), null);
});

test('attaque magique selon la carac. de magie du profil', () => {
  const ctx = { ...krush(), profil: { ...profilD10, caracMagie: 'SAG' } };
  assert.equal(R.attaqueMagique(ctx), 2);
});

test('scoreArme : Mod. FOR aux DM au contact, rien à distance, finesse', () => {
  const ctx = krush();
  assert.deepEqual(R.scoreArme(ctx, { carac: 'FOR', des: '1d8' }), { score: 4, dm: '1d8 +3' });
  assert.deepEqual(R.scoreArme(ctx, { carac: 'DEX', des: '1d6' }), { score: 1, dm: '1d6' });
  assert.deepEqual(R.scoreArme(ctx, { carac: 'FOR', finesse: true, des: '1d6' }), { score: 1, dm: '1d6 +3' });
  assert.deepEqual(R.scoreArme(ctx, { carac: 'DEX', des: '1d6', bonusDM: -1, bonusAtt: 2 }), { score: 3, dm: '1d6 -1' });
});

test('PV max : jets de Dé de vie, Mod. CON par niveau, paliers et forçage MJ', () => {
  const ctx = krush({
    niveau: 3,
    progression: [{ niveau: 2, deVieJet: 6, capacitesAjoutees: [] }, { niveau: 3, deVieJet: 4, capacitesAjoutees: [] }],
    capacites: [
      { voieId: 'p.b', rang: 1, source: 'niv1' },
      { voieId: 'p.b', rang: 2, source: 'progression' },
      { voieId: 'p.b', rang: 3, source: 'progression' },
    ],
  });
  const pv = R.pvMax(ctx);
  assert.equal(pv.bonusCon, 9);
  assert.equal(pv.effets, 6); // paliers 1 et 3
  assert.equal(pv.total, 10 + 6 + 4 + 9 + 6);
  ctx.perso.pvMaxOverride = 40;
  assert.equal(R.pvMax(ctx).total, 40);
  assert.equal(R.pvMax(ctx).force, true);
});

test('effets : par rang, valeur de carac., effet racial', () => {
  const ctx = krush({
    niveau: 5,
    capacites: [1, 2, 3].map((r) => ({ voieId: 'p.c', rang: r, source: 'progression' }))
      .concat([1, 2, 3, 4, 5].map((r) => ({ voieId: 'p.d', rang: r, source: 'progression' }))),
  });
  assert.equal(R.defense(ctx).effets, 3);
  assert.equal(R.caracFinale(ctx, 'CON'), 18);
  const halfelin = { ...krush(), race: raceTaille };
  assert.equal(R.defense(halfelin).effets, 1);
  assert.equal(R.caracFinale(halfelin, 'DEX'), 13);
});

test('points de capacité : coût, budget, sources hors budget', () => {
  assert.equal(R.coutCapacite(2), 1);
  assert.equal(R.coutCapacite(3), 2);
  assert.equal(R.budgetPoints(1), 0);
  assert.equal(R.budgetPoints(4), 6);
  const perso = { niveau: 3, caracBase: {}, capacites: [
    { voieId: 'p.a', rang: 1, source: 'niv1' },
    { voieId: 'autre.x', rang: 1, source: 'racial' },
    { voieId: 'p.a', rang: 2, source: 'progression' },
    { voieId: 'p.a', rang: 3, source: 'progression' },
  ] };
  assert.equal(R.pointsDepenses(perso), 3);
  assert.equal(R.pointsRestants(perso), 1);
});

test('peutPrendre : niveau, rangs inférieurs, doublon, budget', () => {
  const mk = (perso) => ({ perso: { caracBase: {}, ...perso }, profil: profilD10 });
  assert.match(R.peutPrendre(mk({ niveau: 2, capacites: [] }), 'p.a', 3).raisons.join(' '), /niveau 3/);
  assert.match(R.peutPrendre(mk({ niveau: 5, capacites: [{ voieId: 'p.a', rang: 1, source: 'niv1' }] }), 'p.a', 3).raisons.join(' '), /rang 2/);
  assert.equal(R.peutPrendre(mk({ niveau: 2, capacites: [{ voieId: 'p.a', rang: 1, source: 'niv1' }] }), 'p.a', 1).ok, false);
  const plein = mk({ niveau: 2, capacites: [
    { voieId: 'p.a', rang: 1, source: 'niv1' },
    { voieId: 'p.a', rang: 2, source: 'progression' },
    { voieId: 'p.b', rang: 1, source: 'progression' },
  ] });
  assert.equal(R.peutPrendre(plein, 'p.b', 2).ok, false);
  assert.equal(R.peutPrendre(plein, 'p.b', 2, { gratuit: true }).ok, true);
  assert.deepEqual(R.peutPrendre(mk({ niveau: 2, capacites: [{ voieId: 'p.a', rang: 1, source: 'niv1' }] }), 'p.a', 2), { ok: true, raisons: [] });
});

test('voies externes : disponibles seulement une fois débloquées', () => {
  const ctx = { perso: { niveau: 2, caracBase: {}, capacites: [] }, profil: profilD10, voiesExternes: [voieExterne] };
  assert.equal(R.peutPrendre(ctx, 'autre.x', 1, { gratuit: true }).ok, false);
  ctx.perso.capacites = [{ voieId: 'autre.x', rang: 1, source: 'racial' }];
  assert.ok(R.voiesDisponibles(ctx).some((v) => v.id === 'autre.x' && v.externe));
  assert.equal(R.peutPrendre(ctx, 'autre.x', 2).ok, true);
});

test('création : saisie manuelle, 4d6, répartition', () => {
  assert.equal(R.caracsManuelles({ FOR: 15, DEX: 11, CON: 16, INT: 10, SAG: 13, CHA: 10 }).ok, true);
  assert.equal(R.caracsManuelles({ FOR: 22, DEX: 11, CON: 16, INT: 10, SAG: 13 }).erreurs.length, 2);

  const suite = [0.99, 0, 0.5, 0.2]; // 6, 1, 4, 2
  let i = 0;
  const jet = R.lancer4d6(() => suite[i++]);
  assert.deepEqual(jet.des, [6, 1, 4, 2]);
  assert.equal(jet.total, 12);
  for (const t of R.tirage6()) assert.ok(t.total >= 3 && t.total <= 18);

  assert.equal(R.repartitionValide({ FOR: 3, DEX: 0, CON: 2, INT: 0, SAG: 1, CHA: 0 }).ok, true);
  assert.match(R.repartitionValide({ FOR: 3, DEX: 0, CON: 2, INT: 0, SAG: 0, CHA: 0 }).erreurs[0], /actuel : 5/);
  assert.equal(R.repartitionValide({ FOR: 5, DEX: 0, CON: 1, INT: 0, SAG: 0, CHA: 0 }).ok, false);

  const v = R.valeursDepuisRepartition({ FOR: 4, DEX: 0, CON: 2, INT: 0, SAG: 0, CHA: 0 });
  assert.deepEqual(v, { FOR: 18, DEX: 11, CON: 15, INT: 11, SAG: 10, CHA: 10 });
  for (const c of R.CARACS) assert.equal(R.mod(v[c]), { FOR: 4, CON: 2 }[c] ?? 0);
});

test('progression : monter, ajouter une capacité, annuler', () => {
  const p1 = krush().perso;
  const p2 = R.ajouteCapaciteProgression(R.monterNiveau(p1, { deVieJet: 7, note: 'n' }), { voieId: 'p.a', rang: 2 });
  assert.equal(p1.niveau, 1); // pas de mutation
  assert.equal(p2.niveau, 2);
  assert.deepEqual(p2.progression, [{ niveau: 2, deVieJet: 7, capacitesAjoutees: [{ voieId: 'p.a', rang: 2 }], note: 'n' }]);
  assert.equal(R.pointsRestants(p2), 1);
  assert.equal(R.pvMax({ ...krush(), perso: p2 }).total, 10 + 7 + 6 + 3);

  const p3 = R.annulerDernierNiveau(p2);
  assert.equal(p3.niveau, 1);
  assert.equal(p3.capacites.length, 2);
  assert.deepEqual(p3.progression, []);
  assert.deepEqual(R.annulerDernierNiveau(p3), p3);
  for (let k = 0; k < 50; k++) { const d = R.lancerDeVie(8); assert.ok(d >= 1 && d <= 8); }
});
