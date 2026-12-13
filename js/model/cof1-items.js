// La Régie du MJ — Copyright (C) 2026 Sébastien Guizard — GPL-3.0-or-later
// @ts-check
// ===== Objets et inventaire COF1 =====
//
// Catalogue = objets du pack de règles local (armes, armures, boucliers de
// `pack.equipement`, matériel et montures de `pack.objets`, prix compris)
// + objets créés par l'utilisateur (gardés dans l'app, voir js/cof1-items-store.js).
// Aucune donnée du livre ici.
//
// Inventaire d'une fiche : `sheet.items` = lignes autonomes (copie des
// caractéristiques de l'objet), pour que la fiche reste lisible sans le pack :
//   { uid, itemId, nom, categorie, qte, equipe, prix?, des?, carac?, portee?,
//     def?, critMin?, deuxMains?, note? }
// Une arme, une armure ou un bouclier « équipé » alimente le calcul de la fiche.

/** @typedef {'arme'|'armure'|'bouclier'|'materiel'|'monture'|'autre'} Categorie */
/**
 * @typedef {object} Item
 * @property {string} id
 * @property {string} nom
 * @property {Categorie} categorie
 * @property {string} [prix]
 * @property {string} [des]        arme : dé de DM (« 1d8 »)
 * @property {'FOR'|'DEX'} [carac] arme : FOR au contact, DEX à distance
 * @property {string|null} [portee]
 * @property {number} [def]        armure / bouclier : bonus de DEF
 * @property {number} [critMin]
 * @property {boolean} [deuxMains]
 * @property {string} [note]
 * @property {boolean} [custom]    créé par l'utilisateur
 */
/** @typedef {Omit<Item, 'id'|'custom'> & { uid: string, itemId: string|null, qte: number, equipe: boolean }} InventoryEntry */

/** @type {Categorie[]} */
export const CATEGORIES = ['arme', 'armure', 'bouclier', 'materiel', 'monture', 'autre'];
export const EQUIPABLE = ['arme', 'armure', 'bouclier'];

/** @param {any} v */
const str = (v) => (typeof v === 'string' ? v.trim() : '');
/** @param {any} v */
const int = (v) => (Number.isFinite(+v) && v !== '' && v != null ? Math.round(+v) : undefined);

/**
 * Nettoie un objet (création par l'utilisateur, import). null si invalide.
 * @param {any} raw
 * @returns {Item|null}
 */
export function normalizeItem(raw) {
  const nom = str(raw?.nom);
  const id = str(raw?.id);
  if (!nom || !id) return null;
  const categorie = CATEGORIES.includes(raw.categorie) ? raw.categorie : 'autre';
  /** @type {Item} */
  const it = { id, nom, categorie };
  if (str(raw.prix)) it.prix = str(raw.prix);
  if (str(raw.note)) it.note = str(raw.note);
  if (categorie === 'arme') {
    it.des = str(raw.des) || '1d4';
    it.carac = raw.carac === 'DEX' ? 'DEX' : 'FOR';
    if (str(raw.portee)) it.portee = str(raw.portee);
    const crit = int(raw.critMin);
    if (crit && crit >= 2 && crit <= 20 && crit !== 20) it.critMin = crit;
    if (raw.deuxMains) it.deuxMains = true;
  }
  if (categorie === 'armure' || categorie === 'bouclier') it.def = Math.max(0, int(raw.def) ?? 0);
  if (raw.custom) it.custom = true;
  return it;
}

/**
 * Catalogue complet : pack (équipement + objets), puis objets de l'utilisateur.
 * @param {any} pack @param {Item[]} [custom]
 * @returns {Item[]}
 */
export function buildCatalog(pack, custom = []) {
  /** @type {Item[]} */
  const out = [];
  const eq = pack?.equipement ?? {};
  for (const a of eq.armes ?? []) out.push(/** @type {Item} */ (normalizeItem({ ...a, categorie: 'arme', note: a.note })));
  for (const a of eq.armures ?? []) out.push(/** @type {Item} */ (normalizeItem({ ...a, categorie: 'armure' })));
  for (const b of eq.boucliers ?? []) out.push(/** @type {Item} */ (normalizeItem({ ...b, categorie: 'bouclier' })));
  for (const o of pack?.objets ?? []) out.push(/** @type {Item} */ (normalizeItem(o)));
  for (const c of custom) {
    const it = normalizeItem({ ...c, custom: true });
    if (it) out.push(it);
  }
  return out.filter(Boolean);
}

/**
 * Filtre le catalogue : texte (nom, note), catégorie.
 * @param {Item[]} items @param {{ q?: string, categorie?: string }} f
 */
export function filterCatalog(items, { q = '', categorie = '' } = {}) {
  const norm = (/** @type {string} */ s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const nq = norm(q.trim());
  return items.filter((it) => (!categorie || it.categorie === categorie)
    && (!nq || norm(`${it.nom} ${it.note || ''}`).includes(nq)));
}

/**
 * Ligne d'inventaire à partir d'un objet du catalogue.
 * @param {Item} item @param {string} uid @param {number} [qte]
 * @returns {InventoryEntry}
 */
export function inventoryEntry(item, uid, qte = 1) {
  const { id, custom, ...rest } = item;
  return { ...rest, uid, itemId: id, qte: Math.max(1, Math.round(qte)), equipe: false };
}

/**
 * Bonus de DEF de l'armure et du bouclier équipés (le meilleur de chaque),
 * null s'il n'y en a pas.
 * @param {InventoryEntry[]|undefined} items
 */
export function equippedDefense(items) {
  /** @param {string} cat */
  const best = (cat) => {
    const defs = (items ?? []).filter((i) => i.equipe && i.categorie === cat).map((i) => i.def ?? 0);
    return defs.length ? Math.max(...defs) : null;
  };
  return { armure: best('armure'), bouclier: best('bouclier') };
}

/** Armes équipées. @param {InventoryEntry[]|undefined} items */
export const equippedWeapons = (items) => (items ?? []).filter((i) => i.equipe && i.categorie === 'arme');
