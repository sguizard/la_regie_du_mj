// La Régie du MJ — Copyright (C) 2026 Sébastien Guizard — GPL-3.0-or-later
// ===== Suivi d'initiative : logique pure (sans DOM), partagée régie / joueurs =====
// @ts-check

/** @typedef {import('./types.js').Token} Token */
/** @typedef {import('./types.js').CombatState} CombatState */

/** Tri par nom « naturel » (Gobelin 2 avant Gobelin 10) ; sans nom = en dernier. */
export function byLabel(/** @type {Token} */ a, /** @type {Token} */ b) {
  return (a.label || '￿').localeCompare(b.label || '￿', 'fr', { numeric: true });
}

/** @returns {CombatState} */
export function newCombatState() {
  return { on: false, showPlayers: false, turnId: null, round: 1 };
}

/** Tokens ayant une initiative, triés (init décroissante, puis nom).
 *  @param {Token[]} tokens @returns {Token[]} */
export function combatants(tokens) {
  return tokens
    .filter((t) => t.initiative != null)
    .sort((a, b) => (/** @type {number} */ (b.initiative) - /** @type {number} */ (a.initiative)) || byLabel(a, b));
}

/** Hors de combat : des PV max définis et des PV à 0. @param {Token} t */
export function isDowned(t) {
  return t.hpMax != null && t.hpMax > 0 && (t.hp ?? t.hpMax) <= 0;
}

/**
 * Avance (dir = 1) ou recule (dir = -1) d'un tour. Passer le dernier combattant
 * ouvre un nouveau round ; revenir avant le premier le referme (jamais sous 1).
 * Modifie `cs` en place et le renvoie.
 * @param {CombatState} cs @param {Token[]} list combattants triés @param {1 | -1} dir
 */
export function advanceTurn(cs, list, dir) {
  if (!list.length) return cs;
  let idx = list.findIndex((t) => t.id === cs.turnId);
  if (idx < 0) {
    idx = 0;
  } else {
    idx += dir;
    if (idx >= list.length) { idx = 0; cs.round = (cs.round || 1) + 1; }
    else if (idx < 0) { idx = list.length - 1; cs.round = Math.max(1, (cs.round || 1) - 1); }
  }
  cs.turnId = list[idx].id;
  return cs;
}

/**
 * Après un changement de tokens : le tour courant doit désigner un combattant
 * existant (le premier sinon, ou personne s'il n'y en a plus).
 * @param {CombatState} cs @param {Token[]} list @returns {boolean} true si le tour a changé
 */
export function revalidateTurn(cs, list) {
  const before = cs.turnId;
  if (!list.length) cs.turnId = null;
  else if (!list.some((t) => t.id === before)) cs.turnId = list[0].id;
  return cs.turnId !== before;
}

/** Charge utile du message 'initiative' envoyé à la vue joueurs.
 *  @param {CombatState | null | undefined} cs */
export function initiativePayload(cs) {
  return {
    on: !!(cs && cs.on && cs.showPlayers),
    turnId: cs?.turnId ?? null,
    round: cs?.round ?? 1,
  };
}
