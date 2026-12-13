// La Régie du MJ — Copyright (C) 2026 Sébastien Guizard — GPL-3.0-or-later
// @ts-check
// ===== Montée de niveau COF1 sur la fiche du panneau =====
//
// Règles (moteur model/cof1.js) : à chaque niveau, jet de Dé de vie et 2 points
// de capacité ; rang 1-2 = 1 point, rang 3-5 = 2 points ; rang ≤ niveau ; les
// rangs se prennent dans l'ordre. Les deux rangs 1 de la création sont gratuits.
//
// La fiche garde ses Voies (nom + rang) et un historique `levels` qui permet
// d'annuler le dernier niveau : { level, hdRoll, picks: [index de Voie…], added: [index…] }.

import { coutCapacite, budgetPoints } from './cof1.js';
import { profilDuPack } from './cof1-pack.js';
import { voieParNom, normVoie } from './cof1-sheet.js';

/** @typedef {import('./cof1-pack.js').Pack} Pack */
/** @typedef {{ name: string, rank: number, caps: string[] }} SheetVoie */
/** @typedef {{ level: number, hdRoll: number, picks: number[], added: number[] }} LevelEntry */
/**
 * @typedef {object} SheetLevel
 * @property {string|null} [profilId]
 * @property {number|null} [level]
 * @property {number|null} [hpRolls]
 * @property {SheetVoie[]} [voies]
 * @property {LevelEntry[]} [levels]
 */

/** Points dépensés par des Voies (les 2 premiers rangs 1 sont gratuits). @param {SheetVoie[]} voies */
export function pointsSpent(voies) {
  let total = 0;
  let rang1 = 0;
  for (const v of voies) {
    for (let r = 1; r <= Math.min(5, v.rank || 0); r++) total += coutCapacite(r);
    if (v.rank >= 1) rang1++;
  }
  return total - Math.min(2, rang1);
}

/** Budget, dépense et reste de points d'une fiche. @param {SheetLevel} sheet */
export function sheetPoints(sheet) {
  const level = Math.max(1, Math.round(sheet.level || 1));
  const budget = budgetPoints(level);
  const spent = pointsSpent(sheet.voies ?? []);
  return { budget, spent, remaining: budget - spent };
}

/**
 * Voies proposables à la montée de niveau : celles de la fiche, puis celles du
 * profil pas encore prises (ajoutées au rang 0).
 * @param {Pack} pack @param {SheetLevel} sheet
 * @returns {SheetVoie[]}
 */
export function candidateVoies(pack, sheet) {
  const own = (sheet.voies ?? []).map((v) => ({ ...v, caps: [...(v.caps ?? [])] }));
  const taken = new Set(own.map((v) => voieParNom(pack, sheet.profilId, v.name)?.id ?? normVoie(v.name)));
  for (const pv of profilDuPack(pack, sheet.profilId)?.voies ?? []) {
    if (taken.has(pv.id)) continue;
    own.push({ name: pv.nom || pv.id, rank: 0, caps: [1, 2, 3, 4, 5].map((r) => pv.capacites.find((c) => c.rang === r)?.nom || '') });
  }
  return own;
}

/**
 * Peut-on prendre le rang suivant de la Voie `index`, après les choix `picks` ?
 * @param {SheetVoie[]} voies Voies candidates (candidateVoies)
 * @param {number} newLevel @param {number} points points disponibles pour ce niveau
 * @param {number[]} picks @param {number} index
 */
export function canPick(voies, newLevel, points, picks, index) {
  const v = voies[index];
  if (!v) return { ok: false, rank: 0, cost: 0, reason: 'Voie inconnue.' };
  const rank = (v.rank || 0) + picks.filter((i) => i === index).length + 1;
  const cost = coutCapacite(rank);
  const used = picksCost(voies, picks);
  if (rank > 5) return { ok: false, rank, cost, reason: 'Voie complète.' };
  if (rank > newLevel) return { ok: false, rank, cost, reason: `Rang ${rank} impossible avant le niveau ${rank}.` };
  if (used + cost > points) return { ok: false, rank, cost, reason: `Points insuffisants (coût ${cost}).` };
  return { ok: true, rank, cost, reason: '' };
}

/** Points consommés par une liste de choix. @param {SheetVoie[]} voies @param {number[]} picks */
export function picksCost(voies, picks) {
  /** @type {Record<number, number>} */
  const seen = {};
  return picks.reduce((s, i) => {
    seen[i] = (seen[i] || 0) + 1;
    return s + coutCapacite((voies[i]?.rank || 0) + seen[i]);
  }, 0);
}

/**
 * Applique une montée de niveau. Renvoie les champs à fusionner dans la fiche.
 * @param {Pack} pack @param {SheetLevel} sheet
 * @param {{ hdRoll: number, picks: number[] }} choice  picks = index dans candidateVoies
 */
export function applyLevelUp(pack, sheet, { hdRoll, picks }) {
  const level = Math.max(1, Math.round(sheet.level || 1)) + 1;
  const voies = candidateVoies(pack, sheet);
  const points = Math.max(0, sheetPoints(sheet).remaining) + 2;
  /** @type {number[]} */
  const ok = [];
  for (const i of picks) {
    if (!canPick(voies, level, points, ok, i).ok) throw new Error(`choix impossible : Voie ${i}`);
    ok.push(i);
  }
  for (const i of ok) voies[i].rank += 1;
  const before = (sheet.voies ?? []).length;
  /** @type {number[]} */
  const added = [];
  const kept = voies.filter((v, i) => i < before || v.rank > 0);
  // index (dans la fiche résultante) des Voies nouvellement ajoutées
  kept.forEach((v, i) => { if (i >= before) added.push(i); });
  const keptIndex = (/** @type {number} */ i) => kept.indexOf(voies[i]);
  return {
    level,
    hpRolls: (sheet.hpRolls || 0) + Math.max(0, Math.round(hdRoll || 0)),
    voies: kept,
    levels: [...(sheet.levels ?? []), { level, hdRoll: Math.max(0, Math.round(hdRoll || 0)), picks: ok.map(keptIndex), added }],
  };
}

/**
 * Annule le dernier niveau enregistré. null s'il n'y a pas d'historique.
 * @param {SheetLevel} sheet
 */
export function undoLevelUp(sheet) {
  const levels = [...(sheet.levels ?? [])];
  const last = levels.pop();
  if (!last) return null;
  const voies = (sheet.voies ?? []).map((v) => ({ ...v, caps: [...(v.caps ?? [])] }));
  for (const i of last.picks) if (voies[i]) voies[i].rank = Math.max(0, voies[i].rank - 1);
  const removed = new Set(last.added.filter((i) => voies[i] && voies[i].rank === 0));
  return {
    level: Math.max(1, (sheet.level || 1) - 1),
    hpRolls: Math.max(0, (sheet.hpRolls || 0) - last.hdRoll) || null,
    voies: voies.filter((_, i) => !removed.has(i)),
    levels,
  };
}
