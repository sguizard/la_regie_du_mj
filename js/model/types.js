// La Régie du MJ — Copyright (C) 2026 Sébastien Guizard — GPL-3.0-or-later
// ===== Modèle de données : types partagés (JSDoc, vérifiés par `tsc --checkJs`) =====
// Aucun code ici : ce fichier ne sert qu'à décrire les objets stockés dans
// IndexedDB, échangés avec la vue joueurs et exportés dans les sauvegardes.
// Ces types sont la base du futur portage en TypeScript.

/** @typedef {{ x: number, y: number }} Point  coordonnées MONDE (px de l'image) */
/** @typedef {{ x: number, y: number, w: number, h: number }} Rect */

/**
 * @typedef {object} Grid
 * @property {number} cellPx
 * @property {number} offsetX
 * @property {number} offsetY
 * @property {boolean} showToPlayers
 * @property {boolean} snap
 * @property {string} [color]
 * @property {number} [opacity]
 * @property {number} [width]
 * @property {number} [subdiv]
 */

/** @typedef {'pj' | 'pnj' | null} TokenType */
/** @typedef {'off' | 'bar' | 'full'} HpShare  ce que la vue joueurs montre des PV */

/**
 * @typedef {object} Token
 * @property {string} id
 * @property {string} label
 * @property {TokenType} [type]
 * @property {number | null} initiative
 * @property {string} color
 * @property {string | null} imageRef      id dans tokenLibrary
 * @property {number} sizeCells
 * @property {boolean} visibleToPlayers
 * @property {number | null} hpMax
 * @property {number | null} hp
 * @property {HpShare} [hpShare]
 * @property {number | null} [def]
 * @property {string | number | null} [atk]  texte libre (« +4 / +6 ») ; nombre dans les anciennes données
 * @property {string | null} [dm]           notation de dés (« 2d6+3 »)
 * @property {string[]} [conditions]
 * @property {string} [sheetId]          fiche PJ liée (js/sheets.js)
 * @property {Point} pos
 */

/**
 * @typedef {object} CombatState
 * @property {boolean} on
 * @property {boolean} showPlayers
 * @property {string | null} turnId
 * @property {number} round
 */

/** @typedef {{ id: string, title: string, body: string }} Note */

/**
 * @typedef {object} Scene
 * @property {string} id
 * @property {'battlemap'} kind
 * @property {string} name
 * @property {string | null} deckId
 * @property {number} order
 * @property {Blob} [imageBlob]
 * @property {Blob} [thumbBlob]
 * @property {Grid | null} [grid]
 * @property {Blob | null} [fogBlob]
 * @property {Token[]} [tokens]
 * @property {CombatState | null} [combat]
 * @property {Rect | null} [playerFrame]
 * @property {Note[]} [notes]
 */

/** @typedef {{ id: string, name: string, order: number }} Deck */

/**
 * @typedef {object} TokenTemplate
 * @property {string} id
 * @property {string} name
 * @property {string} [color]
 * @property {TokenType} [type]
 * @property {number | null} [initiative]
 * @property {number | null} [def]
 * @property {string | number | null} [atk]
 * @property {string | null} [dm]
 * @property {number} [sizeCells]
 * @property {number | null} [hpMax]
 * @property {HpShare} [hpShare]
 * @property {string[]} [conditions]
 * @property {string | null} [imageRef]
 */

export {};
