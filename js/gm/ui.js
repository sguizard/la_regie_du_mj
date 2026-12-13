// La Régie du MJ — Copyright (C) 2026 Sébastien Guizard — GPL-3.0-or-later
// ===== Régie : boîtes de dialogue internes et bulle d'aide =====

import { $ } from '../util.js';

/** Confirmation via une boîte de dialogue interne (pas window.confirm, que le
 *  navigateur peut bloquer après plusieurs pop-ups). Renvoie une promesse booléenne. */
export function askConfirm(message) {
  return new Promise((resolve) => {
    const modal = $('#confirm-modal');
    const ok = $('#confirm-modal-ok');
    const cancel = $('#confirm-modal-cancel');
    $('#confirm-modal-text').textContent = message;
    modal.classList.remove('hidden');
    ok.focus();

    const done = (v) => {
      modal.classList.add('hidden');
      ok.removeEventListener('click', onOk);
      cancel.removeEventListener('click', onCancel);
      modal.removeEventListener('click', onBackdrop);
      document.removeEventListener('keydown', onKey, true);
      resolve(v);
    };
    const onOk = () => done(true);
    const onCancel = () => done(false);
    const onBackdrop = (e) => { if (e.target === modal) done(false); };
    const onKey = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); done(false); }
      else if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); done(true); }
    };
    ok.addEventListener('click', onOk);
    cancel.addEventListener('click', onCancel);
    modal.addEventListener('click', onBackdrop);
    document.addEventListener('keydown', onKey, true);
  });
}

/** Saisie via une boîte de dialogue interne (remplace window.prompt, bloqué par
 *  le navigateur après plusieurs pop-ups). Renvoie la valeur, ou null si annulé. */
export function askPrompt(message, { value = '', type = 'text', min, step } = {}) {
  return new Promise((resolve) => {
    const modal = $('#prompt-modal');
    const input = $('#prompt-modal-input');
    const ok = $('#prompt-modal-ok');
    const cancel = $('#prompt-modal-cancel');
    $('#prompt-modal-text').textContent = message;
    input.type = type;
    if (min != null) input.min = min; else input.removeAttribute('min');
    if (step != null) input.step = step; else input.removeAttribute('step');
    input.value = value;
    modal.classList.remove('hidden');
    input.focus();
    input.select();

    const done = (v) => {
      modal.classList.add('hidden');
      ok.removeEventListener('click', onOk);
      cancel.removeEventListener('click', onCancel);
      modal.removeEventListener('click', onBackdrop);
      input.removeEventListener('keydown', onKey);
      document.removeEventListener('keydown', onDocKey, true);
      resolve(v);
    };
    const onOk = () => done(input.value);
    const onCancel = () => done(null);
    const onBackdrop = (e) => { if (e.target === modal) done(null); };
    const onKey = (e) => { if (e.key === 'Enter') { e.preventDefault(); done(input.value); } };
    const onDocKey = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); done(null); }
    };
    ok.addEventListener('click', onOk);
    cancel.addEventListener('click', onCancel);
    modal.addEventListener('click', onBackdrop);
    input.addEventListener('keydown', onKey);
    document.addEventListener('keydown', onDocKey, true);
  });
}

// ---------------------------------------------------------------- hint
let hintTimer = null;

export function showHint(msg) {
  clearTimeout(hintTimer);
  const h = $('#hint');
  h.textContent = msg;
  h.classList.add('show');
  hintTimer = setTimeout(() => h.classList.remove('show'), 4000);
}

export function hideHint() { clearTimeout(hintTimer); $('#hint').classList.remove('show'); }
