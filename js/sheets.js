// La Régie du MJ — Copyright (C) 2026 Sébastien Guizard — GPL-3.0-or-later
// ===== Fiches de personnage (Chroniques Oubliées Fantasy, 1re et 2e éd.) =====
//
// Une fiche vit dans son propre store IndexedDB (`sheets`), indépendante des
// scènes : un même PJ traverse toutes les cartes de la campagne. Un token s'y
// rattache par `token.sheetId`.
//
// Synchronisation fiche ↔ token(s) — champs partagés : nom, PV, PV max, DEF,
// initiative (+ type forcé à « PJ »). La règle est « la dernière modification
// gagne » :
//   - éditer la fiche réécrit tous les tokens liés de la scène ouverte ;
//   - éditer un token (PV, DEF…) remonte dans la fiche, puis redescend vers les
//     autres tokens liés à la même fiche ;
//   - ouvrir une scène aligne ses tokens liés sur la fiche (les PV perdus sur
//     une autre carte suivent donc le PJ).
//
// Ce module ne connaît pas la régie : gm.js lui passe des accesseurs à l'init.

import { $, el, uid, debounce } from './util.js';
import * as db from './db.js';
import { t as tr, initI18n, applyI18n, getLang, setLang, availableLangs } from './i18n.js';
import { Bus } from './sync.js';
import { askConfirm } from './gm/ui.js';
import { mod as cof1TableMod } from './model/cof1.js';
import { getPack, packSummary, importPackFile, removePack } from './cof1-rules.js';
import { computeSheet, voieParNom } from './model/cof1-sheet.js';
import { openWizard } from './cof1-wizard.js';
import { capTextNode, charHelp, charsHelpNode } from './cof1-captext.js';
import { profilDuPack } from './model/cof1-pack.js';
import { openLevelUp } from './cof1-levelup.js';
import { sheetPoints, undoLevelUp } from './model/cof1-level.js';
import { EQUIPABLE, inventoryEntry } from './model/cof1-items.js';
import { openItemPicker, itemStats, catLabel } from './cof1-items-ui.js';
import { libraryRowFromFile } from './token-frame.js';
import { MSG_LIBRARY, DEFAULT_COLOR, normalizeTemplate, openTokensWindow } from './library.js';

// ---------------------------------------------------------------- modèle
/** Caractéristiques par édition. COF2 : sept valeurs, chacune est directement
 *  le modificateur. COF1 : six valeurs de 3 à 20 environ, modificateur dérivé. */
export const EDITIONS = {
  cof1: { label: 'COF 1re éd.', chars: ['FOR', 'DEX', 'CON', 'INT', 'SAG', 'CHA'], scores: true, recovery: 'PR' },
  cof2: { label: 'COF 2e éd.', chars: ['AGI', 'CON', 'FOR', 'PER', 'CHA', 'INT', 'VOL'], scores: false, recovery: 'DR' },
};
/** Édition des nouvelles fiches : la table de Seb joue en COF1. */
export const DEFAULT_EDITION = 'cof1';

const VOIE_RANKS = 5;

/** Fiche vierge. Toutes les valeurs restent saisies à la main : aucune règle de
 *  calcul (DEF = 10 + AGI + armure…) n'est appliquée pour ce premier jet. */
export function blankSheet(edition = DEFAULT_EDITION) {
  return {
    id: uid('pc'),
    edition,
    name: '',
    player: '',
    portraitRef: null, // image du portrait : id d'une ligne du store `tokenLibrary`
    people: '',       // peuple (COF2) / race (COF1)
    profile: '',      // profil
    raceId: null,     // id de race / profil du pack de règles COF1 (listes déroulantes)
    profilId: null,
    armorDef: null,   // COF1 + pack : bonus de DEF d'armure / bouclier / divers,
    shieldDef: null,  // total des jets de Dé de vie des niveaux 2+ (bouton Calculer)
    defMisc: null,
    hpRolls: null,
    forced: {},
    levels: [],       // historique des montées de niveau (voir model/cof1-level.js)       // COF1 + pack : champs calculés saisis à la main ({ def: true }…)
    level: 1,
    chars: {},        // { AGI: 2, … } — modificateur (COF2) ou valeur (COF1)
    init: null,
    def: null,
    rd: null,         // réduction des dégâts (COF2)
    atkContact: '',
    atkDistance: '',
    atkMagic: '',
    speed: '',
    hp: null, hpMax: null,           // PV
    luck: null, luckMax: null,       // PC — points de chance
    recovery: null, recoveryMax: null, recoveryDie: '', // PR (COF1) / DR (COF2) — récupération
    mana: null, manaMax: null,       // PM — points de mana
    voies: [],        // [{ name, rank: 0..5, caps: ['', …×5] }]
    weapons: [],      // [{ name, atk, dm, notes }]
    items: [],        // inventaire (voir model/cof1-items.js) : { uid, itemId, nom, categorie, qte, equipe, … }
    equipment: '',
    wealth: '',
    notes: '',
    updatedAt: Date.now(),
  };
}

/** Complète une fiche lue (sauvegarde ancienne ou import) avec les champs manquants. */
export function normalizeSheet(raw) {
  const base = blankSheet(EDITIONS[raw?.edition] ? raw.edition : DEFAULT_EDITION);
  const s = { ...base, ...(raw || {}) };
  if (!s.id) s.id = base.id;
  s.chars = { ...(raw?.chars || {}) };
  s.forced = { ...(raw?.forced || {}) };
  s.levels = Array.isArray(raw?.levels) ? raw.levels : [];
  s.voies = (Array.isArray(raw?.voies) ? raw.voies : []).map((v) => ({
    name: v?.name || '',
    rank: Math.max(0, Math.min(VOIE_RANKS, Math.round(+v?.rank || 0))),
    caps: Array.from({ length: VOIE_RANKS }, (_, i) => v?.caps?.[i] || ''),
  }));
  s.weapons = (Array.isArray(raw?.weapons) ? raw.weapons : []).map((w) => ({
    name: w?.name || '', atk: w?.atk || '', dm: w?.dm || '', notes: w?.notes || '',
  }));
  s.items = (Array.isArray(raw?.items) ? raw.items : [])
    .filter((it) => it && typeof it.nom === 'string' && it.nom)
    .map((it) => ({ ...it, uid: it.uid || uid('it'), qte: Math.max(1, Math.round(+it.qte || 1)), equipe: !!it.equipe }));
  return s;
}

/** Modificateur COF1, d'après la table du livre (voir model/cof1.js). */
export function cof1Mod(score) {
  if (score == null || score === '' || !Number.isFinite(+score)) return null;
  return cof1TableMod(+score);
}

