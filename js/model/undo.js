// La Régie du MJ — Copyright (C) 2026 Sébastien Guizard — GPL-3.0-or-later
// ===== Timeline d'annulation (Ctrl+Z) de la régie =====
// @ts-check
// Une seule pile pour les coups de pinceau de brouillard et les suppressions de
// tokens. Les pixels du brouillard vivent dans le FogMask ; ici on ne garde que
// l'ordre des actions.

/** @typedef {import('./types.js').Token} Token */
/** @typedef {{ kind: 'fog' } | { kind: 'del', tokens: Token[] }} UndoEntry */

export class UndoTimeline {
  constructor(max = 12) {
    this.max = max;
    /** @type {UndoEntry[]} */
    this.entries = [];
  }

  /** @param {UndoEntry} e */
  push(e) {
    this.entries.push(e);
    while (this.entries.length > this.max) this.entries.shift();
  }

  pop() { return this.entries.pop(); }

  /** Retire la dernière entrée du type donné (bouton ↶ qui n'annule que le brouillard).
   *  @param {UndoEntry['kind']} kind */
  removeLast(kind) {
    for (let i = this.entries.length - 1; i >= 0; i--) {
      if (this.entries[i].kind === kind) { this.entries.splice(i, 1); return true; }
    }
    return false;
  }

  clear() { this.entries.length = 0; }
  get size() { return this.entries.length; }
}
