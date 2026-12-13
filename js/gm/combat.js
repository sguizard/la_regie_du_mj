// La Régie du MJ — Copyright (C) 2026 Sébastien Guizard — GPL-3.0-or-later
// ===== Régie : suivi d'initiative =====

import * as combat from '../model/combat.js';
import { $, el } from '../util.js';
import { t as tr } from '../i18n.js';
import { S } from './state.js';
import { push, persistCurrentScene } from './scene.js';

// ---------------------------------------------------------------- suivi d'initiative
export function combatState() {
  if (!S.stage.scene) return null;
  if (!S.stage.scene.combat) {
    S.stage.scene.combat = combat.newCombatState();
  }
  return S.stage.scene.combat;
}

/** Tokens ayant une initiative, triés (init décroissante, puis nom). */
function combatants() { return combat.combatants(S.stage.tokens); }

const isDowned = combat.isDowned;

export function wireCombat() {
  $('#btn-combat').addEventListener('click', () => setCombatOn(!(combatState()?.on)));
  $('#init-close').addEventListener('click', () => setCombatOn(false));
  $('#init-prev').addEventListener('click', () => advanceTurn(-1));
  $('#init-next').addEventListener('click', () => advanceTurn(1));
  $('#init-players').addEventListener('click', toggleCombatShowPlayers);
}

/** Diffuse l'état du suivi d'initiative à la vue joueurs (visible seulement si
 *  le suivi est actif ET « afficher aux joueurs » est coché). */
function broadcastInitiative() {
  if (S.selectedId !== S.presentingId) return;
  push('initiative', { sceneId: S.selectedId, ...combat.initiativePayload(S.stage.scene?.combat) });
}

export function renderInitiativeBar() {
  const bar = $('#initiative-bar');
  const cs = S.stage.scene?.combat;
  if (!cs || !cs.on) { bar.classList.add('hidden'); return; }
  bar.classList.remove('hidden');

  const list = combatants();
  combat.revalidateTurn(cs, list);

  $('#init-round').textContent = tr('combat.round', { n: cs.round || 1 });
  $('#init-players').classList.toggle('active', !!cs.showPlayers);
  $('#init-prev').disabled = !list.length;
  $('#init-next').disabled = !list.length;

  const host = $('#init-list');
  host.innerHTML = '';
  if (!list.length) {
    host.append(el('span', { class: 'init-empty', text: tr('combat.empty') }));
    return;
  }
  for (const t of list) {
    const chip = el('div', {
      class: 'init-chip' + (t.id === cs.turnId ? ' current' : '') + (isDowned(t) ? ' downed' : ''),
    });
    const sw = el('span', { class: 'init-swatch' });
    sw.style.background = t.color || '#c0392b';
    chip.append(
      el('span', { class: 'init-num', text: String(t.initiative) }),
      sw,
      el('span', { text: t.label || '—' }),
    );
    chip.addEventListener('click', () => setTurnTo(t.id));
    host.append(chip);
  }
}

async function setCombatOn(on) {
  const cs = combatState();
  if (!cs) return;
  cs.on = on;
  if (on && !cs.turnId) {
    cs.turnId = combatants()[0]?.id ?? null;
    cs.round = 1;
  }
  $('#btn-combat').classList.toggle('active', on);
  S.stage.setTurn(on ? cs.turnId : null);
  renderInitiativeBar();
  await persistCurrentScene();
  broadcastInitiative();
}

async function toggleCombatShowPlayers() {
  const cs = combatState();
  if (!cs) return;
  cs.showPlayers = !cs.showPlayers;
  $('#init-players').classList.toggle('active', cs.showPlayers);
  await persistCurrentScene();
  broadcastInitiative();
}

export async function advanceTurn(dir) {
  const cs = S.stage.scene?.combat;
  if (!cs || !cs.on) return;
  const list = combatants();
  if (!list.length) return;
  combat.advanceTurn(cs, list, dir);
  await applyTurnChange();
}

async function setTurnTo(id) {
  const cs = S.stage.scene?.combat;
  if (!cs) return;
  cs.turnId = id;
  await applyTurnChange();
}

async function applyTurnChange() {
  const cs = S.stage.scene?.combat;
  S.stage.setTurn(cs?.on ? cs.turnId : null);
  renderInitiativeBar();
  await persistCurrentScene();
  broadcastInitiative();
}

/** Après un changement de token (init, PV, suppression) : revalide le tour courant. */
export function refreshCombatAfterTokenChange() {
  const cs = S.stage.scene?.combat;
  if (!cs || !cs.on) { renderInitiativeBar(); return; }
  const changed = combat.revalidateTurn(cs, combatants());
  S.stage.setTurn(cs.turnId);
  renderInitiativeBar();
  if (changed) broadcastInitiative();
}

export function resetCombatUI() {
  $('#initiative-bar').classList.add('hidden');
  $('#btn-combat').classList.remove('active');
  S.stage.setTurn(null);
}
