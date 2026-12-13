// La Régie du MJ — Copyright (C) 2026 Sébastien Guizard — GPL-3.0-or-later
// @ts-check
// ===== Pack de règles COF1 : format, validation, accès =====
//
// Le pack est un JSON produit sur la machine de l'utilisateur par
// `tools/cof1-pack.mjs` à partir de ses propres données. Il n'est jamais versionné
// dans ce dépôt (texte sous droits Black Book Éditions). La régie le garde en local.
//
// Forme :
//   { format: 'regie-du-mj/cof1-rules', version: 1, genereLe,
//     races:   [Race],                  // voir model/cof1.js
//     profils: [Profil & { voiesVariantes?: [{ remplace, voie }] }],
//     dieux:   [{ id, nom, domaine, arme, pouvoir: { source, rang, rangEffectif? } }],
//     equipement: { armes: [], armures: [], boucliers: [] },  (+ prix optionnel)
//     objets?: [{ id, nom, categorie, prix, note }] }        matériel, montures…

import { CARACS } from './cof1.js';

/** @typedef {import('./cof1.js').Race} Race */
/** @typedef {import('./cof1.js').Profil} Profil */
/** @typedef {import('./cof1.js').Voie} Voie */
/** @typedef {import('./cof1.js').Ctx} Ctx */
/** @typedef {import('./cof1.js').Perso} Perso */
/** @typedef {Profil & { voiesVariantes?: { remplace: string, voie: Voie }[] }} ProfilPack */
/** @typedef {{ id: string, nom?: string, domaine?: string, arme?: string, pouvoir: { source: string, rang: number, rangEffectif?: number } }} Dieu */
/**
 * @typedef {object} Pack
 * @property {string} format
 * @property {number} version
 * @property {string} [genereLe]
 * @property {Race[]} races
 * @property {ProfilPack[]} profils
 * @property {Dieu[]} [dieux]
 * @property {{ armes?: object[], armures?: object[], boucliers?: object[] }} [equipement]
 * @property {object[]} [objets]  matériel, montures… (optionnel, voir model/cof1-items.js)
 */

export const PACK_FORMAT = 'regie-du-mj/cof1-rules';
export const PACK_VERSION = 1;

const DES_DE_VIE = [4, 6, 8, 10, 12];
const TYPES_EFFETS = ['initiative', 'pv', 'def', 'caracValeur', 'attaqueContact', 'attaqueDistance', 'attaqueMagique'];

/** @param {any} x */
const isObj = (x) => x != null && typeof x === 'object' && !Array.isArray(x);

/**
 * Vérifie la structure d'un pack (lu d'un fichier). Ne modifie rien.
 * @param {any} raw
 * @returns {{ ok: boolean, erreurs: string[] }}
 */
