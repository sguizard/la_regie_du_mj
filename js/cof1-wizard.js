// La Régie du MJ — Copyright (C) 2026 Sébastien Guizard — GPL-3.0-or-later
// ===== Assistant de création de PJ (COF1, pack de règles chargé) =====
//
// Six étapes : identité, race, profil, caractéristiques (saisie, 4d6 ou
// répartition), deux capacités de rang 1, équipement. La logique (validation,
// conversion en fiche) est dans model/cof1-wizard.js ; ce module ne fait que
// l'interface. Création au niveau 1 : la montée de niveau se fait ensuite.

import { el } from './util.js';
import { t as tr } from './i18n.js';
import { CARACS, mod, tirage6, repartitionValide, valeursDepuisRepartition } from './model/cof1.js';
import { raceDuPack, profilDuPack } from './model/cof1-pack.js';
import { WIZARD_STEPS, stepErrors, sheetFromWizard } from './model/cof1-wizard.js';
import { capTextNode, charHelp, charsHelpNode } from './cof1-captext.js';

const signed = (v) => (v >= 0 ? '+' : '') + v;
const byNom = (a, b) => (a.nom || a.id).localeCompare(b.nom || b.id, 'fr');

/**
 * Ouvre l'assistant. `onDone(champs)` reçoit les champs de la nouvelle fiche.
 * @param {import('./model/cof1-pack.js').Pack} pack
 * @param {(fields: object) => void} onDone
 */
