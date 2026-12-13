// La Régie du MJ — Copyright (C) 2026 Sébastien Guizard — GPL-3.0-or-later
// ===== Affichage du texte d'une capacité (issu du pack de règles local) =====

import { el } from './util.js';
import { t as tr } from './i18n.js';

const COF1_CHARS = ['FOR', 'DEX', 'CON', 'INT', 'SAG', 'CHA'];

/** Description (texte maison, pas celui du livre) d'une carac. COF1 ; '' sinon. */
export function charHelp(c, caracMagie = null) {
  if (!COF1_CHARS.includes(c)) return '';
  return tr('char.' + c) + (caracMagie === c ? ' ' + tr('char.magic') : '');
}

/** Liste des six descriptions, pour un encart dépliable. */
export function charsHelpNode(caracMagie = null) {
  return el('div', { class: 'sh-chars-help' }, COF1_CHARS.map((c) => el('p', { class: 'sh-cap-p' }, [el('strong', { text: c + ' — ' }), charHelp(c, caracMagie)])));
}

/** Texte d'une capacité du pack, avec ses marqueurs (L) limitée et (*) sort. */
export function capTextNode(def) {
  const tags = [def.limitee ? '(L)' : '', def.sort ? '(*)' : ''].filter(Boolean).join(' ');
  return el('p', { class: 'sh-cap-p' }, [
    el('strong', { text: [def.nom, tags].filter(Boolean).join(' ') + ' — ' }),
    def.texte || '',
  ]);
}