export function validatePack(raw) {
  /** @type {string[]} */
  const e = [];
  if (!isObj(raw)) return { ok: false, erreurs: ['Le fichier ne contient pas un objet JSON.'] };
  if (raw.format !== PACK_FORMAT) e.push(`Format inattendu (« ${raw.format} »), attendu « ${PACK_FORMAT} ».`);
  if (raw.version !== PACK_VERSION) e.push(`Version ${raw.version} non prise en charge (attendu ${PACK_VERSION}).`);
  if (!Array.isArray(raw.races) || !raw.races.length) e.push('Aucune race.');
  if (!Array.isArray(raw.profils) || !raw.profils.length) e.push('Aucun profil.');
  if (e.length) return { ok: false, erreurs: e };

  /** @param {any} x @param {string} ou */
  const effets = (x, ou) => {
    if (x == null) return;
    if (!Array.isArray(x)) { e.push(`${ou} : effets doit être une liste.`); return; }
    for (const ef of x) if (!TYPES_EFFETS.includes(ef?.type)) e.push(`${ou} : type d'effet inconnu « ${ef?.type} ».`);
  };
  /** @param {any} v @param {string} ou */
  const voie = (v, ou) => {
    if (typeof v?.id !== 'string' || !v.id) { e.push(`${ou} : Voie sans id.`); return; }
    if (!Array.isArray(v.capacites)) { e.push(`Voie ${v.id} : capacites manquantes.`); return; }
    for (const c of v.capacites) {
      if (!Number.isInteger(c?.rang) || c.rang < 1 || c.rang > 5) e.push(`Voie ${v.id} : rang invalide.`);
      effets(c?.effets, `Voie ${v.id} rang ${c?.rang}`);
    }
  };

  const ids = new Set();
  for (const r of raw.races) {
    if (typeof r?.id !== 'string' || !r.id) { e.push('Race sans id.'); continue; }
    if (ids.has(`r:${r.id}`)) e.push(`Race en double : ${r.id}.`);
    ids.add(`r:${r.id}`);
    for (const [k, m] of Object.entries(r.mods ?? {})) {
      if (!CARACS.includes(/** @type {any} */ (k)) || !Number.isInteger(m)) e.push(`Race ${r.id} : mod invalide ${k}.`);
    }
    effets(r.capaciteRaciale?.effets, `Race ${r.id}`);
  }
  for (const p of raw.profils) {
    if (typeof p?.id !== 'string' || !p.id) { e.push('Profil sans id.'); continue; }
    if (ids.has(`p:${p.id}`)) e.push(`Profil en double : ${p.id}.`);
    ids.add(`p:${p.id}`);
    if (!DES_DE_VIE.includes(p.deVie)) e.push(`Profil ${p.id} : Dé de vie invalide (${p.deVie}).`);
    if (p.caracMagie != null && !CARACS.includes(p.caracMagie)) e.push(`Profil ${p.id} : carac. de magie invalide.`);
    if (!Array.isArray(p.voies)) { e.push(`Profil ${p.id} : voies manquantes.`); continue; }
    for (const v of p.voies) voie(v, `Profil ${p.id}`);
    for (const vv of p.voiesVariantes ?? []) voie(vv?.voie, `Profil ${p.id} (variante)`);
  }
  if (raw.objets != null) {
    if (!Array.isArray(raw.objets)) e.push('objets doit être une liste.');
    else for (const o of raw.objets) if (typeof o?.id !== 'string' || typeof o?.nom !== 'string') e.push('Objet sans id ou sans nom.');
  }
  return { ok: e.length === 0, erreurs: e };
}

/** @param {Pack} pack @param {string|null|undefined} id */
export const raceDuPack = (pack, id) => pack.races.find((r) => r.id === id) ?? null;
/** @param {Pack} pack @param {string|null|undefined} id */
export const profilDuPack = (pack, id) => pack.profils.find((p) => p.id === id) ?? null;

/** Une Voie, quel que soit son profil (variantes comprises). @param {Pack} pack @param {string} voieId */
export function voieDuPack(pack, voieId) {
  for (const p of pack.profils) {
    const v = p.voies.find((x) => x.id === voieId) ?? p.voiesVariantes?.find((x) => x.voie.id === voieId)?.voie;
    if (v) return v;
  }
  return null;
}

/**
 * Voies effectives d'un profil : applique les variantes choisies par le joueur
 * (ex. rôdeur : `variantes = ['rodeur.montreur-ours']`).
 * @param {ProfilPack|null} profil @param {string[]} [variantes]
 * @returns {Voie[]}
 */
export function voiesEffectives(profil, variantes = []) {
  let out = profil?.voies ?? [];
  for (const { remplace, voie } of profil?.voiesVariantes ?? []) {
    if (variantes.includes(voie.id)) out = out.map((v) => (v.id === remplace ? voie : v));
  }
  return out;
}

/**
 * Contexte de calcul du moteur pour un personnage : race et profil du pack,
 * Voies externes (autres profils) disponibles au déblocage.
 * @param {Pack} pack
 * @param {Perso & { raceId?: string|null, profilId?: string|null, variantes?: string[] }} perso
 * @returns {Ctx}
 */
export function contextePour(pack, perso) {
  const p = profilDuPack(pack, perso.profilId);
  const profil = p ? { ...p, voies: voiesEffectives(p, perso.variantes) } : null;
  const propres = new Set(profil?.voies.map((v) => v.id));
  const voiesExternes = pack.profils.filter((x) => x.id !== perso.profilId)
    .flatMap((x) => x.voies).filter((v) => !propres.has(v.id));
  return { perso, race: raceDuPack(pack, perso.raceId), profil, voiesExternes };
}