const signed = (v) => (v == null || v === '' ? '' : (+v >= 0 ? '+' : '') + v);

// ---------------------------------------------------------------- lien token ↔ fiche
// Le token stocke `hp`/`hpMax`/`def`/`initiative`/`label` ; la fiche
// `hp`/`hpMax`/`def`/`init`/`name`. Table de correspondance :
const LINK = [
  ['label', 'name'],
  ['hp', 'hp'],
  ['hpMax', 'hpMax'],
  ['def', 'def'],
  ['initiative', 'init'],
];

/** Copie les champs partagés de la fiche vers le token. Renvoie true si le token a changé. */
export function applySheetToToken(sheet, token) {
  let changed = false;
  for (const [tk, sk] of LINK) {
    let v = sheet[sk] ?? null;
    if (tk === 'label') v = (v || '').slice(0, 24);
    if ((token[tk] ?? null) !== v) { token[tk] = v; changed = true; }
  }
  if (!(token.hpMax > 0)) { token.hpMax = null; token.hp = null; }
  if (token.type !== 'pj') { token.type = 'pj'; changed = true; }
  return changed;
}

// ---------------------------------------------------------------- état du module
let sheets = [];          // toutes les fiches, triées par nom
let editing = null;       // fiche ouverte dans le panneau
let ctx = null;           // accesseurs fournis par gm.js

const byName = (a, b) => (a.name || '￿').localeCompare(b.name || '￿', 'fr', { numeric: true });

export function allSheets() { return sheets; }
export function getSheet(id) { return sheets.find((s) => s.id === id) || null; }

async function saveSheet(s) {
  s.updatedAt = Date.now();
  await db.put('sheets', s);
  bus?.send({ t: MSG_SHEET, id: s.id, from: INSTANCE });
}

// ---------------------------------------------------------------- fenêtre séparée
// Une fiche peut s'ouvrir seule dans sheet.html?id=… (fenêtre « mjtb_sheet »).
// Les deux fenêtres lisent la même base ; chaque enregistrement est annoncé par
//   { t:'sheetSaved', id, from, deleted? }
// et l'autre fenêtre relit la fiche (la régie réaligne alors les tokens liés).
export const MSG_SHEET = 'sheetSaved';
export const SHEET_WINDOW_NAME = 'mjtb_sheet';
//   { t:'sheetToken', sheetId, tplId }   fenêtre -> régie : poser / mettre à jour le token
//   { t:'sheetTokenDone', sheetId, result }  régie -> fenêtre : 'placed' | 'updated' | 'noScene' | 'error'
const MSG_SHEET_TOKEN = 'sheetToken';
const MSG_SHEET_TOKEN_DONE = 'sheetTokenDone';
const SHEET_WINDOW_FEATURES = 'popup,width=900,height=1000';
const INSTANCE = uid('win');
let bus = null;           // canal de synchro (régie : celui de la régie ; fenêtre : le sien)
let standalone = false;   // vrai dans sheet.html

/** Ouvre (ou ramène devant) la fenêtre séparée sur une fiche. */
export function openSheetWindow(id) {
  const w = window.open(`sheet.html?id=${encodeURIComponent(id)}`, SHEET_WINDOW_NAME, SHEET_WINDOW_FEATURES);
  w?.focus?.();
  return w;
}

/** Une autre fenêtre a enregistré (ou supprimé) une fiche : on la relit. */
async function onRemoteSheet(m) {
  if (!m?.id || m.from === INSTANCE) return;
  const row = m.deleted ? null : await db.get('sheets', m.id);
  const fresh = row ? normalizeSheet(row) : null;
  const i = sheets.findIndex((x) => x.id === m.id);
  // on garde le même objet : les champs déjà affichés y restent branchés
  if (fresh && i >= 0) Object.assign(sheets[i], fresh);
  else if (fresh) sheets.push(fresh);
  else if (i >= 0) sheets.splice(i, 1);
  sheets.sort(byName);
  const wasEditing = editing?.id === m.id;
  if (wasEditing) editing = fresh ? getSheet(m.id) : null;
  if (!standalone && ctx) {
    let changed = false;
    for (const t of ctx.getTokens()) {
      if (t.sheetId !== m.id) continue;
      if (!fresh) { delete t.sheetId; changed = true; } else if (applySheetToToken(fresh, t)) changed = true;
    }
    if (changed) ctx.onTokensChanged();
  }
  renderList();
  if (wasEditing) {
    const host = $('#sheets-editor');
    const typing = document.hasFocus() && !!host?.contains(document.activeElement);
    renderEditor({ keepFocus: !!typing });
  }
  if (standalone) updateWindowTitle();
}

function updateWindowTitle() {
  document.title = (editing?.name || tr('misc.unnamed')) + ' — ' + tr('sheets.title');
}

/** Point d'entrée de sheet.html : une seule fiche, synchronisée avec la régie. */
export async function initSheetWindow() {
  initI18n();
  applyI18n(document);
  standalone = true;
  document.body.classList.add('sheet-window');
  const sel = $('#lang-select');
  if (sel) {
    for (const l of availableLangs()) sel.append(el('option', { value: l, text: { fr: 'Français', en: 'English', es: 'Español' }[l] || l.toUpperCase() }));
    sel.value = getLang();
    sel.addEventListener('change', () => setLang(sel.value));
  }
  ctx = { getTokens: () => [], onTokensChanged: () => {}, askConfirm };
  await db.openDB();
  bus = new Bus();
  bus.on(MSG_SHEET, onRemoteSheet);
  bus.on(MSG_SHEET_TOKEN_DONE, (m) => {
    if (m?.sheetId !== editing?.id) return;
    portraitMsg = tr('portrait.' + m.result);
    renderEditor();
  });
  sheets = (await db.getAll('sheets')).map(normalizeSheet).sort(byName);
  editing = getSheet(new URLSearchParams(location.search).get('id'));
  window.addEventListener('langchange', () => { applyI18n(document); renderEditor(); updateWindowTitle(); });
  renderEditor();
  updateWindowTitle();
}
const saveDebounced = debounce(() => editing && saveSheet(editing), 250);
/** Toute modification de la fiche ouverte : recalcul COF1 puis enregistrement différé. */
function saveEditingSoon() {
  autoCalc();
  saveDebounced();
}

/**
 * @param {object} c
 * @param {() => object[]} c.getTokens       tokens de la scène ouverte
 * @param {() => void} c.onTokensChanged     redessine + enregistre la scène (sans repasser par pullFromTokens)
 * @param {(msg:string) => Promise<boolean>} c.askConfirm
 * @param {(id:string) => string|null} c.thumbUrl  vignette d'une image de la bibliothèque
 */
