// La Régie du MJ — Copyright (C) 2026 Sébastien Guizard — GPL-3.0-or-later
// ===== Régie : notes du MJ =====

import * as db from '../db.js';
import { debounce, $, el, $$, uid } from '../util.js';
import { t as tr } from '../i18n.js';
import { S } from './state.js';
import { askConfirm } from './ui.js';
import { applyPanelPos } from './panels.js';

// ---------------------------------------------------------------- notes du MJ
// Les notes vivent sur la scène (s.notes), comme ses tokens et sa grille : elles
// suivent donc la duplication et l'export sans magasin dédié, disparaissent avec
// la carte, et ne peuvent pas atteindre la vue joueurs — la synchro n'envoie que
// des charges explicites (grid, tokens, fog, frame, initiative, ping).
// Ids des notes DÉPLIÉES : le sens est inversé pour qu'une note inconnue du Set —
// donc toute note au chargement ou au changement de carte — s'affiche repliée.
// Hors du DOM, que renderNotes() reconstruit à chaque rendu.
export const expandedNotes = new Set();

/** Notes de la carte ouverte. Renvoie le tableau vivant, créé au besoin. */
function currentNotes() {
  const sc = S.scenes.find((x) => x.id === S.selectedId);
  if (!sc) return null;
  if (!Array.isArray(sc.notes)) sc.notes = [];
  return sc.notes;
}

async function persistNotes() {
  const sc = S.scenes.find((x) => x.id === S.selectedId);
  if (sc) await db.put('scenes', sc);
}

const persistNotesSoon = debounce(persistNotes, 300);

export function setNotesOpen(open) {
  const can = open && !!S.selectedId;
  $('#notes-panel').classList.toggle('hidden', !can);
  $('#btn-notes').classList.toggle('active', can);
  // Reposée à chaque ouverture : un panneau caché a une taille nulle, donc le
  // bornage ne peut pas se faire tant qu'il n'est pas affiché.
  if (can) { applyPanelPos($('#notes-panel'), S.notesPos); renderNotes(); }
}

export function toggleNotes() {
  setNotesOpen($('#notes-panel').classList.contains('hidden'));
}

function renderNotes() {
  const host = $('#notes-list');
  if (!host) return;
  const notes = currentNotes();
  host.innerHTML = '';
  $('#notes-count').textContent = notes && notes.length ? String(notes.length) : '';

  if (!notes || !notes.length) {
    host.append(el('p', { class: 'notes-empty', text: tr('notes.empty') }));
    return;
  }
  for (const n of notes) host.append(noteCard(n));
}

function noteCard(n) {
  const collapsed = !expandedNotes.has(n.id);
  const wrap = el('div', { class: 'note' + (collapsed ? ' collapsed' : '') });

  const head = el('div', { class: 'note-head', draggable: 'true' }, [
    el('span', { class: 'note-caret', text: '▾' }),
  ]);
  const title = el('input', {
    class: 'note-title', type: 'text', maxlength: '60',
    value: n.title || '', placeholder: tr('notes.titlePlaceholder'),
  });
  title.addEventListener('click', (e) => e.stopPropagation());
  title.addEventListener('input', () => { n.title = title.value; persistNotesSoon(); });
  const del = el('button', { class: 'note-del', text: '✕', title: tr('notes.deleteTitle') });
  del.addEventListener('click', async (e) => {
    e.stopPropagation();
    const label = (n.title || '').trim() || tr('notes.untitled');
    if (!(await askConfirm(tr('notes.confirmDelete', { name: label })))) return;
    const notes = currentNotes();
    const i = notes.findIndex((x) => x.id === n.id);
    if (i >= 0) notes.splice(i, 1);
    expandedNotes.delete(n.id);
    await persistNotes();
    renderNotes();
  });
  head.append(title, del);
  head.addEventListener('click', () => {
    if (expandedNotes.has(n.id)) expandedNotes.delete(n.id); else expandedNotes.add(n.id);
    wrap.classList.toggle('collapsed');
  });

  // réordonnancement : même geste que les decks, sur un type distinct
  head.addEventListener('dragstart', (e) => {
    e.dataTransfer.setData('text/note-id', n.id);
    e.dataTransfer.effectAllowed = 'move';
    wrap.classList.add('dragging');
  });
  head.addEventListener('dragend', () => {
    wrap.classList.remove('dragging');
    $$('.note').forEach((x) => x.classList.remove('note-drop-before', 'note-drop-after'));
  });
  ;['dragenter', 'dragover'].forEach((ev) => wrap.addEventListener(ev, (e) => {
    if (!e.dataTransfer.types.includes('text/note-id') || wrap.classList.contains('dragging')) return;
    e.preventDefault();
    const r = wrap.getBoundingClientRect();
    const before = e.clientY < r.top + r.height / 2;
    wrap.classList.toggle('note-drop-before', before);
    wrap.classList.toggle('note-drop-after', !before);
  }));
  wrap.addEventListener('dragleave', (e) => {
    if (e.relatedTarget && wrap.contains(e.relatedTarget)) return;
    wrap.classList.remove('note-drop-before', 'note-drop-after');
  });
  wrap.addEventListener('drop', async (e) => {
    const before = wrap.classList.contains('note-drop-before');
    wrap.classList.remove('note-drop-before', 'note-drop-after');
    const id = e.dataTransfer.getData('text/note-id');
    if (!id || id === n.id) return;
    e.preventDefault();
    await moveNote(id, n.id, before);
  });

  const body = el('textarea', { class: 'note-body', rows: '6', placeholder: tr('notes.bodyPlaceholder') });
  body.value = n.body || '';
  body.addEventListener('click', (e) => e.stopPropagation());
  body.addEventListener('input', () => { n.body = body.value; persistNotesSoon(); });

  wrap.append(head, body);
  return wrap;
}

/** Réordonne une note : l'insère avant ou après `targetId`. */
async function moveNote(dragId, targetId, before) {
  const notes = currentNotes();
  if (!notes) return;
  const from = notes.findIndex((x) => x.id === dragId);
  if (from < 0) return;
  const [moved] = notes.splice(from, 1);
  const at = notes.findIndex((x) => x.id === targetId);
  if (at < 0) { notes.splice(from, 0, moved); return; }
  notes.splice(before ? at : at + 1, 0, moved);
  await persistNotes();
  renderNotes();
}

export async function addNote() {
  const notes = currentNotes();
  if (!notes) return;
  const n = { id: uid('note'), title: '', body: '' };
  notes.push(n);
  expandedNotes.add(n.id);   // sinon « + Nouvelle note » semblerait ne rien faire
  await persistNotes();
  renderNotes();
  // curseur dans le titre de la note qu'on vient de créer
  $$('#notes-list .note-title').at(-1)?.focus();
}
