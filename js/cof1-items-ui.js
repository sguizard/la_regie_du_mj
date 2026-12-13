// La Régie du MJ — Copyright (C) 2026 Sébastien Guizard — GPL-3.0-or-later
// ===== Catalogue d'objets : choisir, créer, modifier =====
//
// Fenêtre modale ouverte depuis l'inventaire d'une fiche. Liste les objets du
// pack de règles local et ceux créés par l'utilisateur (js/cof1-items-store.js),
// avec recherche et filtre par catégorie. « Ajouter » place l'objet dans
// l'inventaire de la fiche ; les objets perso se créent, se modifient et se
// suppriment ici.

import { el } from './util.js';
import { t as tr } from './i18n.js';
import { CATEGORIES, buildCatalog, filterCatalog } from './model/cof1-items.js';
import { getCustomItems, saveCustomItem, deleteCustomItem } from './cof1-items-store.js';

/** Caractéristiques d'un objet en une ligne (« 1d8 · FOR · crit. 19-20 »). */
export function itemStats(it) {
  const out = [];
  if (it.categorie === 'arme') {
    out.push(it.des || '1d4', it.carac === 'DEX' ? tr('items.ranged') : tr('items.melee'));
    if (it.critMin && it.critMin < 20) out.push(tr('items.crit', { n: it.critMin }));
    if (it.deuxMains) out.push(tr('items.twoHands'));
    if (it.portee) out.push(it.portee);
  }
  if (it.categorie === 'armure' || it.categorie === 'bouclier') out.push(`DEF +${it.def ?? 0}`);
  return out.join(' · ');
}

export const catLabel = (c) => tr('items.cat.' + c);

/**
 * @param {any} pack  pack de règles (ou null : seuls les objets perso)
 * @param {(item: import('./model/cof1-items.js').Item, qte: number) => void} onAdd
 * @param {{ categorie?: string }} [opts]  catégorie présélectionnée
 */