export async function initSheets(c) {
  ctx = c;
  bus = c.bus || null;
  bus?.on(MSG_SHEET, onRemoteSheet);
  // la fenêtre séparée demande de créer / mettre à jour le token d'une fiche
  bus?.on(MSG_SHEET_TOKEN, async (m) => {
    const tpl = m?.tplId && await db.get('templates', m.tplId);
    const result = tpl ? await tokenForSheet(normalizeTemplate(tpl)) : 'error';
    bus.send({ t: MSG_SHEET_TOKEN_DONE, sheetId: m.sheetId, result });
  });
  await reloadSheets();
  $('#btn-sheets').addEventListener('click', () => toggleSheetsPanel());
  $('#sheets-close').addEventListener('click', () => setSheetsOpen(false));
  $('#sheets-new').addEventListener('click', () => createSheet());
  window.addEventListener('langchange', () => { renderList(); renderEditor(); renderRules(); });
}

export async function reloadSheets() {
  sheets = (await db.getAll('sheets')).map(normalizeSheet).sort(byName);
  if (editing) editing = getSheet(editing.id);
  renderList();
  renderEditor();
}

// ---------------------------------------------------------------- synchro avec la scène
/** À l'ouverture d'une scène : aligne les tokens liés sur leur fiche, et
 *  détache ceux dont la fiche a été supprimée. Renvoie true si un token a changé. */
export function syncSceneTokens(tokens) {
  let changed = false;
  for (const t of tokens) {
    if (!t.sheetId) continue;
    const s = getSheet(t.sheetId);
    if (!s) { delete t.sheetId; changed = true; continue; }
    if (applySheetToToken(s, t)) changed = true;
  }
  return changed;
}

/** Après l'édition d'un token : remonte dans la fiche les champs partagés qui
 *  diffèrent, puis redescend la fiche vers les autres tokens liés. */
export function pullFromTokens(tokens) {
  const touched = new Set();
  for (const t of tokens) {
    const s = t.sheetId && getSheet(t.sheetId);
    if (!s) continue;
    for (const [tk, sk] of LINK) {
      const tv = t[tk] ?? null;
      const sv = s[sk] ?? null;
      // un nom de token tronqué à 24 caractères ne doit pas raccourcir la fiche
      if (tk === 'label' && (sv || '').slice(0, 24) === (tv || '')) continue;
      if (tv !== sv) { s[sk] = tv; touched.add(s); }
    }
  }
  if (!touched.size) return false;
  for (const s of touched) {
    for (const t of tokens) if (t.sheetId === s.id) applySheetToToken(s, t);
    saveSheet(s);
  }
  sheets.sort(byName);
  renderList();
  if (editing && touched.has(editing)) renderEditor({ keepFocus: true });
  return true;
}

/** Lie un token à une fiche (ou le détache si `sheetId` est vide). Au moment du
 *  lien, la fiche fait foi, sauf pour ce qu'elle n'a pas encore : un PJ créé
 *  depuis un token garde ses PV, sa DEF, etc. */
export async function linkToken(token, sheetId) {
  if (!sheetId) { delete token.sheetId; return; }
  const s = getSheet(sheetId);
  if (!s) return;
  let fill = false;
  for (const [tk, sk] of LINK) {
    if ((s[sk] == null || s[sk] === '') && token[tk] != null && token[tk] !== '') { s[sk] = token[tk]; fill = true; }
  }
  if (!s.atkContact && token.atk != null) { s.atkContact = String(token.atk); fill = true; }
  if (fill) await saveSheet(s);
  token.sheetId = s.id;
  applySheetToToken(s, token);
  sheets.sort(byName);
  renderList();
}

/** Crée une fiche à partir d'un token (nom, PV, DEF, initiative, ATK) et l'y lie. */
export async function createSheetFromToken(token) {
  const s = blankSheet();
  sheets.push(s);
  await saveSheet(s);
  await linkToken(token, s.id);
  return s;
}

// ---------------------------------------------------------------- panneau
export function setSheetsOpen(open) {
  $('#sheets-panel').classList.toggle('hidden', !open);
  $('#btn-sheets').classList.toggle('active', open);
  if (open) { renderList(); renderEditor(); renderRules(); }
}
function toggleSheetsPanel() {
  setSheetsOpen($('#sheets-panel').classList.contains('hidden'));
}

/** Ouvre le panneau sur une fiche donnée. */
export function openSheet(id) {
  editing = getSheet(id);
  setSheetsOpen(true);
}

async function createSheet() {
  const s = blankSheet(sheets[0]?.edition || DEFAULT_EDITION);
  s.name = tr('sheets.newName');
  sheets.push(s);
  sheets.sort(byName);
  await saveSheet(s);
  editing = s;
  renderList();
  renderEditor();
  $('#sheets-editor [data-field="name"]')?.select();
}

/** Nouvelle fiche à partir des choix de l'assistant de création COF1. */
async function createFromWizard(fields) {
  const s = normalizeSheet({ ...blankSheet('cof1'), ...fields });
  sheets.push(s);
  sheets.sort(byName);
  editing = s;
  autoCalc();
  await saveSheet(s);
  renderList();
  renderEditor();
}

async function deleteSheet(s) {
  if (!(await ctx.askConfirm(tr('sheets.confirmDelete', { name: s.name || tr('misc.unnamed') })))) return;
  await db.del('sheets', s.id);
  bus?.send({ t: MSG_SHEET, id: s.id, from: INSTANCE, deleted: true });
  sheets = sheets.filter((x) => x !== s);
  if (editing === s) editing = null;
  let changed = false;
  for (const t of ctx.getTokens()) if (t.sheetId === s.id) { delete t.sheetId; changed = true; }
  if (changed) ctx.onTokensChanged();
  renderList();
  renderEditor();
}

function renderList() {
  const host = $('#sheets-list');
  if (!host) return;
  host.innerHTML = '';
  if (!sheets.length) {
    host.append(el('p', { class: 'tl-empty', text: tr('sheets.empty') }));
    return;
  }
  const onScene = new Set((ctx?.getTokens() || []).map((t) => t.sheetId).filter(Boolean));
  for (const s of sheets) {
    const hp = s.hpMax > 0 ? ` · ${s.hp ?? s.hpMax}/${s.hpMax} PV` : '';
    const sub = [s.profile, s.level ? `niv. ${s.level}` : ''].filter(Boolean).join(' ') + hp;
    const row = el('button', { class: 'sh-item' + (s === editing ? ' sel' : '') }, [
      el('span', { class: 'sh-item-name', text: s.name || tr('misc.unnamed') }),
      onScene.has(s.id) ? el('span', { class: 'sh-item-onmap', text: '⛃', title: tr('sheets.onMap') }) : null,
      el('span', { class: 'sh-item-sub', text: sub }),
    ]);
    row.addEventListener('click', () => { editing = s; renderList(); renderEditor(); });
    host.append(row);
  }
}

