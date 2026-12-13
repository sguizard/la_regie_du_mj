// La Régie du MJ — Copyright (C) 2026 Sébastien Guizard — GPL-3.0-or-later
// ===== Régie : brouillard de guerre et annulation (Ctrl+Z) =====

import { $ } from '../util.js';
import { UndoTimeline } from '../model/undo.js';
import { restoreTokens } from '../model/tokens.js';
import { t as tr } from '../i18n.js';
import { S } from './state.js';
import { showHint } from './ui.js';
import { persistCurrentScene, push } from './scene.js';
import { applySelectionUI, afterTokenEdit } from './tokens.js';

export async function bulkFog(mode) {
  if (!S.stage.fog) return;
  pushFogUndo();
  if (mode === 'reveal') S.stage.fog.revealAll(); else S.stage.fog.hideAll();
  S.stage.fog.commitUndo();
  S.stage.invalidate();
  updateFogUndoBtn();
  await commitFog();
}

/** Persiste le masque de brouillard et le diffuse à la vue joueurs si besoin. */
export async function commitFog() {
  await persistCurrentScene();
  if (S.selectedId === S.presentingId && S.stage.fog) {
    push('fog', { sceneId: S.selectedId, blob: await S.stage.fog.toBlob() });
  }
}

export function updateFogUndoBtn() {
  const b = $('#btn-fog-undo');
  if (b) b.disabled = !(S.stage.fog && S.stage.fog.canUndo);
}

// ---------------------------------------------------------------- annulation (Ctrl+Z)
// Timeline partagée : coups de pinceau de brouillard + suppressions de tokens.
const undoStack = new UndoTimeline(12);

export function clearUndo() { undoStack.clear(); }

export function pushFogUndo() {
  S.stage.fog.pushUndo();
  undoStack.push({ kind: 'fog' });
}

export function pushDeletedTokens(list) {
  if (!list.length) return;
  undoStack.push({ kind: 'del', tokens: list });
}

/** Annule la dernière action annulable (brouillard ou suppression de token). */
export async function undoLast() {
  const e = undoStack.pop();
  if (!e) return;
  if (e.kind === 'fog') {
    if (S.stage.fog && S.stage.fog.undo()) {
      S.stage.invalidate();
      updateFogUndoBtn();
      await commitFog();
    }
  } else if (e.kind === 'del') {
    const ids = restoreTokens(S.stage.tokens, e.tokens);
    if (!ids.length) return;
    S.stage.setSelection(ids);
    applySelectionUI();
    await afterTokenEdit();
    showHint(tr('undo.restored'));
  }
}

/** Bouton ↶ de la barre d'outils : annule uniquement le brouillard. */
export async function fogUndo() {
  if (!S.stage.fog || !S.stage.fog.undo()) return;
  undoStack.removeLast('fog');
  S.stage.invalidate();
  updateFogUndoBtn();
  await commitFog();
}