export function openItemPicker(pack, onAdd, { categorie: cat0 = '' } = {}) {
  let q = '';
  let categorie = cat0;
  let editingItem = null; // objet en cours de création / modification

  const search = el('input', { type: 'search', class: 'search', placeholder: tr('items.search') });
  const catSel = el('select', {});
  catSel.append(el('option', { value: '', text: tr('items.allCats') }));
  for (const c of CATEGORIES) catSel.append(el('option', { value: c, text: catLabel(c) }));
  catSel.value = categorie;
  const list = el('div', { class: 'it-list' });
  const form = el('div', { class: 'it-form' });
  const added = el('p', { class: 'sh-hint it-added' });
  const newBtn = el('button', { class: 'btn btn-small', text: tr('items.new') });
  const closeBtn = el('button', { class: 'btn btn-small btn-primary', text: tr('items.close') });
  const modal = el('div', { class: 'modal wiz it-modal', role: 'dialog', 'aria-modal': 'true' }, [
    el('h3', { class: 'wiz-title', text: tr('items.title') }),
    pack ? null : el('p', { class: 'wiz-info', text: tr('items.noPack') }),
    el('div', { class: 'it-filters' }, [search, catSel]),
    list, form, added,
    el('div', { class: 'modal-actions' }, [newBtn, el('span', { class: 'wiz-spacer' }), closeBtn]),
  ].filter(Boolean));
  const backdrop = el('div', { class: 'modal-backdrop' }, [modal]);
  document.body.append(backdrop);

  const close = () => { backdrop.remove(); document.removeEventListener('keydown', onKey, true); };
  const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
  document.addEventListener('keydown', onKey, true);
  closeBtn.addEventListener('click', close);
  search.addEventListener('input', () => { q = search.value; renderList(); });
  catSel.addEventListener('change', () => { categorie = catSel.value; renderList(); });
  newBtn.addEventListener('click', () => { editingItem = { nom: '', categorie: categorie || 'materiel' }; renderForm(); });

  function renderList() {
    list.innerHTML = '';
    const items = filterCatalog(buildCatalog(pack, getCustomItems()), { q, categorie });
    if (!items.length) { list.append(el('p', { class: 'tl-empty', text: tr('items.none') })); return; }
    for (const it of items) {
      const qte = el('input', { type: 'number', min: '1', step: '1', value: '1', class: 'it-qte', title: tr('items.qty') });
      const add = el('button', { class: 'btn btn-small btn-primary', text: tr('items.add') });
      add.addEventListener('click', () => {
        onAdd(it, Math.max(1, Math.round(+qte.value || 1)));
        added.textContent = tr('items.added', { name: it.nom });
      });
      const btns = [qte, add];
      if (it.custom) {
        const ed = el('button', { class: 'btn btn-small', text: '✎', title: tr('items.edit') });
        ed.addEventListener('click', () => { editingItem = { ...it }; renderForm(); });
        const del = el('button', { class: 'tl-x', text: '✕', title: tr('items.delete') });
        del.addEventListener('click', () => { deleteCustomItem(it.id); renderList(); });
        btns.push(ed, del);
      }
      const stats = itemStats(it);
      list.append(el('div', { class: 'it-row' }, [
        el('div', { class: 'it-main' }, [
          el('span', { class: 'it-name', text: it.nom + (it.custom ? ' ★' : '') }),
          el('span', { class: 'it-meta', text: [catLabel(it.categorie), stats, it.prix].filter(Boolean).join(' · ') }),
          it.note ? el('span', { class: 'it-note', text: it.note }) : null,
        ].filter(Boolean)),
        el('div', { class: 'it-btns' }, btns),
      ]));
    }
  }

  function renderForm() {
    form.innerHTML = '';
    if (!editingItem) return;
    const d = editingItem;
    const inp = (k, attrs = {}) => {
      const i = el('input', { type: 'text', value: d[k] ?? '', ...attrs });
      i.addEventListener('input', () => { d[k] = i.value; });
      return i;
    };
    const row = (label, node) => el('label', { class: 'ctl' }, [el('span', { text: label }), node]);
    const cat = el('select', {});
    for (const c of CATEGORIES) cat.append(el('option', { value: c, text: catLabel(c) }));
    cat.value = d.categorie;
    cat.addEventListener('change', () => { d.categorie = cat.value; renderForm(); });
    const fields = [row(tr('items.name'), inp('nom')), row(tr('items.category'), cat), row(tr('items.price'), inp('prix', { placeholder: '5 pa' }))];
    if (d.categorie === 'arme') {
      const carac = el('select', {});
      carac.append(el('option', { value: 'FOR', text: tr('items.melee') }), el('option', { value: 'DEX', text: tr('items.ranged') }));
      carac.value = d.carac === 'DEX' ? 'DEX' : 'FOR';
      carac.addEventListener('change', () => { d.carac = carac.value; });
      const two = el('input', { type: 'checkbox' });
      two.checked = !!d.deuxMains;
      two.addEventListener('change', () => { d.deuxMains = two.checked; });
      fields.push(
        row(tr('items.dice'), inp('des', { placeholder: '1d8' })),
        row(tr('items.attack'), carac),
        row(tr('items.critMin'), inp('critMin', { type: 'number', min: '2', max: '20', placeholder: '20' })),
        row(tr('items.range'), inp('portee', { placeholder: '30 m' })),
        el('label', { class: 'ctl it-check' }, [two, el('span', { text: tr('items.twoHands') })]),
      );
    }
    if (d.categorie === 'armure' || d.categorie === 'bouclier') {
      fields.push(row(tr('items.def'), inp('def', { type: 'number', min: '0', placeholder: '2' })));
    }
    fields.push(el('label', { class: 'ctl sh-wide' }, [el('span', { text: tr('items.note') }), inp('note')]));
    const err = el('p', { class: 'wiz-errors' });
    const save = el('button', { class: 'btn btn-small btn-primary', text: tr('items.save') });
    save.addEventListener('click', () => {
      const it = saveCustomItem(d);
      if (!it) { err.textContent = tr('items.nameRequired'); return; }
      editingItem = null;
      renderForm();
      renderList();
    });
    const cancel = el('button', { class: 'btn btn-small', text: tr('dialog.cancel') });
    cancel.addEventListener('click', () => { editingItem = null; renderForm(); });
    form.append(
      el('p', { class: 'floaty-sub', text: tr(d.id ? 'items.editTitle' : 'items.newTitle') }),
      el('div', { class: 'it-form-grid' }, fields),
      err,
      el('div', { class: 'modal-actions' }, [cancel, save]),
    );
    form.querySelector('input')?.focus();
  }

  renderList();
  search.focus();
}
