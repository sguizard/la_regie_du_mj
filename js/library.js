// La Régie du MJ — Copyright (C) 2026 Sébastien Guizard — GPL-3.0-or-later
// ===== Bibliothèque de tokens : modèle de données partagé régie ↔ atelier =====
//
// Store `templates` (un « modèle » = un token prêt à poser) :
//   { id, name, type:'pj'|'pnj'|null, color, imageRef, sizeCells,
//     initiative, def, atk, dm, hpMax, hpShare, conditions[],
//     tags[], notes, sheetId? }               (tags, notes : ajoutés par l'atelier ;
//                                              sheetId : fiche PJ liée, voir sheets.js)
//
// Store `tokenLibrary` (une image de token) :
//   { id, name, imageBlob, thumbBlob,
//     sourceBlob?, frame? }                    (image d'origine + réglages de cadrage,
//                                              pour pouvoir recadrer plus tard)
//
// Messages BroadcastChannel (voir sync.js) :
//   atelier -> régie : { t:'library', changedImages:[ids] }   bibliothèque modifiée
//                      { t:'placeTemplate', tplId, count }    poser des tokens
//   régie -> atelier : { t:'placed', tplId, count, ok }        accusé de pose

export const MSG_LIBRARY = 'library';
export const MSG_PLACE = 'placeTemplate';
export const MSG_PLACED = 'placed';

export const TOKENS_WINDOW_URL = 'tokens.html';
export const TOKENS_WINDOW_NAME = 'mjtb_tokens';

export const DEFAULT_COLOR = '#c0392b';

/** Ouvre (ou ramène au premier plan) la fenêtre de l'atelier de tokens. */
// Sans ces options, le navigateur ouvrirait un simple onglet : avec une taille,
// il ouvre une vraie fenêtre, qu'on peut placer sur un autre écran.
const TOKENS_WINDOW_FEATURES = 'popup,width=1280,height=820';

export function openTokensWindow(tplId = null) {
  const url = tplId ? `${TOKENS_WINDOW_URL}?tpl=${encodeURIComponent(tplId)}` : TOKENS_WINDOW_URL;
  const w = window.open(url, TOKENS_WINDOW_NAME, TOKENS_WINDOW_FEATURES);
  w?.focus?.();
  return w;
}

/** Complète un modèle lu en base (anciens modèles : pas de tags ni de notes). */
export function normalizeTemplate(t) {
  return {
    id: t.id,
    name: t.name || '',
    type: t.type === 'pj' || t.type === 'pnj' ? t.type : null,
    color: t.color || DEFAULT_COLOR,
    imageRef: t.imageRef || null,
    sizeCells: t.sizeCells || 1,
    initiative: t.initiative ?? null,
    def: t.def ?? null,
    atk: t.atk ?? null,
    dm: t.dm ?? null,
    hpMax: t.hpMax || null,
    hpShare: t.hpShare || 'off',
    conditions: Array.isArray(t.conditions) ? [...t.conditions] : [],
    tags: Array.isArray(t.tags) ? [...t.tags] : [],
    notes: t.notes || '',
    sheetId: t.sheetId || null,
  };
}

/** Champs d'un token de scène tirés d'un modèle (pour createTokenAt). */
export function templateToToken(tpl) {
  return {
    label: tpl.name,
    color: tpl.color || DEFAULT_COLOR,
    type: tpl.type ?? null,
    initiative: tpl.initiative ?? null,
    def: tpl.def ?? null,
    atk: tpl.atk ?? null,
    dm: tpl.dm ?? null,
    sizeCells: tpl.sizeCells || 1,
    hpMax: tpl.hpMax || null,
    hp: tpl.hpMax || null,
    hpShare: tpl.hpShare || 'off',
    conditions: [...(tpl.conditions || [])],
    imageRef: tpl.imageRef || null,
    tplId: tpl.id,
    ...(tpl.sheetId ? { sheetId: tpl.sheetId } : {}),
  };
}

/** Recherche plein texte simple : nom, étiquettes et notes, sans accents. */
export function fold(s) {
  return (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}
export function matchesTemplate(tpl, query, typeFilter = 'all', tag = '') {
  if (typeFilter === 'pj' && tpl.type !== 'pj') return false;
  if (typeFilter === 'pnj' && tpl.type !== 'pnj') return false;
  if (typeFilter === 'none' && tpl.type) return false;
  if (tag && !(tpl.tags || []).includes(tag)) return false;
  const q = fold(query).trim();
  if (!q) return true;
  const hay = fold([tpl.name, ...(tpl.tags || []), tpl.notes].join(' '));
  return q.split(/\s+/).every((w) => hay.includes(w));
}

/** Toutes les étiquettes utilisées, triées. */
export function allTags(templates) {
  const set = new Set();
  for (const t of templates) for (const g of t.tags || []) set.add(g);
  return [...set].sort((a, b) => a.localeCompare(b, 'fr'));
}

export function sortTemplates(list) {
  return list.sort((a, b) => (a.name || '').localeCompare(b.name || '', 'fr', { numeric: true }));
}
