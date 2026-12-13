// La Régie du MJ — Copyright (C) 2026 Sébastien Guizard — GPL-3.0-or-later
// ===== Régie : raccourcis clavier =====

import { $ } from '../util.js';
import { S } from './state.js';
import { hideHint } from './ui.js';
import { renderSidebar } from './sidebar.js';
import { setTool, toggleConfig, closeFloaties } from './toolbar.js';
import { advanceTurn } from './combat.js';
import { toggleNotes } from './notes.js';
import { undoLast } from './fog.js';
import { duplicateSelectedTokens, deleteTokens, afterTokenEdit, applySelectionUI, closeAppearanceMenu } from './tokens.js';
import { quickAddToken } from './canvas.js';

let _toolBeforeRuler = 'move';

/** Ctrl+Alt+M : active / désactive l'outil règle de mesure. */
function toggleRuler() {
  if (S.tool === 'ruler') {
    setTool(_toolBeforeRuler || 'move');
  } else {
    _toolBeforeRuler = S.tool;
    setTool('ruler');
  }
}

/** Raccourcis à lettre, tous préfixés par Ctrl+Alt : une frappe isolée ne doit
 *  plus lancer la recherche de texte du navigateur. Indexés sur la touche
 *  physique (e.code), pas sur le caractère produit. */
const CTRL_ALT_KEYS = {
  v: () => setTool('move'),
  r: () => setTool('reveal'),
  h: () => setTool('hide'),
  t: () => setTool('token'),
  g: () => toggleConfig(),
  a: () => quickAddToken(),
  n: () => advanceTurn(1),
  f: () => S.stage.fit(),
  m: () => toggleRuler(),
  b: () => toggleNotes(),          // b comme bloc-notes : n est pris par « combattant suivant »
};

export function wireKeyboard() {
  window.addEventListener('keydown', (e) => {
    if (e.target?.matches?.('input, textarea, select, [contenteditable="true"]')) return;
    if (e.code === 'Space') { S.spaceHeld = true; $('#gm-canvas').style.cursor = 'grab'; return; }
    if (!S.stage.scene) return;
    const k = e.key.toLowerCase();

    // Testé AVANT les branches (e.ctrlKey || e.metaKey || e.altKey) qui suivent,
    // sinon Ctrl+Alt+Z y retomberait au lieu d'être ignoré.
    // On lit e.code et non e.key : sur plusieurs dispositions, Ctrl+Alt se comporte
    // comme AltGr et compose un autre caractère (« é », « € »…), ce qui donnerait
    // un e.key inutilisable. La touche physique, elle, ne bouge pas.
    if (e.ctrlKey && e.altKey) {
      const action = e.code.startsWith('Key') ? CTRL_ALT_KEYS[e.code.slice(3).toLowerCase()] : null;
      if (action) { e.preventDefault(); action(); }
      return;
    }

    // Ctrl/Cmd+Z : annuler le dernier coup de pinceau de brouillard
    if ((e.ctrlKey || e.metaKey) && k === 'z' && !e.shiftKey) {
      e.preventDefault();
      undoLast();
      return;
    }
    // Ctrl/Cmd+D : dupliquer le(s) token(s) sélectionné(s)
    if ((e.ctrlKey || e.metaKey) && k === 'd') {
      e.preventDefault();
      duplicateSelectedTokens();
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return; // laisse les raccourcis navigateur
    if ((e.key === 'Delete' || e.key === 'Backspace') && S.stage.selectedIds.size) {
      deleteTokens(new Set(S.stage.selectedIds));
    }
    // flèches : décale le(s) token(s) sélectionné(s) d'une case
    if (e.key.startsWith('Arrow') && S.stage.selectedIds.size) {
      e.preventDefault();
      const cell = S.stage.scene?.grid?.cellPx || 70;
      const dx = (e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0) * cell;
      const dy = (e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0) * cell;
      for (const t of S.stage.selectedTokens()) t.pos = { x: t.pos.x + dx, y: t.pos.y + dy };
      S.stage.invalidate();
      afterTokenEdit();
    }
    if (e.key === 'Escape') {
      S.stage.clearSelection();
      applySelectionUI();
      // Replie la multi-sélection de cartes sur la seule carte ouverte.
      if (S.sceneSel.size > 1) { S.sceneSel = S.selectedId ? new Set([S.selectedId]) : new Set(); renderSidebar(); }
      S.stage.setRuler(null);
      if (S.tool === 'frame' || S.tool === 'ruler') setTool('move');
      closeFloaties(); closeAppearanceMenu(); S.calibrating = false; S.stage.setCalibrateRect(null); hideHint();
    }
  });
  window.addEventListener('keyup', (e) => {
    if (e.code === 'Space') { S.spaceHeld = false; setTool(S.tool); }
  });
}
