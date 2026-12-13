// La Régie du MJ — Copyright (C) 2026 Sébastien Guizard — GPL-3.0-or-later
// ===== Tokens : création, PV, ATK / DM, tri, déplacements (logique pure) =====
// @ts-check

import { byLabel } from './combat.js';

/** @typedef {import('./types.js').Token} Token */
/** @typedef {import('./types.js').Point} Point */

/**
 * Nouveau token à `pos`. `overrides` : champs pré-remplis (depuis un modèle) ;
 * `id` et `pos` ne peuvent pas être écrasés. PV max absents ou nuls = pas de PV.
 * @param {Point} pos @param {Partial<Token>} overrides @param {() => string} makeId
 * @returns {Token}
 */
export function newToken(pos, overrides, makeId) {
  /** @type {Token} */
  const t = {
    label: '',
    type: null,
    initiative: null,
    color: '#c0392b',
    imageRef: null,
    sizeCells: 1,
    visibleToPlayers: true,
    hpMax: null,
    hp: null,
    hpShare: 'off',
    ...overrides,
    id: makeId(),
    pos: { x: pos.x, y: pos.y },
  };
  if (t.hpMax != null && t.hpMax > 0) { if (t.hp == null) t.hp = t.hpMax; } else { t.hpMax = null; t.hp = null; }
  if (Array.isArray(t.conditions) && !t.conditions.length) delete t.conditions;
  return t;
}

/** PV bornés à 0 et arrondis. Sans PV max, rien ne change. Renvoie true si appliqué.
 *  @param {Token} t @param {number | null | undefined} value */
export function setHp(t, value) {
  if (!(t.hpMax != null && t.hpMax > 0)) return false;
  t.hp = Math.max(0, Math.round(value || 0));
  return true;
}

/** Notation de dés attendue pour les dégâts : « 2d6 », « 1d8 + 3 », « 1d10-1 ». */
export const DM_RE = /^\s*\d*\s*d\s*\d+\s*(?:[+-]\s*\d+\s*)?$/i;

/** Vrai si la saisie est vide ou suit la notation de dés. @param {string} v */
export function isDmLike(v) {
  const s = v.trim();
  return s === '' || DM_RE.test(s);
}

/** Bonus d'attaque signé, comme sur une fiche. Moins = tiret ASCII (se retape tel quel).
 *  @param {number | null | undefined} v */
export function fmtAtk(v) {
  return v == null ? '' : (v >= 0 ? '+' : '-') + Math.abs(v);
}

/** ATK à afficher : texte libre, ou nombre (anciennes données) signé au vol.
 *  @param {string | number | null | undefined} v */
export function atkText(v) {
  return typeof v === 'number' ? fmtAtk(v) : (v ?? '');
}

/**
 * Copie triée pour la liste des tokens (n'altère pas l'ordre de rendu).
 * 'init' : initiative décroissante (sans init en dernier) ; 'type' : PJ, PNJ, autres.
 * @param {Token[]} tokens @param {'init' | 'type'} mode
 */
export function sortTokens(tokens, mode) {
  const arr = [...tokens];
  if (mode === 'type') {
    const rank = (/** @type {Token} */ t) => (t.type === 'pj' ? 0 : t.type === 'pnj' ? 1 : 2);
    arr.sort((a, b) => rank(a) - rank(b) || byLabel(a, b));
  } else {
    arr.sort((a, b) => (b.initiative ?? -Infinity) - (a.initiative ?? -Infinity) || byLabel(a, b));
  }
  return arr;
}

/** @typedef {{ id: string, x: number, y: number }} TokenMove */

/** Positions des tokens `ids` : charge utile légère pour la synchro pendant un glisser.
 *  @param {Token[]} tokens @param {Iterable<string>} ids @returns {TokenMove[]} */
export function tokenMoves(tokens, ids) {
  const want = new Set(ids);
  const out = [];
  for (const t of tokens) if (want.has(t.id)) out.push({ id: t.id, x: t.pos.x, y: t.pos.y });
  return out;
}

/** Applique des déplacements reçus. Les ids inconnus sont ignorés.
 *  @param {Token[]} tokens @param {TokenMove[]} moves @returns {number} nombre appliqué */
export function applyTokenMoves(tokens, moves) {
  const byId = new Map(tokens.map((t) => [t.id, t]));
  let n = 0;
  for (const m of moves) {
    const t = byId.get(m.id);
    if (t) { t.pos = { x: m.x, y: m.y }; n++; }
  }
  return n;
}

/**
 * Retire les tokens `ids` ; renvoie [restants, retirés] (copies des retirés,
 * pour l'annulation).
 * @param {Token[]} tokens @param {Iterable<string>} ids @returns {[Token[], Token[]]}
 */
export function removeTokens(tokens, ids) {
  const set = new Set(ids);
  /** @type {Token[]} */ const kept = [];
  /** @type {Token[]} */ const removed = [];
  for (const t of tokens) (set.has(t.id) ? removed : kept).push(t);
  return [kept, removed.map((t) => structuredClone(t))];
}

/** Remet des tokens supprimés (sauf ceux dont l'id existe déjà). Renvoie les ids remis.
 *  @param {Token[]} tokens modifié en place @param {Token[]} removed */
export function restoreTokens(tokens, removed) {
  const have = new Set(tokens.map((t) => t.id));
  const ids = [];
  for (const t of removed) {
    if (have.has(t.id)) continue;
    tokens.push(structuredClone(t));
    ids.push(t.id);
  }
  return ids;
}
