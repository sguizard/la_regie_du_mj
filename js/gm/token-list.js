// La Régie du MJ — Copyright (C) 2026 Sébastien Guizard — GPL-3.0-or-later
// ===== Régie : liste des tokens (PV, init, ATK / DM) =====

import { isDmLike, sortTokens, atkText } from '../model/tokens.js';
import { clamp, $, el } from '../util.js';
import { t as tr } from '../i18n.js';
import * as sheets from '../sheets.js';
import { S } from './state.js';
import { askPrompt } from './ui.js';
import { thumbUrls } from './scene.js';
import { afterTokenEdit, openAppearanceMenu, toggleTokenProps, deleteTokens, setTokenHp, applySelectionUI } from './tokens.js';

// ---------------------------------------------------------------- ATK / DM
/** Signale une saisie hors format sans jamais la refuser : en pleine partie,
 *  mieux vaut une bordure orange qu'un champ qui se vide. */
export function markDmValidity(input) {
  input.classList.toggle('dm-odd', !isDmLike(input.value));
}

/** Copie triée de stage.tokens pour l'affichage (n'altère pas l'ordre de rendu). */
export function sortedTokens() { return sortTokens(S.stage.tokens, S.tlSort); }

export function tokenListRow(t) {
  const hasHp = t.hpMax > 0;
  const hp = t.hp ?? t.hpMax ?? 0;
  const ratio = hasHp ? clamp(hp / t.hpMax, 0, 1) : 0;
  const downed = hasHp && hp <= 0;
  const amount = () => Math.max(1, Math.round(+$('#tl-amount').value || 1));

  const row = el('div', {
    class: 'tl-row' + (t.type ? ' tl-' + t.type : '')
      + (S.stage.selectedIds.has(t.id) ? ' sel' : '') + (downed ? ' downed' : ''),
  });

  // initiative : « + init » si non définie, sinon champ éditable (aligné à droite)
  let init;
  if (t.initiative == null) {
    init = el('button', { class: 'tl-add tl-init-slot', text: tr('tokens.addInit'), title: tr('tokens.addInitTitle') });
    init.addEventListener('click', async (e) => {
      e.stopPropagation();
      const v = await askPrompt(tr('tokens.initPrompt'), { type: 'number', step: '1' });
      if (v !== null && v.trim() !== '') { t.initiative = Math.round(+v) || 0; afterTokenEdit(); }
    });
  } else {
    init = el('input', { class: 'tl-init tl-init-slot', type: 'number', step: '1', value: t.initiative, title: tr('tokens.initTitle') });
    init.addEventListener('click', (e) => e.stopPropagation());
    init.addEventListener('change', () => {
      t.initiative = init.value === '' ? null : Math.round(+init.value);
      if (S.stage.selectedTokenId === t.id) $('#tp-init').value = t.initiative ?? '';
      afterTokenEdit();
    });
  }

  // DEF : « + DEF » si non définie, sinon petit champ éditable
  let def;
  if (t.def == null) {
    def = el('button', { class: 'tl-add tl-def-slot', text: tr('tokens.addDef'), title: tr('tokens.addDefTitle') });
    def.addEventListener('click', async (e) => {
      e.stopPropagation();
      const v = await askPrompt(tr('tokens.defPrompt'), { type: 'number', step: '1' });
      if (v !== null && v.trim() !== '') { t.def = Math.round(+v) || 0; afterTokenEdit(); }
    });
  } else {
    def = el('span', { class: 'tl-def tl-def-slot', title: tr('tokens.defTitle') }, [
      el('span', { class: 'tl-def-lbl', text: 'DEF' }),
      (() => {
        const inp = el('input', { type: 'number', step: '1', value: t.def });
        inp.addEventListener('click', (e) => e.stopPropagation());
        inp.addEventListener('change', () => {
          t.def = inp.value === '' ? null : Math.round(+inp.value);
          if (S.stage.selectedTokenId === t.id) $('#tp-def').value = t.def ?? '';
          afterTokenEdit();
        });
        return inp;
      })(),
    ]);
  }

  // type : « + type » si non défini, sinon badge PJ/PNJ (clic = bascule)
  let badge;
  if (!t.type) {
    badge = el('button', { class: 'tl-add', text: tr('tokens.addType'), title: tr('tokens.addTypeTitle') });
    badge.addEventListener('click', (e) => { e.stopPropagation(); t.type = 'pnj'; afterTokenEdit(); });
  } else {
    const isPj = t.type === 'pj';
    badge = el('button', {
      class: 'tl-type ' + (isPj ? 'tl-type-pj' : 'tl-type-pnj'),
      text: isPj ? 'PJ' : 'PNJ', title: tr('tokens.toggleType'),
    });
    badge.addEventListener('click', (e) => {
      e.stopPropagation();
      t.type = isPj ? 'pnj' : 'pj';
      if (S.stage.selectedTokenId === t.id) $('#tp-type').value = t.type;
      afterTokenEdit();
    });
  }

  const swatch = (t.imageRef && thumbUrls.get(t.imageRef))
    ? el('img', { class: 'tl-swatch', src: thumbUrls.get(t.imageRef), alt: '', title: tr('tokens.chooseImage') })
    : el('span', { class: 'tl-swatch', title: tr('tokens.chooseImage') });
  if (!t.imageRef) swatch.style.background = t.color || '#c0392b';
  swatch.addEventListener('click', (e) => { e.stopPropagation(); openAppearanceMenu(t, swatch); });

  let name;
  if (t.label) {
    name = el('span', { class: 'tl-name', text: t.label, title: t.label });
  } else {
    name = el('button', { class: 'tl-name tl-add', text: tr('tokens.addName') });
    name.addEventListener('click', async (e) => {
      e.stopPropagation();
      const v = ((await askPrompt(tr('tokens.namePrompt'))) || '').trim();
      if (v) { t.label = v; afterTokenEdit(); }
    });
  }

  const gear = el('button', { class: 'tl-btn', text: '⚙', title: tr('tokens.configTitle') });
  gear.addEventListener('click', (e) => { e.stopPropagation(); toggleTokenProps(t); });

  const eye = el('button', {
    class: 'tl-btn tl-eye' + (t.visibleToPlayers ? ' on' : ''),
    text: '👁', title: t.visibleToPlayers ? tr('tokens.visibleYes') : tr('tokens.visibleNo'),
  });
  eye.addEventListener('click', (e) => {
    e.stopPropagation();
    t.visibleToPlayers = !t.visibleToPlayers;
    afterTokenEdit();
  });

  const del = el('button', { class: 'tl-x', text: '✕', title: tr('tokens.deleteTitle') });
  del.addEventListener('click', (e) => { e.stopPropagation(); deleteTokens([t.id]); });

  const line2 = el('div', { class: 'tl-line2' });
  line2.append(gear, eye);
  if (t.sheetId && sheets.getSheet(t.sheetId)) {
    const sh = el('button', { class: 'tl-btn', text: '📜', title: tr('sheets.openTitle') });
    sh.addEventListener('click', (e) => { e.stopPropagation(); sheets.openSheet(t.sheetId); });
    line2.append(sh);
  }
  line2.append(del);

  const hpWrap = el('span', { class: 'tl-hp' });
  if (hasHp) {
    const bar = el('span', { class: 'tl-hpbar' }, [el('i')]);
    bar.firstChild.style.width = `${ratio * 100}%`;
    bar.firstChild.style.background = ratio > 0.5 ? '#3a9d54' : (ratio > 0.25 ? '#c8922e' : '#c0392b');
    const cur = el('input', { class: 'tl-hp-cur', type: 'number', min: '0', value: hp });
    cur.addEventListener('click', (e) => e.stopPropagation());
    cur.addEventListener('change', () => setTokenHp(t, +cur.value));
    const dmg = el('button', { class: 'tl-btn', text: '−', title: tr('tokens.dmgTitle', { n: amount() }) });
    dmg.addEventListener('click', (e) => { e.stopPropagation(); setTokenHp(t, (t.hp ?? t.hpMax) - amount()); });
    const heal = el('button', { class: 'tl-btn', text: '+', title: tr('tokens.healTitle', { n: amount() }) });
    heal.addEventListener('click', (e) => { e.stopPropagation(); setTokenHp(t, (t.hp ?? 0) + amount()); });
    hpWrap.append(dmg, bar, cur, el('span', { class: 'tl-hp-max', text: `/ ${t.hpMax}` }), heal);
  } else {
    const add = el('button', { class: 'tl-add', text: tr('tokens.addHp') });
    add.addEventListener('click', async (e) => {
      e.stopPropagation();
      const raw = await askPrompt(tr('tokens.hpMaxPrompt'), { value: '10', type: 'number', min: '0', step: '1' });
      if (raw === null) return;
      const v = Math.max(0, Math.round(+raw || 0));
      if (v > 0) { t.hpMax = v; t.hp = v; afterTokenEdit(); }
    });
    hpWrap.append(add);
  }

  row.addEventListener('click', (e) => {
    if (e.ctrlKey || e.metaKey) {
      S.stage.toggleSelected(t.id);
    } else if (e.shiftKey && S.stage.selectedTokenId) {
      const order = sortedTokens();
      const a = order.findIndex((x) => x.id === S.stage.selectedTokenId);
      const b = order.findIndex((x) => x.id === t.id);
      if (a >= 0 && b >= 0) {
        const [lo, hi] = a < b ? [a, b] : [b, a];
        const anchor = S.stage.selectedTokenId;
        S.stage.setSelection([...new Set([...S.stage.selectedIds, ...order.slice(lo, hi + 1).map((x) => x.id)])]);
        S.stage.selectedTokenId = anchor;
      }
    } else {
      S.stage.selectOnly(t.id);
      S.stage.centerOn(t.pos);
    }
    applySelectionUI();
  });

  line2.append(hpWrap);
  row.append(badge, swatch, name, def, init, line2);

  // ATK / DM : troisième ligne, affichée seulement si l'un des deux est renseigné.
  // Pas de bouton « + » ici : la ligne d'un token neuf en compte déjà trois.
  if (t.atk != null || t.dm) {
    const line3 = el('div', { class: 'tl-line3' });

    if (t.atk != null) {
      // Texte libre : le bonus porte son signe, et une attaque multiple s'écrit
      // « +4 / +6 » — ce qu'un champ numérique rejetterait en silence.
      const inp = el('input', { class: 'tl-atk-inp', type: 'text', maxlength: '16', value: atkText(t.atk) });
      inp.addEventListener('click', (e) => e.stopPropagation());
      inp.addEventListener('change', () => {
        t.atk = inp.value.trim() || null;
        if (S.stage.selectedTokenId === t.id) $('#tp-atk').value = atkText(t.atk);
        afterTokenEdit();
      });
      line3.append(el('span', { class: 'tl-stat', title: tr('tokens.atkTitle') }, [
        el('span', { class: 'tl-stat-lbl', text: 'ATK' }), inp,
      ]));
    }

    if (t.dm) {
      const inp = el('input', { class: 'tl-dm-inp', type: 'text', maxlength: '16', value: t.dm });
      markDmValidity(inp);
      inp.addEventListener('click', (e) => e.stopPropagation());
      inp.addEventListener('input', () => markDmValidity(inp));
      inp.addEventListener('change', () => {
        t.dm = inp.value.trim() || null;
        if (S.stage.selectedTokenId === t.id) $('#tp-dm').value = t.dm ?? '';
        afterTokenEdit();
      });
      line3.append(el('span', { class: 'tl-stat tl-stat-dm', title: tr('tokens.dmTitle') }, [
        el('span', { class: 'tl-stat-lbl', text: 'DM' }), inp,
      ]));
    }

    row.append(line3);
  }
  return row;
}
