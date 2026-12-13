// La Régie du MJ — Copyright (C) 2026 Sébastien Guizard — GPL-3.0-or-later
// @ts-check
// ===== Assistant de création COF1 : choix → champs de la fiche =====
//
// Logique pure de l'assistant (js/cof1-wizard.js) : valide chaque étape et
// traduit les choix en champs de la fiche libre (js/sheets.js). Les carac.
// choisies sont les valeurs de BASE ; la fiche reçoit les valeurs FINALES
// (mods raciaux ajoutés), comme sur la feuille papier.

import { normalizeItem, inventoryEntry } from './cof1-items.js';
/** @typedef {import('./cof1-items.js').Categorie} Categorie */
import { CARACS, caracsManuelles } from './cof1.js';
import { raceDuPack, profilDuPack } from './cof1-pack.js';

/** @typedef {import('./cof1-pack.js').Pack} Pack */

/**
 * @typedef {object} WizardChoices
 * @property {string} [name]
 * @property {string} [player]
 * @property {string|null} [raceId]
 * @property {string|null} [raceOption]   choix de la capacité raciale (ex. demi-elfe)
 * @property {string|null} [profilId]
 * @property {Record<string, number>} [caracBase]
 * @property {string[]} [voies]          2 Voies du profil dont on prend le rang 1
 * @property {string|null} [armureId]
 * @property {string|null} [bouclierId]
 */

export const WIZARD_STEPS = ['identite', 'race', 'profil', 'caracs', 'capacites', 'equipement'];

/**
 * Erreurs bloquantes d'une étape (liste vide = on peut passer à la suivante).
 * @param {Pack} pack @param {string} step @param {WizardChoices} c
 * @returns {string[]}
 */
export function stepErrors(pack, step, c) {
  switch (step) {
    case 'identite':
      return c.name?.trim() ? [] : ['Donne un nom au personnage.'];
    case 'race': {
      const race = raceDuPack(pack, c.raceId);
      if (!race) return ['Choisis une race.'];
      const choix = /** @type {any} */ (race).choix;
      if (choix?.options?.length && !choix.options.some((/** @type {any} */ o) => o.id === c.raceOption)) {
        return [`Choisis une option pour « ${choix.libelle || 'la capacité raciale'} ».`];
      }
      return [];
    }
    case 'profil':
      return profilDuPack(pack, c.profilId) ? [] : ['Choisis un profil.'];
    case 'caracs':
      return caracsManuelles(c.caracBase ?? {}).erreurs;
    case 'capacites': {
      const profil = profilDuPack(pack, c.profilId);
      const ids = new Set(profil?.voies.map((v) => v.id));
      const voies = [...new Set(c.voies ?? [])];
      if (voies.length !== 2) return ['Choisis exactement 2 Voies (leur capacité de rang 1).'];
      return voies.every((v) => ids.has(v)) ? [] : ['Une Voie choisie n\'appartient pas au profil.'];
    }
    default:
      return [];
  }
}

/** Libellé lisible de la capacité raciale retenue. @param {any} race @param {string|null|undefined} option */
function capaciteRaciale(race, option) {
  const cap = race?.capaciteRaciale;
  if (!cap?.nom) return '';
  const opt = race.choix?.options?.find((/** @type {any} */ o) => o.id === option);
  return opt ? `${cap.nom} : ${opt.libelle || opt.id}` : cap.nom;
}

/**
 * Champs de fiche produits par l'assistant (à fusionner dans une fiche vierge).
 * @param {Pack} pack @param {WizardChoices} c
 */
export function sheetFromWizard(pack, c) {
  const race = raceDuPack(pack, c.raceId);
  const profil = profilDuPack(pack, c.profilId);
  if (!race || !profil) throw new Error('race ou profil absent du pack');
  /** @type {Record<string, number>} */
  const chars = {};
  for (const k of CARACS) chars[k] = (c.caracBase?.[k] ?? 10) + (race.mods?.[k] ?? 0);

  const voies = (c.voies ?? []).map((id) => profil.voies.find((v) => v.id === id)).filter(Boolean).map((v) => {
    const voie = /** @type {import('./cof1.js').Voie} */ (v);
    const caps = [1, 2, 3, 4, 5].map((r) => voie.capacites.find((x) => x.rang === r)?.nom || '');
    return { name: voie.nom || voie.id, rank: 1, caps };
  });

  const armure = /** @type {any[]} */ (pack.equipement?.armures ?? []).find((a) => a.id === c.armureId);
  const bouclier = /** @type {any[]} */ (pack.equipement?.boucliers ?? []).find((b) => b.id === c.bouclierId);
  const depart = /** @type {any} */ (profil).equipementDepart;
  const raciale = capaciteRaciale(race, c.raceOption);

  return {
    edition: 'cof1',
    name: (c.name || '').trim(),
    player: (c.player || '').trim(),
    raceId: race.id, people: race.nom || race.id,
    profilId: profil.id, profile: profil.nom || profil.id,
    level: 1,
    chars,
    voies,
    // armure et bouclier choisis : dans l'inventaire, équipés
    items: /** @type {[any, Categorie][]} */ ([[armure, 'armure'], [bouclier, 'bouclier']])
      .filter(([x]) => x)
      .map(([x, categorie], i) => {
        const item = /** @type {import('./cof1-items.js').Item} */ (normalizeItem({ ...x, categorie }));
        return { ...inventoryEntry(item, `it-wiz-${Date.now().toString(36)}-${i}`), equipe: true };
      }),
    equipment: (Array.isArray(depart) ? depart : []).join('\n'),
    notes: raciale ? `Capacité raciale — ${raciale}` : '',
  };
}