export function openWizard(pack, onDone) {
  /** @type {import('./model/cof1-wizard.js').WizardChoices & { methode: string, tirages: number[]|null, repartition: Record<string, number> }} */
  const c = {
    name: '', player: '', raceId: null, raceOption: null, profilId: null,
    caracBase: Object.fromEntries(CARACS.map((k) => [k, 10])),
    voies: [], armureId: null, bouclierId: null,
    methode: 'manuel', tirages: null,
    repartition: Object.fromEntries(CARACS.map((k) => [k, 0])),
  };
  let step = 0;
  let errors = [];

  const body = el('div', { class: 'wiz-body' });
  const title = el('h3', { class: 'wiz-title' });
  const errBox = el('p', { class: 'wiz-errors' });
  const prev = el('button', { class: 'btn btn-small', text: tr('wiz.prev') });
  const next = el('button', { class: 'btn btn-small btn-primary' });
  const cancel = el('button', { class: 'btn btn-small', text: tr('dialog.cancel') });
  const modal = el('div', { class: 'modal wiz', role: 'dialog', 'aria-modal': 'true' }, [
    title, body, errBox, el('div', { class: 'modal-actions' }, [cancel, el('span', { class: 'wiz-spacer' }), prev, next]),
  ]);
  const backdrop = el('div', { class: 'modal-backdrop' }, [modal]);
  document.body.append(backdrop);

  const close = () => { backdrop.remove(); document.removeEventListener('keydown', onKey, true); };
  const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
  document.addEventListener('keydown', onKey, true);
  cancel.addEventListener('click', close);
  prev.addEventListener('click', () => { if (step > 0) { step--; errors = []; render(); } });
  next.addEventListener('click', () => {
    errors = stepErrors(pack, WIZARD_STEPS[step], c);
    if (errors.length) { renderErrors(); return; }
    if (step < WIZARD_STEPS.length - 1) { step++; render(); return; }
    close();
    onDone(sheetFromWizard(pack, c));
  });

  function renderErrors() { errBox.textContent = errors.join('\n'); }

  function render() {
    const id = WIZARD_STEPS[step];
    title.textContent = `${tr('wiz.title')} · ${step + 1}/${WIZARD_STEPS.length} · ${tr('wiz.step.' + id)}`;
    prev.disabled = step === 0;
    next.textContent = step === WIZARD_STEPS.length - 1 ? tr('wiz.create') : tr('wiz.next');
    body.innerHTML = '';
    STEPS[id]();
    renderErrors();
  }

  /** Champ texte lié à c[key]. */
  const text = (key, label) => {
    const inp = el('input', { type: 'text', value: c[key] || '' });
    inp.addEventListener('input', () => { c[key] = inp.value; });
    return el('label', { class: 'ctl' }, [el('span', { text: label }), inp]);
  };
  /** Liste déroulante ; `items` = [{ id, nom }]. */
  const select = (key, label, items, { empty = '—', onChange } = {}) => {
    const sel = el('select');
    sel.append(el('option', { value: '', text: empty }));
    for (const it of items) sel.append(el('option', { value: it.id, text: it.label || it.nom || it.id }));
    sel.value = c[key] || '';
    sel.addEventListener('change', () => { c[key] = sel.value || null; onChange?.(); });
    return el('label', { class: 'ctl' }, [el('span', { text: label }), sel]);
  };
  const info = (txt) => el('p', { class: 'wiz-info', text: txt });

  const STEPS = {
    identite() {
      body.append(text('name', tr('sheets.name')), text('player', tr('sheets.player')), info(tr('wiz.level1')));
      body.querySelector('input')?.focus();
    },

    race() {
      body.append(select('raceId', tr('sheets.race'), [...pack.races].sort(byNom), { onChange: () => { c.raceOption = null; render(); } }));
      const race = raceDuPack(pack, c.raceId);
      if (!race) return;
      const mods = Object.entries(race.mods || {}).map(([k, v]) => `${k} ${signed(v)}`).join(', ');
      body.append(info(`${tr('wiz.mods')} : ${mods || '—'}`));
      if (race.capaciteRaciale?.nom) body.append(info(`${tr('wiz.racial')} : ${race.capaciteRaciale.nom}`));
      if (race.choix?.options?.length) {
        body.append(select('raceOption', race.choix.libelle || tr('wiz.racial'), race.choix.options.map((o) => ({ id: o.id, label: o.libelle || o.id }))));
      }
    },

    profil() {
      body.append(select('profilId', tr('sheets.profile'), [...pack.profils].sort(byNom), {
        onChange: () => { c.voies = []; render(); },
      }));
      const p = profilDuPack(pack, c.profilId);
      if (!p) return;
      body.append(
        info(`${tr('wiz.hitDie')} : d${p.deVie} · ${tr('wiz.magic')} : ${p.caracMagie || '—'}`),
        info(`${tr('sheets.voies')} : ${p.voies.map((v) => v.nom || v.id).join(', ')}`),
      );
    },

    caracs() {
      const race = raceDuPack(pack, c.raceId);
      const profil = profilDuPack(pack, c.profilId);
      const methods = el('div', { class: 'wiz-methods' });
      for (const m of ['manuel', 'aleatoire', 'repartition']) {
        const b = el('button', { class: 'btn btn-small' + (c.methode === m ? ' active' : ''), text: tr('wiz.method.' + m) });
        b.addEventListener('click', () => {
          c.methode = m;
          if (m === 'aleatoire') {
            c.tirages = tirage6().map((x) => x.total);
            CARACS.forEach((k, i) => { c.caracBase[k] = c.tirages[i]; });
          }
          render();
        });
        methods.append(b);
      }
      body.append(methods);
      if (c.methode === 'aleatoire' && c.tirages) body.append(info(tr('wiz.rolled', { list: c.tirages.join(', ') })));
      if (c.methode === 'repartition') {
        const ok = repartitionValide(c.repartition);
        const row = el('div', { class: 'wiz-chars' });
        for (const k of CARACS) {
          const inp = el('input', { type: 'number', min: '0', max: '4', step: '1', value: String(c.repartition[k]) });
          inp.addEventListener('change', () => {
            c.repartition[k] = Math.max(0, Math.min(4, Math.round(+inp.value || 0)));
            if (repartitionValide(c.repartition).ok) c.caracBase = valeursDepuisRepartition(c.repartition);
            render();
          });
          row.append(el('label', { class: 'sh-char' }, [el('span', { class: 'sh-char-lbl', text: k }), inp]));
        }
        body.append(info(tr('wiz.repartHelp')), row, info(ok.ok ? tr('wiz.repartOk') : ok.erreurs.join(' ')));
      }
      // valeurs de base (modifiables dans tous les modes) et valeurs finales
      const grid = el('div', { class: 'wiz-chars' });
      for (const k of CARACS) {
        const inp = el('input', { type: 'number', min: '1', max: '21', step: '1', value: String(c.caracBase[k] ?? '') });
        const fin = el('span', { class: 'sh-mod' });
        const upd = () => {
          const f = (c.caracBase[k] ?? 0) + (race?.mods?.[k] ?? 0);
          fin.textContent = `→ ${f} (${signed(mod(f))})`;
        };
        inp.addEventListener('input', () => { c.caracBase[k] = inp.value === '' ? null : Math.round(+inp.value); upd(); });
        upd();
        grid.append(el('label', { class: 'sh-char' }, [el('span', { class: 'sh-char-lbl', text: k, title: charHelp(k, profil?.caracMagie) }), inp, fin]));
      }
      body.append(info(tr('wiz.baseHelp')), grid,
        el('details', { class: 'cap-details' }, [el('summary', { text: tr('sheets.charsHelp') }), charsHelpNode(profil?.caracMagie)]));
    },

    capacites() {
      const p = profilDuPack(pack, c.profilId);
      body.append(info(tr('wiz.pickTwo')));
      const list = el('div', { class: 'wiz-voies' });
      for (const v of p?.voies ?? []) {
        const cap = v.capacites.find((x) => x.rang === 1);
        const box = el('input', { type: 'checkbox' });
        box.checked = c.voies.includes(v.id);
        box.disabled = !box.checked && c.voies.length >= 2;
        box.addEventListener('change', () => {
          c.voies = box.checked ? [...c.voies, v.id] : c.voies.filter((x) => x !== v.id);
          render();
        });
        list.append(el('label', { class: 'wiz-voie', title: cap?.texte || '' }, [
          box,
          el('span', { class: 'wiz-voie-name', text: v.nom || v.id }),
          el('span', { class: 'wiz-voie-cap', text: cap?.nom ? `${tr('wiz.rank1')} : ${cap.nom}` : '' }),
        ]));
        if (cap?.texte) {
          list.append(el('details', { class: 'cap-details' }, [el('summary', { text: tr('sheets.capText') }), capTextNode(cap)]));
        }
      }
      body.append(list);
    },

    equipement() {
      const p = profilDuPack(pack, c.profilId);
      const depart = Array.isArray(p?.equipementDepart) ? p.equipementDepart : [];
      if (depart.length) body.append(info(`${tr('wiz.startGear')} : ${depart.join(', ')}`));
      const arm = (pack.equipement?.armures || []).map((a) => ({ id: a.id, label: `${a.nom} (DEF +${a.def})` }));
      const bcl = (pack.equipement?.boucliers || []).map((b) => ({ id: b.id, label: `${b.nom} (DEF +${b.def})` }));
      body.append(select('armureId', tr('sheets.armorDef'), arm, { empty: tr('wiz.none') }));
      body.append(select('bouclierId', tr('sheets.shieldDef'), bcl, { empty: tr('wiz.none') }));
      body.append(info(tr('wiz.endHelp')));
    },
  };

  render();
}
