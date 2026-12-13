// La Régie du MJ — Copyright (C) 2026 Sébastien Guizard — GPL-3.0-or-later
// @ts-check
// ===== Fiche COF1 → moteur de règles : calcul des valeurs de combat =====
//
// Relie la fiche « libre » du panneau (js/sheets.js) au moteur (model/cof1.js)
// et au pack de règles (model/cof1-pack.js), sans changer le modèle de la fiche :
//   - les carac. saisies sont les valeurs FINALES (comme sur la feuille papier) :
//     les mods raciaux ne sont donc pas réappliqués ; les autres effets de race
//     (ex. +1 DEF) le sont ;
//   - les Voies de la fiche sont reconnues par leur nom (« Voie du combat » ou
//     « combat », sans tenir compte des accents ni de la casse) ; leur rang
//     donne les capacités possédées, donc leurs effets (Init., PV, DEF…).

import * as R from './cof1.js';
import { contextePour, profilDuPack } from './cof1-pack.js';
import { equippedDefense, equippedWeapons } from './cof1-items.js';

/** @typedef {import('./cof1-pack.js').Pack} Pack */
/** @typedef {import('./cof1.js').Voie} Voie */

/**
 * Champs de la fiche lus ici (voir blankSheet dans js/sheets.js).
 * @typedef {object} SheetCof1
 * @property {string|null} [raceId]
 * @property {string|null} [profilId]
 * @property {number|null} [level]
 * @property {Record<string, number|null>} [chars]
 * @property {{ name: string, rank: number }[]} [voies]
 * @property {number|null} [armorDef]    bonus de DEF de l'armure
 * @property {number|null} [shieldDef]   bonus de DEF du bouclier
 * @property {number|null} [defMisc]     autres bonus de DEF
 * @property {number|null} [hpRolls]     total des jets de Dé de vie des niveaux 2 et plus
 * @property {import('./cof1-items.js').InventoryEntry[]} [items]  inventaire (armure / bouclier / armes équipés)
 */

/** « Voie du Maître d'armes » → « maitre d'armes ». @param {string} s */
export function normVoie(s) {
  return (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[’`]/g, "'").replace(/\s+/g, ' ').trim()
    .replace(/^voie (du |de la |de l'|des |de |d')/, '').trim();
}

/**
 * Voie du pack correspondant à un nom saisi : d'abord celles du profil, puis
 * celles des autres profils (Voies externes).
 * @param {Pack} pack @param {string|null|undefined} profilId @param {string} name
 * @returns {Voie|null}
 */
export function voieParNom(pack, profilId, name) {
  const n = normVoie(name);
  if (!n) return null;
  const profil = profilDuPack(pack, profilId);
  const voies = [...(profil?.voies ?? []), ...pack.profils.filter((p) => p !== profil).flatMap((p) => p.voies)];
  return voies.find((v) => normVoie(v.nom || '') === n) ?? null;
}

const signed = (/** @type {number} */ v) => (v >= 0 ? '+' : '') + v;

/**
 * Calcule Init., DEF, PV max et attaques d'une fiche COF1.
 * Renvoie null si la race ou le profil manquent au pack.
 * @param {Pack} pack @param {SheetCof1} sheet
 */
export function computeSheet(pack, sheet) {
  if (!sheet.raceId || !sheet.profilId) return null;
  const niveau = Math.max(1, Math.round(sheet.level || 1));
  /** @type {import('./cof1.js').CapacitePrise[]} */
  const capacites = [];
  /** @type {string[]} */
  const voiesInconnues = [];
  const profil = profilDuPack(pack, sheet.profilId);
  for (const v of sheet.voies ?? []) {
    if (!v.name?.trim() || !(v.rank > 0)) continue;
    const voie = voieParNom(pack, sheet.profilId, v.name);
    if (!voie) { voiesInconnues.push(v.name.trim()); continue; }
    const externe = !profil?.voies.some((x) => x.id === voie.id);
    for (let r = 1; r <= Math.min(5, v.rank); r++) {
      capacites.push({ voieId: voie.id, rang: r, source: externe ? 'externe' : 'progression' });
    }
  }
  /** @type {Partial<import('./cof1.js').Caracs>} */
  const caracBase = {};
  for (const c of R.CARACS) {
    const x = sheet.chars?.[c];
    if (x != null && Number.isFinite(+x)) caracBase[c] = +x;
  }
  // armure / bouclier équipés dans l'inventaire : prioritaires sur la saisie
  const eqDef = equippedDefense(sheet.items);
  const perso = {
    raceId: sheet.raceId, profilId: sheet.profilId, niveau, caracBase, capacites,
    armure: { defBonus: eqDef.armure ?? sheet.armorDef ?? 0 },
    bouclier: { defBonus: eqDef.bouclier ?? sheet.shieldDef ?? 0 },
    defDivers: sheet.defMisc ?? 0,
    // jets des niveaux 2+ : un seul total saisi, rangé sur le niveau 2
    progression: niveau > 1 && sheet.hpRolls ? [{ niveau: 2, deVieJet: sheet.hpRolls, capacitesAjoutees: [] }] : [],
  };
  const ctx = contextePour(pack, perso);
  if (!ctx.race || !ctx.profil) return null;
  ctx.race = { ...ctx.race, mods: {} }; // carac. saisies = valeurs finales

  const pv = R.pvMax(ctx);
  const def = R.defense(ctx);
  const magie = R.attaqueMagique(ctx);
  const manquantes = R.CARACS.filter((c) => caracBase[c] == null);
  return {
    values: {
      init: R.initiative(ctx),
      def: def.total,
      hpMax: pv.total,
      atkContact: signed(R.attaqueContact(ctx)),
      atkDistance: signed(R.attaqueDistance(ctx)),
      atkMagic: magie == null ? '' : signed(magie),
    },
    detail: { pv, def, deVie: ctx.profil.deVie, caracMagie: ctx.profil.caracMagie ?? null },
    voiesInconnues,
    armes: equippedWeapons(sheet.items).map((w) => ({
      uid: w.uid, nom: w.nom, ...R.scoreArme(ctx, { des: w.des || '1d4', carac: w.carac === 'DEX' ? 'DEX' : 'FOR' }),
      critMin: w.critMin ?? 20, portee: w.portee ?? null,
    })),
    defDepuisInventaire: { armure: eqDef.armure != null, bouclier: eqDef.bouclier != null },
    caracsManquantes: manquantes,
    jetsManquants: niveau > 1 && !sheet.hpRolls,
  };
}