// ---------------------------------------------------------------- pack de règles COF1
let rulesError = '';

/** Encadré « Règles COF1 » sous la liste : état du pack, import, retrait. */
function renderRules() {
  const host = $('#sheets-rules');
  if (!host) return;
  host.innerHTML = '';
  const sum = packSummary(getPack());
  const file = el('input', { type: 'file', accept: '.json,application/json', class: 'hidden' });
  file.addEventListener('change', async () => {
    const f = file.files?.[0];
    if (!f) return;
    const res = await importPackFile(f);
    rulesError = res.ok ? '' : tr('sheets.rulesError', { errors: res.erreurs.slice(0, 5).join('\n') });
    renderRules();
    if (res.ok) renderEditor();
  });
  const imp = el('button', { class: 'btn btn-small', text: tr(sum ? 'sheets.rulesReplace' : 'sheets.rulesImport') });
  imp.addEventListener('click', () => file.click());
  const buttons = [imp, file];
  /** @type {HTMLElement|null} */
  let wiz = null;
  if (sum) {
    wiz = el('button', { class: 'btn btn-small btn-primary btn-block', text: tr('wiz.open') });
    wiz.addEventListener('click', () => openWizard(getPack(), createFromWizard));
    const rm = el('button', { class: 'btn btn-small', text: tr('sheets.rulesRemove') });
    rm.addEventListener('click', async () => {
      if (!(await ctx.askConfirm(tr('sheets.rulesConfirmRemove')))) return;
      removePack();
      renderRules();
      renderEditor();
    });
    buttons.push(rm);
  }
  host.append(...[
    el('p', { class: 'floaty-sub', text: tr('sheets.rules') }),
    el('p', { class: 'sh-hint', text: sum ? tr('sheets.rulesLoaded', sum) : tr('sheets.rulesNone'), title: tr('sheets.rulesHelp') }),
    rulesError ? el('p', { class: 'sh-hint sh-rules-err', text: rulesError }) : null,
    el('div', { class: 'sh-rules-btns' }, buttons),
    wiz,
  ].filter(Boolean));
}

// ---------------------------------------------------------------- éditeur
/** Champ lié à `editing[key]`. `num` : entier ou null. */
function field(key, { label, num = false, wide = false, ph = '', maxlength } = {}) {
  const s = editing;
  const inp = el('input', {
    type: num ? 'number' : 'text', step: num ? '1' : null, value: s[key] ?? '',
    placeholder: ph, 'data-field': key, maxlength,
  });
  inp.addEventListener('input', () => {
    s[key] = num ? (inp.value === '' ? null : Math.round(+inp.value)) : inp.value;
    markForced(key, inp);
    onSheetEdited(LINK.some(([, sk]) => sk === key));
  });
  decorateCalc(key, inp);
  return el('label', { class: 'ctl' + (wide ? ' sh-wide' : '') }, [el('span', { text: label }), inp]);
}

/**
 * Race ou profil : liste déroulante du pack de règles COF1 s'il est chargé (la
 * fiche garde le nom affiché dans `key` et l'identifiant du pack dans `idKey`),
 * sinon champ libre. Une valeur saisie avant l'import reste proposée.
 * @param {'people'|'profile'} key @param {'raceId'|'profilId'} idKey @param {'races'|'profils'} list
 */
function packSelect(key, idKey, list, label) {
  const s = editing;
  const pack = s.edition === 'cof1' ? getPack() : null;
  if (!pack) return field(key, { label });
  const items = [...pack[list]].sort((a, b) => (a.nom || a.id).localeCompare(b.nom || b.id, 'fr'));
  const sel = el('select', { 'data-field': key });
  sel.append(el('option', { value: '', text: '—' }));
  for (const it of items) sel.append(el('option', { value: it.id, text: it.nom || it.id }));
  const known = items.find((it) => it.id === s[idKey]) || items.find((it) => (it.nom || it.id) === s[key]);
  if (known) sel.value = known.id;
  else if (s[key]) {
    sel.append(el('option', { value: '__free', text: s[key] }));
    sel.value = '__free';
  }
  sel.addEventListener('change', () => {
    if (sel.value === '__free') return;
    const it = items.find((x) => x.id === sel.value);
    s[idKey] = it ? it.id : null;
    s[key] = it ? (it.nom || it.id) : '';
    onSheetEdited(false);
    renderListSoon();
    renderEditor();
  });
  return el('label', { class: 'ctl' }, [el('span', { text: label }), sel]);
}

// ---------------------------------------------------------------- calcul automatique COF1
// Avec un pack chargé, une race et un profil : Init., DEF, PV max et attaques se
// recalculent à chaque saisie. Taper une autre valeur dans un de ces champs la
// « force » (bonus de sort, décision du MJ…) ; le vider rend la main au calcul.
const CALC_KEYS = ['init', 'def', 'hpMax', 'atkContact', 'atkDistance', 'atkMagic'];
let lastCalc = null;   // { id, result } du dernier calcul de la fiche ouverte

function calcActive(s = editing) {
  return !!(s && s.edition === 'cof1' && s.raceId && s.profilId && getPack());
}

/** Recalcule la fiche ouverte et met à jour les champs non forcés (et les tokens liés). */
function autoCalc() {
  const s = editing;
  if (!calcActive(s)) { lastCalc = null; return; }
  const r = computeSheet(getPack(), s);
  lastCalc = r ? { id: s.id, result: r } : null;
  if (!r) return;
  const hadFullHp = s.hp == null || s.hp === s.hpMax;
  let linked = false;
  for (const k of CALC_KEYS) {
    if (s.forced?.[k] || s[k] === r.values[k]) continue;
    s[k] = r.values[k];
    if (LINK.some(([, sk]) => sk === k)) linked = true;
  }
  if (hadFullHp && s.hp !== s.hpMax) { s.hp = s.hpMax; linked = true; }
  const host = $('#sheets-editor');
  for (const k of [...CALC_KEYS, 'hp']) {
    const inp = host?.querySelector(`[data-field="${k}"]`);
    if (inp && document.activeElement !== inp) inp.value = s[k] ?? '';
  }
  const rep = host?.querySelector('.sh-calc-report');
  if (rep) rep.textContent = calcReportText(r);
  if (linked && ctx) {
    let changed = false;
    for (const t of ctx.getTokens()) if (t.sheetId === s.id && applySheetToToken(s, t)) changed = true;
    if (changed) ctx.onTokensChanged();
    renderListSoon();
  }
}

