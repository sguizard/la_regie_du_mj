// La Régie du MJ — Copyright (C) 2026 Sébastien Guizard — GPL-3.0-or-later
// ===== Tableau Voies × rangs pour choisir des capacités (COF1) =====
//
// Une ligne par Voie, une colonne par rang. Chaque case a un état :
//   acquise  ● déjà sur la fiche
//   session  ✓ choisie dans cette boîte (clic : la retirer)
//   dispo    prenable maintenant, mise en évidence (clic : la prendre)
//   bloquee  impossible pour l'instant (la bulle dit pourquoi)
// Sous le tableau, les descriptions des capacités, Voie par Voie (dépliées pour
// les Voies où l'on vient de choisir). Sert à la montée de niveau et à l'assistant.

import { el } from './util.js';
import { t as tr } from './i18n.js';
import { capTextNode } from './cof1-captext.js';

const RANKS = [1, 2, 3, 4, 5];
const MARK = { acquise: '●', session: '✓', dispo: '', bloquee: '' };

/**
 * @typedef {{ name: string, caps: string[], defs?: (object|null)[] }} CapRow
 * @typedef {{ state: 'acquise'|'session'|'dispo'|'bloquee', reason?: string }} CellState
 * @param {object} o
 * @param {CapRow[]} o.rows
 * @param {(row: number, rank: number) => CellState} o.cellState
 * @param {(row: number, rank: number, state: string) => void} o.onCell  clic sur une case dispo ou session
 * @param {string} [o.budget]  texte au-dessus du tableau (points utilisés…)
 */
export function capTable({ rows, cellState, onCell, budget }) {
  const head = el('tr', {}, [el('th', { text: tr('captable.voie') }), ...RANKS.map((r) => el('th', { text: String(r) }))]);
  const body = el('tbody');
  const sessionRows = new Set();
  rows.forEach((row, i) => {
    const tr_ = el('tr', {}, [el('th', { class: 'ct-voie', text: row.name })]);
    for (const r of RANKS) {
      const name = row.caps?.[r - 1] || '';
      const def = row.defs?.[r - 1] || null;
      const { state, reason } = name ? cellState(i, r) : { state: 'bloquee', reason: '' };
      if (state === 'session') sessionRows.add(i);
      const what = { acquise: tr('captable.acquired'), session: tr('captable.clickRemove'), dispo: tr('captable.clickTake'), bloquee: reason || '' }[state];
      const td = el('td', {
        class: `ct-cell ${state}`,
        title: [name && `${r}. ${name}`, what].filter(Boolean).join(' — ') + (def?.texte ? `\n\n${def.texte}` : ''),
      }, [
        MARK[state] ? el('span', { class: 'ct-mark', text: MARK[state] }) : null,
        el('span', { class: 'ct-name', text: name }),
      ].filter(Boolean));
      if (state === 'dispo' || state === 'session') {
        td.tabIndex = 0;
        td.setAttribute('role', 'button');
        const act = () => onCell(i, r, state);
        td.addEventListener('click', act);
        td.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); act(); } });
      }
      tr_.append(td);
    }
    body.append(tr_);
  });

  const legend = el('p', { class: 'ct-legend' }, [
    el('span', { class: 'ct-key acquise', text: '● ' + tr('captable.keyAcquired') }),
    el('span', { class: 'ct-key session', text: '✓ ' + tr('captable.keyChosen') }),
    el('span', { class: 'ct-key dispo', text: tr('captable.keyAvailable') }),
    el('span', { class: 'ct-key bloquee', text: tr('captable.keyBlocked') }),
  ]);

  // descriptions, Voie par Voie
  const descs = el('div', { class: 'ct-descs' });
  rows.forEach((row, i) => {
    const defs = (row.defs || []).filter(Boolean);
    if (!defs.length) return;
    const d = el('details', { class: 'cap-details' }, [
      el('summary', { text: row.name }),
      ...RANKS.map((r) => {
        const def = row.defs?.[r - 1];
        if (!def) return null;
        const st = cellState(i, r).state;
        const p = capTextNode(def);
        p.classList.add('ct-desc', st);
        p.prepend(`${MARK[st] ? MARK[st] + ' ' : ''}${r}. `);
        return p;
      }).filter(Boolean),
    ]);
    if (sessionRows.has(i)) d.open = true;
    descs.append(d);
  });

  return el('div', { class: 'ct' }, [
    budget ? el('p', { class: 'ct-budget', text: budget }) : null,
    el('div', { class: 'ct-wrap' }, [el('table', { class: 'ct-table' }, [el('thead', {}, [head]), body])]),
    legend,
    descs.childElementCount ? el('p', { class: 'floaty-sub', text: tr('captable.descs') }) : null,
    descs.childElementCount ? descs : null,
  ].filter(Boolean));
}
