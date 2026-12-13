import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scenesOfDeck, visibleSceneOrder, nextSceneOrder, copyScene } from '../js/model/scenes.js';

const scenes = [
  { id: 's1', name: 'Taverne', deckId: null, order: 1 },
  { id: 's2', name: 'Crypte', deckId: 'd1', order: 4 },
  { id: 's3', name: 'Forêt', deckId: 'd2', order: 1 },
  { id: 's4', name: 'Crypte basse', deckId: 'd1', order: 2 },
  { id: 's5', name: 'Route', order: 3 },  // deckId absent = sans deck
];
const decks = [{ id: 'd2', name: 'B', order: 1 }, { id: 'd1', name: 'A', order: 2 }];

test('scenesOfDeck : deck nul et absent confondus, recherche insensible à la casse', () => {
  assert.deepEqual(scenesOfDeck(scenes, null).map((s) => s.id), ['s1', 's5']);
  assert.deepEqual(scenesOfDeck(scenes, 'd1', '  CRYPTE ').map((s) => s.id), ['s2', 's4']);
  assert.deepEqual(scenesOfDeck(scenes, 'd1', 'basse').map((s) => s.id), ['s4']);
});

test('visibleSceneOrder : sans deck d\'abord, puis les decks dans leur ordre', () => {
  assert.deepEqual(visibleSceneOrder(scenes, decks).map((s) => s.id), ['s1', 's5', 's3', 's2', 's4']);
});

test('nextSceneOrder', () => {
  assert.equal(nextSceneOrder(scenes, 'd1'), 5);
  assert.equal(nextSceneOrder(scenes, null), 4);
  assert.equal(nextSceneOrder(scenes, 'vide'), 1);
});

test('copyScene : copie profonde, cadre joueurs conservé', () => {
  const src = {
    id: 's', kind: 'battlemap', name: 'X', deckId: 'd1', order: 1,
    grid: { cellPx: 70 }, tokens: [{ id: 't', pos: { x: 1, y: 1 } }],
    combat: { on: true, showPlayers: false, turnId: 't', round: 3 },
    playerFrame: { x: 0, y: 0, w: 100, h: 100 }, notes: [{ id: 'n', title: 'a', body: '' }],
  };
  const c = copyScene(src, { id: 'c', name: 'X (copie)', order: 9 });
  assert.equal(c.id, 'c');
  assert.equal(c.deckId, 'd1');
  assert.deepEqual(c.playerFrame, src.playerFrame);
  c.tokens[0].pos.x = 50;
  c.notes[0].title = 'b';
  assert.equal(src.tokens[0].pos.x, 1);
  assert.equal(src.notes[0].title, 'a');
  assert.deepEqual(copyScene({ id: 'z', name: 'z', order: 0 }, { id: 'y', name: 'y', order: 1 }).tokens, []);
});
