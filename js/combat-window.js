// La Régie du MJ — Copyright (C) 2026 Sébastien Guizard — GPL-3.0-or-later
// ===== Fenêtre « Ordre de combat » (combat.html) =====
// Affiche le suivi d'initiative de la scène ouverte dans la régie et lui
// renvoie les actions (tour suivant, initiative, PV…). La régie reste la
// source de vérité : chaque action repart d'elle sous forme de 'combatState'.
// Messages : voir js/gm/combat.js.

import { $, el } from './util.js';
import { t as tr, initI18n, applyI18n, getLang, setLang, availableLangs } from './i18n.js';
import { Bus } from './sync.js';

let bus = null;
let state = null;      // dernier 'combatState' reçu
let gmSeen = false;    // la régie a déjà répondu au moins une fois

const send = (cmd, extra = {}) => bus.send({ t: 'combatCmd', cmd, ...extra });

export function initCombatWindow() {
  initI18n();
  applyI18n(document);
  const sel = $('#lang-select');
  for (const l of availableLangs()) sel.append(el('option', { value: l, text: { fr: 'Français', en: 'English', es: 'Español' }[l] || l.toUpperCase() }));
  sel.value = getLang();
  sel.addEventListener('change', () => setLang(sel.value));
  window.addEventListener('langchange', () => { applyI18n(document); render(); });

  bus = new Bus();
  bus.on('combatState', (m) => { state = m; gmSeen = true; render(); });

  $('#cw-toggle').addEventListener('click', () => send('toggle'));
  $('#cw-prev').addEventListener('click', () => send('prev'));
  $('#cw-next').addEventListener('click', () => send('next'));
  $('#cw-players').addEventListener('click', () => send('players'));

  // raccourcis : Espace / → tour suivant, ← tour précédent (hors champs de saisie)
  document.addEventListener('keydown', (e) => {
    if (e.target instanceof HTMLInputElement || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === ' ' || e.key === 'ArrowRight') { e.preventDefault(); send('next'); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); send('prev'); }
  });

  // un champ quitté : on rattrape les mises à jour reçues pendant la saisie
  $('#cw-main').addEventListener('focusout', () => setTimeout(render, 0));

  bus.send({ t: 'combatHello' });
  // régie pas encore prête (ou fermée) : on redemande quelques fois
  let tries = 0;
  const retry = setInterval(() => {
    if (gmSeen || ++tries > 10) { clearInterval(retry); return; }
    bus.send({ t: 'combatHello' });
  }, 500);
  render();
}

/** Champ numérique qui n'envoie qu'au changement validé (Entrée ou sortie du champ). */
function numInput(cls, value, title, onSet) {
  const inp = el('input', { class: cls, type: 'number', step: '1', value: value ?? '', title });
  inp.addEventListener('change', () => onSet(inp.value));
  inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') inp.blur(); });
  return inp;
}

function swatch(color) {
  const sw = el('span', { class: 'init-swatch' });
  sw.style.background = color;
  return sw;
}

function row(t, current, selected) {
  const r = el('div', {
    class: 'cw-row' + (current ? ' current' : '') + (selected ? ' sel' : '') + (t.downed ? ' downed' : '') + (t.type ? ' tl-' + t.type : ''),
    title: tr('cw.select'),
  });
  const init = numInput('cw-init', t.initiative, tr('tokens.initTitle'), (v) => send('init', { id: t.id, value: v }));
  const name = el('div', { class: 'cw-name' }, [
    swatch(t.color),
    el('span', { class: 'cw-label', text: t.label || tr('misc.unnamed') }),
    t.type ? el('span', { class: 'cw-type', text: t.type === 'pj' ? 'PJ' : 'PNJ' }) : null,
  ].filter(Boolean));
  const conds = t.conditions.length
    ? el('div', { class: 'cw-conds' }, t.conditions.map((c) => el('span', { class: 'cw-cond', text: c })))
    : null;
  const main = el('div', { class: 'cw-mid' }, [name, conds].filter(Boolean));

  let hp;
  if (t.hpMax > 0) {
    const minus = el('button', { class: 'cw-hp-btn', text: '−', title: tr('cw.hpMinus') });
    const plus = el('button', { class: 'cw-hp-btn', text: '+', title: tr('cw.hpPlus') });
    minus.addEventListener('click', (e) => { e.stopPropagation(); send('hp', { id: t.id, value: (t.hp ?? 0) - 1 }); });
    plus.addEventListener('click', (e) => { e.stopPropagation(); send('hp', { id: t.id, value: (t.hp ?? 0) + 1 }); });
    const cur = numInput('cw-hp', t.hp, tr('cw.hp'), (v) => { if (v !== '') send('hp', { id: t.id, value: +v }); });
    hp = el('div', { class: 'cw-hpbox' }, [minus, cur, el('span', { class: 'cw-hpmax', text: '/ ' + t.hpMax }), plus]);
  } else {
    hp = el('div', { class: 'cw-hpbox cw-nohp', text: '—', title: tr('cw.noHp') });
  }
  for (const n of [init, hp]) n.addEventListener('click', (e) => e.stopPropagation());
  r.addEventListener('click', () => send('select', { id: t.id }));
  r.append(init, main, hp);
  return r;
}

function render() {
  const s = state;
  const status = $('#cw-status');
  const list = $('#cw-list');
  const box = $('#cw-others-box');
  const others = $('#cw-others');
  // pas de régie / pas de scène : un message, et rien d'actionnable
  let msg = '';
  if (!s) msg = tr('cw.waitingGm');
  else if (!s.hasScene) msg = tr('cw.noScene');
  status.textContent = msg;
  status.classList.toggle('hidden', !msg);
  const usable = !!s?.hasScene;
  $('#cw-scene').textContent = s?.sceneName || '';
  document.title = tr('cw.title') + (s?.sceneName ? ' — ' + s.sceneName : '');

  const toggle = $('#cw-toggle');
  toggle.disabled = !usable;
  toggle.textContent = s?.on ? tr('cw.stop') : tr('cw.start');
  toggle.classList.toggle('btn-primary', !s?.on);
  $('#cw-round').textContent = s?.on ? tr('combat.round', { n: s.round || 1 }) : tr('cw.off');
  const canNav = usable && s.on && s.list.length > 0;
  $('#cw-prev').disabled = !canNav;
  $('#cw-next').disabled = !canNav;
  $('#cw-players').disabled = !usable;
  $('#cw-players').classList.toggle('active', !!s?.showPlayers);

  // garde le champ en cours de saisie : on ne redessine pas sous les doigts
  const active = document.activeElement;
  if (active instanceof HTMLInputElement && list.contains(active)) return;

  list.innerHTML = '';
  others.innerHTML = '';
  box.classList.toggle('hidden', !usable || !s.others.length);
  if (!usable) return;
  if (!s.list.length) list.append(el('p', { class: 'cw-status', text: tr('combat.empty') }));
  const sel = new Set(s.selectedIds || []);
  for (const t of s.list) list.append(row(t, t.id === s.turnId, sel.has(t.id)));
  for (const t of s.others) {
    const b = el('div', { class: 'cw-other' }, [swatch(t.color), el('span', { class: 'cw-label', text: t.label || tr('misc.unnamed') })]);
    const inp = numInput('cw-init', null, tr('tokens.initPrompt'), (v) => { if (v !== '') send('init', { id: t.id, value: v }); });
    inp.placeholder = tr('cw.initShort');
    b.prepend(inp);
    others.append(b);
  }
}
