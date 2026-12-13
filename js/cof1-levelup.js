// La Régie du MJ — Copyright (C) 2026 Sébastien Guizard — GPL-3.0-or-later
// ===== Montée de niveau COF1 : boîte de dialogue =====
// Jet de Dé de vie (lancé ou saisi), choix des capacités dans la limite des
// points (2 par niveau + points restants), contrôle rang ≤ niveau et ordre des
// rangs. Logique : model/cof1-level.js.

import { el } from './util.js';
import { t as tr } from './i18n.js';
import { lancerDeVie, mod } from './model/cof1.js';
import { profilDuPack } from './model/cof1-pack.js';
import { candidateVoies, canPick, picksCost, sheetPoints, applyLevelUp } from './model/cof1-level.js';
import { voieParNom } from './model/cof1-sheet.js';
import { capTextNode } from './cof1-captext.js';

/**
 * @param {import('./model/cof1-pack.js').Pack} pack
 * @param {object} sheet fiche COF1 (race et profil choisis)
 * @param {(fields: object) => void} onDone champs à fusionner dans la fiche
 */
export function openLevelUp(pack, sheet, onDone) {
  const profil = profilDuPack(pack, sheet.profilId);
  const die = profil?.deVie || 0;
  const newLevel = Math.max(1, Math.round(sheet.level || 1)) + 1;
  const voies = candidateVoies(pack, sheet);
  const points = Math.max(0, sheetPoints(sheet).remaining) + 2;
  const modCon = sheet.chars?.CON != null ? mod(+sheet.chars.CON) : 0;
  let hdRoll = null;
  /** @type {number[]} */
  let picks = [];

  const body = el('div', { class: 'wiz-body' });
  const ok = el('button', { class: 'btn btn-small btn-primary', text: tr('lvl.confirm') });
  const cancel = el('button', { class: 'btn btn-small', text: tr('dialog.cancel') });
  const modal = el('div', { class: 'modal wiz', role: 'dialog', 'aria-modal': 'true' }, [
    el('h3', { class: 'wiz-title', text: tr('lvl.title', { from: newLevel - 1, to: newLevel }) }),
    body,
    el('div', { class: 'modal-actions' }, [cancel, el('span', { class: 'wiz-spacer' }), ok]),
  ]);
  const backdrop = el('div', { class: 'modal-backdrop' }, [modal]);
  document.body.append(backdrop);
  const close = () => { backdrop.remove(); document.removeEventListener('keydown', onKey, true); };
  const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
  document.addEventListener('keydown', onKey, true);
  cancel.addEventListener('click', close);
  ok.addEventListener('click', () => {
    if (hdRoll == null) return;
    close();
    onDone(applyLevelUp(pack, sheet, { hdRoll, picks }));
  });

  function render() {
    body.innerHTML = '';
    // --- Dé de vie
    const inp = el('input', { type: 'number', min: '1', max: String(die), step: '1', value: hdRoll ?? '', class: 'lvl-roll' });
    inp.addEventListener('input', () => {
      hdRoll = inp.value === '' ? null : Math.max(1, Math.min(die, Math.round(+inp.value)));
      updRoll();
    });
    const roll = el('button', { class: 'btn btn-small', text: tr('lvl.roll', { die }) });
    roll.addEventListener('click', () => { hdRoll = lancerDeVie(die); render(); });
    const gain = el('span', { class: 'wiz-info' });
    const updRoll = () => {
      gain.textContent = hdRoll == null ? tr('lvl.rollFirst') : tr('lvl.hpGain', { n: hdRoll + modCon, roll: hdRoll, con: (modCon >= 0 ? '+' : '') + modCon });
      ok.disabled = hdRoll == null;
    };
    updRoll();
    body.append(el('p', { class: 'floaty-sub', text: tr('lvl.hitDie') }), el('div', { class: 'lvl-row' }, [roll, inp, gain]));

    // --- capacités
    const left = points - picksCost(voies, picks);
    body.append(el('p', { class: 'floaty-sub', text: tr('lvl.points', { left, total: points }) }));
    const list = el('div', { class: 'wiz-voies' });
    voies.forEach((v, i) => {
      const taken = picks.filter((x) => x === i).length;
      const chk = canPick(voies, newLevel, points, picks, i);
      const add = el('button', { class: 'btn btn-small', text: `+ ${tr('lvl.rank')} ${chk.rank} (${chk.cost} pt)` });
      add.disabled = !chk.ok;
      add.title = chk.ok ? (v.caps?.[chk.rank - 1] || '') : chk.reason;
      add.addEventListener('click', () => { picks = [...picks, i]; render(); });
      const rm = el('button', { class: 'tl-x', text: '↶', title: tr('sheets.remove') });
      rm.addEventListener('click', () => {
        const last = picks.lastIndexOf(i);
        picks = picks.filter((_, k) => k !== last);
        render();
      });
      const now = v.rank + taken;
      const capName = now > 0 ? v.caps?.[now - 1] : '';
      const pv = voieParNom(pack, sheet.profilId, v.name);
      const nextDef = pv?.capacites.find((c) => c.rang === chk.rank);
      list.append(el('div', { class: 'lvl-voie' + (taken ? ' on' : '') }, [
        el('span', { class: 'wiz-voie-name', text: v.name }),
        el('span', { class: 'wiz-voie-cap', text: `${tr('lvl.rank')} ${v.rank}${taken ? ` → ${now}` : ''}${capName ? ` · ${capName}` : ''}` }),
        el('div', { class: 'lvl-btns' }, [taken ? rm : null, add]),
        nextDef?.texte ? el('details', { class: 'cap-details' }, [
          el('summary', { text: `${tr('lvl.rank')} ${chk.rank} : ${nextDef.nom || ''}` }), capTextNode(nextDef),
        ]) : null,
      ]));
    });
    body.append(list, el('p', { class: 'wiz-info', text: tr('lvl.help') }));
  }
  render();
}