/** Saisie dans un champ calculé : forcé s'il est rempli, rendu au calcul s'il est vidé. */
function markForced(key, inp) {
  if (!CALC_KEYS.includes(key) || !calcActive()) return;
  const s = editing;
  s.forced = s.forced || {};
  if (inp.value === '') delete s.forced[key];
  else s.forced[key] = true;
  decorateCalc(key, inp);
}

function decorateCalc(key, inp) {
  if (!CALC_KEYS.includes(key)) return;
  const on = calcActive();
  const forced = on && !!editing.forced?.[key];
  inp.classList.toggle('sh-auto', on && !forced);
  inp.classList.toggle('sh-forced', forced);
  inp.title = !on ? '' : forced ? tr('sheets.calcForced') : tr('sheets.calcAuto');
}

function calcReportText(r) {
  const notes = [tr('sheets.calcDone', {
    hp: `${r.detail.pv.deVie1} (d${r.detail.deVie}) + ${r.detail.pv.jets} + ${r.detail.pv.bonusCon} CON + ${r.detail.pv.effets}`,
    def: `10 ${fmt(r.detail.def.modDex)} DEX + ${r.detail.def.armure} + ${r.detail.def.bouclier} + ${r.detail.def.divers} + ${r.detail.def.effets}`,
  })];
  if (r.caracsManquantes.length) notes.push(tr('sheets.calcMissingChars', { list: r.caracsManquantes.join(', ') }));
  if (r.jetsManquants) notes.push(tr('sheets.calcMissingRolls'));
  if (r.voiesInconnues.length) notes.push(tr('sheets.calcUnknownVoies', { list: r.voiesInconnues.join(', ') }));
  return notes.join('\n');
}

/** Capacités dont le texte est déplié dans la fiche (« voieId/rang »). */
const openCaps = new Set();
/** Encart de description des carac. déplié. */
let showCharsHelp = false;

/** COF1 + pack : points de capacité, montée de niveau, annulation du dernier niveau. */
function levelBlock() {
  const s = editing;
  const pts = sheetPoints(s);
  const up = el('button', { class: 'btn btn-small btn-primary', text: tr('lvl.button') });
  up.addEventListener('click', () => openLevelUp(getPack(), s, (fields) => {
    Object.assign(s, fields);
    saveEditingSoon();
    renderList();
    renderEditor();
  }));
  const btns = [up];
  const last = s.levels[s.levels.length - 1];
  if (last) {
    const undo = el('button', { class: 'btn btn-small', text: tr('lvl.undo', { n: last.level }) });
    undo.addEventListener('click', async () => {
      if (!(await ctx.askConfirm(tr('lvl.confirmUndo', { n: last.level })))) return;
      const f = undoLevelUp(s);
      if (!f) return;
      Object.assign(s, f);
      saveEditingSoon();
      renderList();
      renderEditor();
    });
    btns.push(undo);
  }
  return el('div', { class: 'sh-level' }, [
    el('p', { class: 'sh-hint' + (pts.remaining < 0 ? ' sh-rules-err' : ''), text: tr('lvl.pointsLeft', { left: pts.remaining, budget: pts.budget }) }),
    el('div', { class: 'sh-rules-btns' }, btns),
  ]);
}

/** COF1 + pack : saisies utiles au calcul et compte rendu. */
function rulesCalcBlock() {
  const s = editing;
  const active = calcActive(s);
  return el('div', { class: 'sh-calc' }, [
    el('div', { class: 'sh-grid' }, [
      invLocked(field('armorDef', { label: tr('sheets.armorDef'), num: true, ph: '+5' }), 'armure'),
      invLocked(field('shieldDef', { label: tr('sheets.shieldDef'), num: true, ph: '+2' }), 'bouclier'),
      field('defMisc', { label: tr('sheets.defMisc'), num: true }),
      field('hpRolls', { label: tr('sheets.hpRolls'), num: true }),
    ]),
    el('p', { class: 'sh-hint sh-calc-report', text: active
      ? (lastCalc?.id === s.id ? calcReportText(lastCalc.result) : '')
      : tr('sheets.calcNeedRace') }),
  ]);
}
/** Champ armure / bouclier grisé quand l'inventaire fournit la valeur. */
function invLocked(label, cat) {
  const r = lastCalc?.id === editing.id ? lastCalc.result : null;
  if (r?.defDepuisInventaire?.[cat]) {
    const inp = label.querySelector('input');
    inp.disabled = true;
    inp.value = String(r.detail.def[cat] ?? '');
    label.title = tr('items.fromInventory');
  }
  return label;
}

/** Ouvre le catalogue ; les objets choisis vont dans l'inventaire. Depuis la
 *  section Armes (`weapon`), l'arme ajoutée est directement équipée. */
function pickItems({ weapon = false } = {}) {
  const s = editing;
  openItemPicker(s.edition === 'cof1' ? getPack() : null, (item, n) => {
    const same = !EQUIPABLE.includes(item.categorie) && s.items.find((x) => x.itemId === item.id);
    if (same) same.qte += n;
    else s.items.push({ ...inventoryEntry(item, uid('it'), n), equipe: weapon && item.categorie === 'arme' });
    saveEditingSoon();
    renderEditor();
  }, { categorie: weapon ? 'arme' : '' });
}

// ---------------------------------------------------------------- portrait et token
// Le portrait est une image de la bibliothèque de tokens (store `tokenLibrary`,
// source conservée + version cadrée en disque) : il part donc avec les
// sauvegardes et le dossier de campagne comme les autres images, et sert tel
// quel d'image au token du PJ. « Créer le token » enregistre un modèle lié à la
// fiche (sheetId) dans la bibliothèque, puis le pose sur la carte ouverte — ou
// met à jour les tokens déjà liés.
const portraitUrls = new Map(); // id -> objectURL de l'image affichée
let portraitMsg = '';

async function portraitUrl(id) {
  if (portraitUrls.has(id)) return portraitUrls.get(id);
  const row = await db.get('tokenLibrary', id);
  const blob = row?.sourceBlob || row?.imageBlob;
  const url = blob ? URL.createObjectURL(blob) : null;
  if (url) portraitUrls.set(id, url);
  return url;
}

/** Modèle de bibliothèque lié à la fiche, créé ou mis à jour (non posé). */
async function sheetTemplate(s) {
  const old = (await db.getAll('templates')).find((t) => t.sheetId === s.id);
  const base = normalizeTemplate(old || { id: uid('tpl'), color: DEFAULT_COLOR });
  const tpl = {
    ...base,
    name: s.name || tr('misc.unnamed'),
    type: 'pj',
    imageRef: s.portraitRef || base.imageRef,
    initiative: s.init ?? null,
    def: s.def ?? null,
    hpMax: s.hpMax || null,
    sheetId: s.id,
  };
  await db.put('templates', tpl);
  return tpl;
}

