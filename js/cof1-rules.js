// La Régie du MJ — Copyright (C) 2026 Sébastien Guizard — GPL-3.0-or-later
// ===== Pack de règles COF1 : chargement local =====
//
// Le pack (voir model/cof1-pack.js et tools/cof1-pack.mjs) contient des données
// sous droits : il reste sur cette machine. Il est rangé dans le localStorage,
// et non dans IndexedDB, pour survivre à « Nouvelle campagne » (qui vide la base)
// et ne jamais partir dans une sauvegarde JSON de campagne.

import { validatePack } from './model/cof1-pack.js';

const KEY = 'regie-du-mj/cof1-rules';
let pack = null;

/** Pack chargé, ou null. */
export function getPack() {
  if (pack) return pack;
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (raw && validatePack(raw).ok) pack = raw;
  } catch { /* pack illisible : ignoré */ }
  return pack;
}

/** Résumé affichable du pack chargé. */
export function packSummary(p = getPack()) {
  if (!p) return null;
  const caps = p.profils.reduce((n, x) => n + x.voies.reduce((m, v) => m + v.capacites.length, 0), 0);
  return { races: p.races.length, profils: p.profils.length, capacites: caps, genereLe: p.genereLe || null };
}

/**
 * Lit un fichier JSON de pack. Renvoie { ok, erreurs }.
 * @param {File} file
 */
export async function importPackFile(file) {
  let raw;
  try { raw = JSON.parse(await file.text()); } catch { return { ok: false, erreurs: ['JSON illisible.'] }; }
  const res = validatePack(raw);
  if (!res.ok) return res;
  try {
    localStorage.setItem(KEY, JSON.stringify(raw));
  } catch {
    return { ok: false, erreurs: ['Stockage local plein.'] };
  }
  pack = raw;
  return res;
}

export function removePack() {
  localStorage.removeItem(KEY);
  pack = null;
}
