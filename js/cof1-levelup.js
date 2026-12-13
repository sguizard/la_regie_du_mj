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
import { capTable } from './cof1-captable.js';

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

    // --- capacités : tableau Voies × rangs
    const left = points - picksCost(voies, picks);
    const rows = voies.map((v) => {
      const pv = voieParNom(pack, sheet.profilId, v.name);
      return { name: v.name, caps: v.caps, defs: [1, 2, 3, 4, 5].map((r) => pv?.capacites.find((c) => c.rang === r) || null) };
    });
    const cellState = (i, r) => {
      const base = voies[i].rank || 0;
      const taken = picks.filter((x) => x === i).length;
      if (r <= base) return { state: 'acquise' };
      if (r <= base + taken) return { state: 'session' };
      if (r > base + taken + 1) return { state: 'bloquee', reason: tr('captable.needPrev', { n: base + taken + 1 }) };
      const chk = canPick(voies, newLevel, points, picks, i);
      return chk.ok ? { state: 'dispo' } : { state: 'bloquee', reason: chk.reason };
    };
    const onCell = (i, r, state) => {
      if (state === 'dispo') picks = [...picks, i];
      else {
        // retirer le rang r retire aussi les rangs choisis au-dessus
        let drop = (voies[i].rank || 0) + picks.filter((x) => x === i).length - (r - 1);
        const kept = [];
        for (let k = picks.length - 1; k >= 0; k--) {
          if (picks[k] === i && drop > 0) { drop--; continue; }
          kept.unshift(picks[k]);
        }
        picks = kept;
      }
      render();
    };
    body.append(
      el('p', { class: 'floaty-sub', text: tr('lvl.capacities') }),
      capTable({ rows, cellState, onCell, budget: tr('lvl.points', { left, total: points }) }),
      el('p', { class: 'wiz-info', text: tr('lvl.help') }),
    );
  }
  render();
}