/** Régie : tokens liés mis à jour (image, valeurs), ou un nouveau token posé. */
async function tokenForSheet(tpl) {
  await ctx.libraryChanged?.(tpl.imageRef ? [tpl.imageRef] : []);
  const sheet = getSheet(tpl.sheetId);
  const linked = ctx.getTokens().filter((t) => t.sheetId === tpl.sheetId);
  if (linked.length) {
    for (const t of linked) {
      if (tpl.imageRef) t.imageRef = tpl.imageRef;
      if (sheet) applySheetToToken(sheet, t);
    }
    ctx.onTokensChanged();
    return 'updated';
  }
  if (!ctx.placeTemplate) return 'noScene';
  // PV courants de la fiche, pas le maximum du modèle
  const over = sheet ? { hp: sheet.hp ?? sheet.hpMax ?? null } : {};
  return (await ctx.placeTemplate(tpl, over)) ? 'placed' : 'noScene';
}

function portraitBlock() {
  const s = editing;
  const img = el('img', { class: 'sh-portrait-img', alt: '' });
  const frame = el('div', { class: 'sh-portrait-frame' + (s.portraitRef ? '' : ' empty') }, [
    s.portraitRef ? img : el('span', { text: '👤' }),
  ]);
  if (s.portraitRef) portraitUrl(s.portraitRef).then((u) => { if (u) img.src = u; });

  const setPortrait = (id) => {
    s.portraitRef = id;
    portraitMsg = '';
    saveEditingSoon();
    renderEditor();
  };
  const file = el('input', { type: 'file', accept: 'image/*', class: 'hidden' });
  file.addEventListener('change', async () => {
    const f = file.files?.[0];
    if (!f) return;
    const row = await libraryRowFromFile(f, s.name || f.name.replace(/\.[a-z0-9]+$/i, ''));
    await db.put('tokenLibrary', row);
    bus?.send({ t: MSG_LIBRARY, changedImages: [row.id] });
    setPortrait(row.id);
  });
  const pick = el('button', { class: 'btn btn-small', text: tr(s.portraitRef ? 'portrait.change' : 'portrait.import') });
  pick.addEventListener('click', () => file.click());
  const btns = [pick, file];

  // image d'un token lié sur la carte ouverte (régie seulement)
  const linkedImg = ctx?.getTokens().find((t) => t.sheetId === s.id && t.imageRef && t.imageRef !== s.portraitRef)?.imageRef;
  if (linkedImg) {
    const b = el('button', { class: 'btn btn-small', text: tr('portrait.fromToken') });
    b.addEventListener('click', () => setPortrait(linkedImg));
    btns.push(b);
  }
  if (s.portraitRef) {
    const rm = el('button', { class: 'btn btn-small', text: tr('portrait.remove'), title: tr('portrait.removeTitle') });
    rm.addEventListener('click', () => setPortrait(null));
    btns.push(rm);
  }
  const mk = el('button', { class: 'btn btn-small btn-primary', text: tr('portrait.makeToken'), title: tr('portrait.makeTokenTitle') });
  mk.addEventListener('click', async () => {
    await saveSheet(s);
    const tpl = await sheetTemplate(s);
    if (standalone) {
      bus?.send({ t: MSG_LIBRARY, changedImages: tpl.imageRef ? [tpl.imageRef] : [] });
      bus?.send({ t: MSG_SHEET_TOKEN, sheetId: s.id, tplId: tpl.id });
      portraitMsg = tr('portrait.sent');
    } else {
      portraitMsg = tr('portrait.' + await tokenForSheet(tpl));
    }
    renderEditor();
  });
  btns.push(mk);
  const reframe = el('button', { class: 'btn btn-small hidden', text: tr('portrait.reframe'), title: tr('portrait.reframeTitle') });
  db.getAll('templates').then((all) => {
    const tpl = all.find((t) => t.sheetId === s.id);
    if (!tpl) return;
    reframe.classList.remove('hidden');
    reframe.addEventListener('click', () => openTokensWindow(tpl.id));
  });
  btns.push(reframe);

  return el('div', { class: 'sh-portrait' }, [
    frame,
    el('div', { class: 'sh-portrait-side' }, [
      el('div', { class: 'sh-rules-btns' }, btns),
      portraitMsg ? el('p', { class: 'sh-hint', text: portraitMsg }) : null,
    ].filter(Boolean)),
  ]);
}

/** Inventaire structuré : objets du catalogue, quantité, équipé. */
function inventoryBlock() {
  const s = editing;
  const rows = el('div', { class: 'sh-rows sh-inv' });
  if (!s.items.length) rows.append(el('p', { class: 'sh-hint', text: tr('items.empty') }));
  s.items.forEach((it, i) => {
    const qte = el('input', { type: 'number', min: '1', step: '1', value: it.qte, class: 'sh-inv-qte', title: tr('items.qty') });
    qte.addEventListener('input', () => { it.qte = Math.max(1, Math.round(+qte.value || 1)); saveEditingSoon(); });
    let eq = null;
    if (EQUIPABLE.includes(it.categorie)) {
      const box = el('input', { type: 'checkbox' });
      box.checked = it.equipe;
      box.addEventListener('change', () => {
        // une seule armure et un seul bouclier portés à la fois
        if (box.checked && it.categorie !== 'arme') for (const o of s.items) if (o.categorie === it.categorie) o.equipe = false;
        it.equipe = box.checked;
        saveEditingSoon();
        renderEditor();
      });
      eq = el('label', { class: 'sh-inv-eq', title: tr('items.equipTitle') }, [box, el('span', { text: tr('items.equip') })]);
    }
    const x = el('button', { class: 'tl-x', text: '✕', title: tr('sheets.remove') });
    x.addEventListener('click', () => { s.items.splice(i, 1); saveEditingSoon(); renderEditor(); });
    const meta = [catLabel(it.categorie), itemStats(it), it.prix].filter(Boolean).join(' · ');
    rows.append(el('div', { class: 'sh-inv-row' + (it.equipe ? ' on' : '') }, [
      qte,
      el('div', { class: 'sh-inv-main' }, [
        el('span', { class: 'sh-inv-name', text: it.nom }),
        el('span', { class: 'sh-inv-meta', text: meta + (it.note ? ' — ' + it.note : '') }),
      ]),
      eq || el('span'), x,
    ]));
  });
  const add = el('button', { class: 'btn btn-small', text: tr('items.open') });
  add.addEventListener('click', () => pickItems());
  return [rows, add];
}

