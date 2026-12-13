import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newToken, setHp, isDmLike, fmtAtk, atkText, sortTokens, tokenMoves, applyTokenMoves, removeTokens, restoreTokens } from '../js/model/tokens.js';

let n = 0;
const mkId = () => `t${++n}`;

test('newToken : valeurs par défaut, id et pos non écrasables', () => {
  const t = newToken({ x: 5, y: 6 }, { id: 'imposteur', pos: { x: 0, y: 0 }, label: 'Orc' }, mkId);
  assert.match(t.id, /^t\d+$/);
  assert.deepEqual(t.pos, { x: 5, y: 6 });
  assert.equal(t.label, 'Orc');
  assert.equal(t.visibleToPlayers, true);
  assert.equal(t.hpShare, 'off');
});

test('newToken : PV pleins si PV max, sinon aucun PV', () => {
  assert.equal(newToken({ x: 0, y: 0 }, { hpMax: 12 }, mkId).hp, 12);
  assert.equal(newToken({ x: 0, y: 0 }, { hpMax: 12, hp: 4 }, mkId).hp, 4);
  const none = newToken({ x: 0, y: 0 }, { hpMax: 0, hp: 3 }, mkId);
  assert.deepEqual([none.hpMax, none.hp], [null, null]);
});

test('newToken : liste d\'états vide retirée, pos copiée', () => {
  const pos = { x: 1, y: 2 };
  const t = newToken(pos, { conditions: [] }, mkId);
  assert.equal('conditions' in t, false);
  pos.x = 99;
  assert.equal(t.pos.x, 1);
});

test('setHp : borné à 0, arrondi, ignoré sans PV max', () => {
  const t = newToken({ x: 0, y: 0 }, { hpMax: 10 }, mkId);
  assert.equal(setHp(t, -4), true);
  assert.equal(t.hp, 0);
  setHp(t, 6.6);
  assert.equal(t.hp, 7);
  const u = newToken({ x: 0, y: 0 }, {}, mkId);
  assert.equal(setHp(u, 5), false);
  assert.equal(u.hp, null);
});

test('DM : notation de dés', () => {
  for (const ok of ['', '2d6', '1d8 + 3', '1d10-1', 'd20', ' 3D4+2 ']) assert.equal(isDmLike(ok), true, ok);
  for (const bad of ['2d', 'abc', '1d6+', '2d6+1d4']) assert.equal(isDmLike(bad), false, bad);
});

test('ATK : signe et texte libre', () => {
  assert.equal(fmtAtk(4), '+4');
  assert.equal(fmtAtk(-2), '-2');
  assert.equal(fmtAtk(0), '+0');
  assert.equal(fmtAtk(null), '');
  assert.equal(atkText(3), '+3');
  assert.equal(atkText('+4 / +6'), '+4 / +6');
  assert.equal(atkText(undefined), '');
});

test('sortTokens : par initiative ou par type, sans toucher l\'original', () => {
  const src = [
    { id: 'a', label: 'Zed', type: 'pnj', initiative: 5 },
    { id: 'b', label: 'Ann', type: 'pj', initiative: null },
    { id: 'c', label: 'Bob', type: null, initiative: 9 },
    { id: 'd', label: 'Cid', type: 'pj', initiative: 5 },
  ];
  assert.deepEqual(sortTokens(src, 'init').map((t) => t.id), ['c', 'd', 'a', 'b']);
  assert.deepEqual(sortTokens(src, 'type').map((t) => t.id), ['b', 'd', 'a', 'c']);
  assert.deepEqual(src.map((t) => t.id), ['a', 'b', 'c', 'd']);
});

test('tokenMoves / applyTokenMoves : aller-retour, ids inconnus ignorés', () => {
  const gm = [{ id: 'a', pos: { x: 1, y: 1 } }, { id: 'b', pos: { x: 2, y: 2 } }, { id: 'c', pos: { x: 3, y: 3 } }];
  gm[0].pos = { x: 10, y: 11 };
  gm[2].pos = { x: 30, y: 31 };
  const moves = tokenMoves(gm, ['a', 'c', 'zz']);
  assert.deepEqual(moves, [{ id: 'a', x: 10, y: 11 }, { id: 'c', x: 30, y: 31 }]);
  const player = [{ id: 'a', pos: { x: 1, y: 1 } }, { id: 'b', pos: { x: 2, y: 2 } }];
  assert.equal(applyTokenMoves(player, moves), 1);
  assert.deepEqual(player.map((t) => t.pos), [{ x: 10, y: 11 }, { x: 2, y: 2 }]);
});

test('removeTokens / restoreTokens : annulation d\'une suppression', () => {
  const tokens = [{ id: 'a', pos: { x: 0, y: 0 } }, { id: 'b', pos: { x: 1, y: 1 } }];
  const [kept, removed] = removeTokens(tokens, new Set(['b']));
  assert.deepEqual(kept.map((t) => t.id), ['a']);
  tokens[1].pos.x = 99;                       // les retirés sont des copies
  assert.equal(removed[0].pos.x, 1);
  assert.deepEqual(restoreTokens(kept, removed), ['b']);
  assert.deepEqual(restoreTokens(kept, removed), []);   // déjà présent : pas de doublon
  assert.equal(kept.length, 2);
});
