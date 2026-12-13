// La Régie du MJ — Copyright (C) 2026 Sébastien Guizard — GPL-3.0-or-later
// ===== Régie : état partagé entre les modules =====
// Les variables globales de l'ancien gm.js que plusieurs modules lisent ou
// réassignent vivent ici, dans un seul objet : un module importé ne peut pas
// réassigner une variable d'un autre module, mais il peut modifier S.x.
// @ts-check

/** @typedef {import('../model/types.js').Scene} Scene */
/** @typedef {import('../model/types.js').Deck} Deck */
/** @typedef {import('../model/types.js').TokenTemplate} TokenTemplate */
/** @typedef {{ id: string, name: string, imageBlob: Blob, thumbBlob?: Blob }} LibraryImage */
/** @typedef {'move' | 'reveal' | 'hide' | 'token' | 'grid' | 'ruler' | 'frame'} Tool */

export const S = {
  // initialisés par initGM() avant tout autre usage
  stage: /** @type {import('../stage.js').Stage} */ (/** @type {unknown} */ (null)),
  bus: /** @type {import('../sync.js').Bus} */ (/** @type {unknown} */ (null)),
  decks: /** @type {Deck[]} */ ([]),
  scenes: /** @type {Scene[]} */ ([]),
  tokenLib: /** @type {LibraryImage[]} */ ([]),
  templates: /** @type {TokenTemplate[]} */ ([]),
  selectedId: /** @type {string | null} */ (null), // scène ouverte dans l'éditeur (= ancre de la plage Maj)
  sceneSel: /** @type {Set<string>} */ (new Set()), // sélection multiple dans la barre latérale
  presentingId: /** @type {string | null} */ (null), // scène poussée aux joueurs
  tool: /** @type {Tool} */ ('move'),
  brushPx: 90, // diamètre en px écran
  calibrating: false,
  playerWin: /** @type {Window | null} */ (null),
  blackout: false, // scène masquée aux joueurs (écran noir)
  tlSort: /** @type {'init' | 'type'} */ ('init'), // 'init' | 'type' — tri de la liste des tokens
  _lastHello: 0,
  _pillOn: false,
  notesPos: /** @type {{ left: number, top: number, width?: number, height?: number } | null} */ (null),
  editingTpl: /** @type {TokenTemplate | null} */ (null),
  spaceHeld: false,
};