/** Armes équipées, scores calculés (lecture seule). */
function equippedWeaponsBlock() {
  const r = lastCalc?.id === editing.id ? lastCalc.result : null;
  if (!r?.armes?.length) return null;
  return el('div', { class: 'sh-rows sh-eq-weapons', title: tr('items.equipped') }, r.armes.map((w) => el('div', { class: 'sh-weapon sh-weapon-calc' }, [
    el('span', { class: 'sh-w-name', text: w.nom }),
    el('span', { class: 'sh-w-atk', text: signed(w.score) }),
    el('span', { class: 'sh-w-dm', text: w.dm }),
    el('span', { class: 'sh-w-notes', text: [w.critMin < 20 ? tr('items.crit', { n: w.critMin }) : '', w.portee || ''].filter(Boolean).join(' · ') }),
    el('span'),
  ])));
}
const fmt = (v) => (v >= 0 ? '+ ' + v : '− ' + -v);

/** Paire courant / max (PV, PC, DR, PM). */
function pool(cur, max, label, title) {
  const s = editing;
  const mk = (key) => {
    const inp = el('input', { type: 'number', step: '1', min: '0', value: s[key] ?? '', 'data-field': key });
    inp.addEventListener('input', () => {
      s[key] = inp.value === '' ? null : Math.max(0, Math.round(+inp.value));
      markForced(key, inp);
      if (key === max && s[cur] == null && s[max] != null) s[cur] = s[max];
      onSheetEdited(key === 'hp' || key === 'hpMax');
    });
    decorateCalc(key, inp);
    return inp;
  };
  return el('div', { class: 'ctl sh-pool', title }, [
    el('span', { text: label }),
    el('div', { class: 'sh-pool-row' }, [mk(cur), el('span', { text: '/' }), mk(max)]),
  ]);
}

function textarea(key, label, rows = 3) {
  const s = editing;
  const ta = el('textarea', { rows: String(rows), 'data-field': key });
  ta.value = s[key] || '';
  ta.addEventListener('input', () => { s[key] = ta.value; onSheetEdited(false); });
  return el('label', { class: 'ctl sh-wide' }, [el('span', { text: label }), ta]);
}

/** Une modification de la fiche : enregistrement différé, et si un champ
 *  partagé a bougé, mise à jour immédiate des tokens liés sur la carte. */
function onSheetEdited(linked) {
  saveEditingSoon();
  if (standalone) updateWindowTitle();
  if (linked) {
    let changed = false;
    for (const t of ctx.getTokens()) if (t.sheetId === editing.id && applySheetToToken(editing, t)) changed = true;
    if (changed) ctx.onTokensChanged();
    renderListSoon();
  }
}
const renderListSoon = debounce(() => renderList(), 300);

