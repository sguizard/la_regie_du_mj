// La Régie du MJ — Copyright (C) 2026 Sébastien Guizard — GPL-3.0-or-later
// ===== Cartes (scènes) et decks : logique pure =====
// @ts-check

/** @typedef {import('./types.js').Scene} Scene */
/** @typedef {import('./types.js').Deck} Deck */

/** @param {{ deckId?: string | null }} s */
const deckOf = (s) => s.deckId ?? null;

/** Cartes d'un deck (null = « Sans deck »), filtrées par une recherche sur le nom.
 *  @param {Scene[]} scenes @param {string | null} deckId @param {string} [query] */
export function scenesOfDeck(scenes, deckId, query = '') {
  const q = query.trim().toLowerCase();
  const list = scenes.filter((s) => deckOf(s) === deckId);
  return q ? list.filter((s) => s.name.toLowerCase().includes(q)) : list;
}

/** Ordre à plat des cartes telles qu'affichées : « Sans deck » puis chaque deck.
 *  @param {Scene[]} scenes @param {Deck[]} decks @param {string} [query] */
export function visibleSceneOrder(scenes, decks, query = '') {
  return [null, ...decks.map((d) => d.id)].flatMap((id) => scenesOfDeck(scenes, id, query));
}

/** Prochain `order` libre dans un deck. @param {Scene[]} scenes @param {string | null} deckId */
export function nextSceneOrder(scenes, deckId) {
  return scenes.filter((x) => deckOf(x) === deckId)
    .reduce((m, x) => Math.max(m, x.order ?? 0), 0) + 1;
}

/**
 * Copie indépendante d'une carte (tokens, grille, combat, notes et cadre joueurs
 * clonés ; les images sont partagées, ce sont des Blob immuables).
 * @param {Scene} s @param {{ id: string, name: string, order: number }} fields
 * @returns {Scene}
 */
export function copyScene(s, { id, name, order }) {
  return {
    id,
    kind: s.kind || 'battlemap',
    name,
    deckId: deckOf(s),
    order,
    grid: structuredClone(s.grid ?? null),
    tokens: structuredClone(s.tokens ?? []),
    combat: structuredClone(s.combat ?? null),
    playerFrame: structuredClone(s.playerFrame ?? null),
    notes: structuredClone(s.notes ?? []),
    imageBlob: s.imageBlob,
    thumbBlob: s.thumbBlob,
    fogBlob: s.fogBlob ?? null,
  };
}
