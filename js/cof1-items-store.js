// La Régie du MJ — Copyright (C) 2026 Sébastien Guizard — GPL-3.0-or-later
// ===== Objets créés par l'utilisateur =====
//
// Rangés dans le localStorage, comme le pack de règles : ils restent sur cette
// machine, survivent à « Nouvelle campagne » et servent à toutes les campagnes.
// Une fiche garde une copie de chaque objet de son inventaire (voir
// model/cof1-items.js) : supprimer un objet ici ne le retire d'aucune fiche.

import { normalizeItem } from './model/cof1-items.js';

const KEY = 'regie-du-mj/cof1-items';

/** @returns {import('./model/cof1-items.js').Item[]} */
export function getCustomItems() {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || '[]');
    return (Array.isArray(raw) ? raw : []).map((x) => normalizeItem({ ...x, custom: true })).filter(Boolean);
  } catch { return []; }
}

function write(list) {
  localStorage.setItem(KEY, JSON.stringify(list));
}

/** Crée ou remplace (même id) un objet. Renvoie l'objet enregistré, ou null s'il est invalide. */
export function saveCustomItem(raw) {
  const id = raw.id || 'perso-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const it = normalizeItem({ ...raw, id, custom: true });
  if (!it) return null;
  const list = getCustomItems().filter((x) => x.id !== it.id);
  list.push(it);
  write(list);
  return it;
}

export function deleteCustomItem(id) {
  write(getCustomItems().filter((x) => x.id !== id));
}