function renderEditor({ keepFocus = false } = {}) {
  const host = $('#sheets-editor');
  if (!host) return;
  // Re-rendu provoqué par un token pendant qu'on tape dans la fiche : on ne
  // touche qu'aux champs partagés, pour ne pas voler le focus.
  if (keepFocus && editing && host.dataset.sheetId === editing.id) {
    for (const [, sk] of LINK) {
      const inp = host.querySelector(`[data-field="${sk}"]`);
      if (inp && document.activeElement !== inp) inp.value = editing[sk] ?? '';
    }
    return;
  }
  host.innerHTML = '';
  host.dataset.sheetId = editing?.id || '';
  if (!editing) {
    host.append(el('p', { class: 'tl-empty', text: tr(standalone ? 'sheets.notFound' : 'sheets.pick') }));
    return;
  }
  const s = editing;
  const ed = EDITIONS[s.edition] || EDITIONS[DEFAULT_EDITION];
  autoCalc(); // valeurs calculées à jour avant de construire les champs

  if (!standalone) {
    const pop = el('button', { class: 'btn btn-small sh-popout', text: tr('sheets.popout'), title: tr('sheets.popoutTitle') });
    pop.addEventListener('click', () => { saveSheet(s).then(() => openSheetWindow(s.id)); });
    host.append(pop);
  }

  // --- identité
  const edSel = el('select', { 'data-field': 'edition' });
  for (const [k, v] of Object.entries(EDITIONS)) edSel.append(el('option', { value: k, text: v.label }));
  edSel.value = s.edition;
  edSel.addEventListener('change', () => { s.edition = edSel.value; saveEditingSoon(); renderEditor(); });

  host.append(portraitBlock());
  host.append(
    el('div', { class: 'sh-grid sh-id' }, [
      field('name', { label: tr('sheets.name'), wide: true }),
      field('player', { label: tr('sheets.player') }),
      el('label', { class: 'ctl' }, [el('span', { text: tr('sheets.edition') }), edSel]),
      packSelect('people', 'raceId', 'races', s.edition === 'cof1' ? tr('sheets.race') : tr('sheets.people')),
      packSelect('profile', 'profilId', 'profils', tr('sheets.profile')),
      field('level', { label: tr('sheets.level'), num: true }),
    ]),
  );

  // --- caractéristiques
  const caracMagie = s.edition === 'cof1' && getPack() ? profilDuPack(getPack(), s.profilId)?.caracMagie ?? null : null;
  const chars = el('div', { class: 'sh-chars' });
  chars.style.gridTemplateColumns = `repeat(${ed.chars.length}, minmax(0, 1fr))`;
  for (const c of ed.chars) {
    const inp = el('input', { type: 'number', step: '1', value: s.chars[c] ?? '' });
    const mod = ed.scores ? el('span', { class: 'sh-mod', text: signed(cof1Mod(s.chars[c])) }) : null;
    inp.addEventListener('input', () => {
      s.chars[c] = inp.value === '' ? null : Math.round(+inp.value);
      if (mod) mod.textContent = signed(cof1Mod(s.chars[c]));
      saveEditingSoon();
    });
    chars.append(el('label', { class: 'sh-char' }, [el('span', { class: 'sh-char-lbl', text: c, title: ed.scores ? charHelp(c, caracMagie) : null }), inp, mod]));
  }
  const charsHead = el('p', { class: 'floaty-sub sh-head' }, [tr('sheets.chars') + (ed.scores ? '' : ` (${tr('sheets.modifiers')})`)]);
  if (ed.scores) {
    const info = el('button', { class: 'sh-cap-info' + (showCharsHelp ? ' on' : ''), text: 'ⓘ', title: tr('sheets.charsHelp') });
    info.addEventListener('click', () => { showCharsHelp = !showCharsHelp; renderEditor(); });
    charsHead.append(info);
  }
  host.append(charsHead, chars);
  if (ed.scores && showCharsHelp) host.append(charsHelpNode(caracMagie));

  // --- combat
  host.append(
    el('p', { class: 'floaty-sub', text: tr('sheets.combat') }),
    el('div', { class: 'sh-grid' }, [
      field('init', { label: tr('props.initiative') + ' 🔗', num: true }),
      field('def', { label: 'DEF 🔗', num: true }),
      field('rd', { label: 'RD', num: true }),
      field('speed', { label: tr('sheets.speed'), ph: '10 m' }),
      field('atkContact', { label: tr('sheets.atkContact'), ph: '+3', maxlength: '16' }),
      field('atkDistance', { label: tr('sheets.atkDistance'), ph: '+2', maxlength: '16' }),
      field('atkMagic', { label: tr('sheets.atkMagic'), ph: '+1', maxlength: '16' }),
    ]),
    el('div', { class: 'sh-grid sh-pools' }, [
      pool('hp', 'hpMax', 'PV 🔗', tr('sheets.hpTitle')),
      pool('luck', 'luckMax', 'PC', tr('sheets.luckTitle')),
      pool('recovery', 'recoveryMax', ed.recovery, tr(ed.recovery === 'PR' ? 'sheets.recoveryTitlePR' : 'sheets.recoveryTitle')),
      pool('mana', 'manaMax', 'PM', tr('sheets.manaTitle')),
    ]),
    el('p', { class: 'sh-hint', text: tr('sheets.linkHint') }),
  );
  if (s.edition === 'cof1' && getPack()) host.append(rulesCalcBlock());

  // --- armes
  const weapons = el('div', { class: 'sh-rows' });
  s.weapons.forEach((w, i) => {
    const mk = (k, ph, cls) => {
      const inp = el('input', { type: 'text', value: w[k], placeholder: ph, class: cls });
      inp.addEventListener('input', () => { w[k] = inp.value; saveEditingSoon(); });
      return inp;
    };
    const x = el('button', { class: 'tl-x', text: '✕', title: tr('sheets.remove') });
    x.addEventListener('click', () => { s.weapons.splice(i, 1); saveEditingSoon(); renderEditor(); });
    weapons.append(el('div', { class: 'sh-weapon' }, [
      mk('name', tr('sheets.weaponName'), 'sh-w-name'), mk('atk', 'ATK', 'sh-w-atk'),
      mk('dm', 'DM', 'sh-w-dm'), mk('notes', tr('sheets.weaponNotes'), 'sh-w-notes'), x,
    ]));
  });
  const addW = el('button', { class: 'btn btn-small', text: tr('sheets.addWeapon') });
  const pickW = el('button', { class: 'btn btn-small', text: tr('items.pickWeapon'), title: tr('items.pickWeaponTitle') });
  pickW.addEventListener('click', () => pickItems({ weapon: true }));
  addW.addEventListener('click', () => { s.weapons.push({ name: '', atk: '', dm: '', notes: '' }); saveEditingSoon(); renderEditor(); });
  host.append(...[el('p', { class: 'floaty-sub', text: tr('sheets.weapons') }), equippedWeaponsBlock(), weapons, el('div', { class: 'sh-rules-btns' }, [pickW, addW])].filter(Boolean));

  // --- voies
  const voies = el('div', { class: 'sh-voies' });
  s.voies.forEach((v, i) => {
    const name = el('input', { type: 'text', value: v.name, placeholder: tr('sheets.voieName'), class: 'sh-voie-name' });
    name.addEventListener('input', () => { v.name = name.value; saveEditingSoon(); });
    const x = el('button', { class: 'tl-x', text: '✕', title: tr('sheets.remove') });
    x.addEventListener('click', () => { s.voies.splice(i, 1); saveEditingSoon(); renderEditor(); });
    const ranks = el('div', { class: 'sh-ranks' });
    const packVoie = s.edition === 'cof1' && getPack() ? voieParNom(getPack(), s.profilId, v.name) : null;
    if (packVoie?.note) ranks.append(el('p', { class: 'sh-cap-note', text: packVoie.note }));
    for (let r = 0; r < VOIE_RANKS; r++) {
      const box = el('input', { type: 'checkbox', title: tr('sheets.rank', { n: r + 1 }) });
      box.checked = v.rank > r;
      box.addEventListener('change', () => {
        // cocher le rang N acquiert les rangs 1..N ; décocher le rang N retire N..5
        v.rank = box.checked ? r + 1 : r;
        saveEditingSoon();
        renderEditor();
      });
      const cap = el('input', { type: 'text', value: v.caps[r], placeholder: tr('sheets.capacity', { n: r + 1 }) });
      cap.addEventListener('input', () => { v.caps[r] = cap.value; saveEditingSoon(); });
      const def = packVoie?.capacites.find((c) => c.rang === r + 1);
      const key = `${packVoie?.id}/${r + 1}`;
      let info = null;
      let text = null;
      if (def?.texte) {
        info = el('button', { class: 'sh-cap-info' + (openCaps.has(key) ? ' on' : ''), text: 'ⓘ', title: tr('sheets.capText') });
        info.addEventListener('click', () => {
          if (openCaps.has(key)) openCaps.delete(key); else openCaps.add(key);
          renderEditor();
        });
        if (openCaps.has(key)) text = el('div', { class: 'sh-cap-text' }, [capTextNode(def)]);
      }
      ranks.append(el('div', { class: 'sh-rank' + (v.rank > r ? ' on' : '') + (info ? ' has-info' : '') }, [box, el('span', { class: 'sh-rank-n', text: String(r + 1) }), cap, info, text]));
    }
    voies.append(el('div', { class: 'sh-voie' }, [el('div', { class: 'sh-voie-head' }, [name, x]), ranks]));
  });
  const addV = el('button', { class: 'btn btn-small', text: tr('sheets.addVoie') });
  addV.addEventListener('click', () => {
    s.voies.push({ name: '', rank: 0, caps: Array(VOIE_RANKS).fill('') });
    saveEditingSoon();
    renderEditor();
  });
  host.append(el('p', { class: 'floaty-sub', text: tr('sheets.voies') }), voies, addV);
  if (calcActive(s)) host.append(levelBlock());

  // --- inventaire, notes
  host.append(
    el('p', { class: 'floaty-sub', text: tr('sheets.gear') }),
    ...inventoryBlock(),
    textarea('equipment', tr('sheets.equipment'), 4),
    field('wealth', { label: tr('sheets.wealth'), wide: true, ph: '12 pa, 30 pc' }),
    textarea('notes', tr('sheets.notes'), 4),
  );

  if (!standalone) {
    const del = el('button', { class: 'btn btn-small btn-danger btn-block', text: tr('sheets.delete') });
    del.addEventListener('click', () => deleteSheet(s));
    host.append(del);
  }
}
