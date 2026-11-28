import { test } from 'node:test';
import assert from 'node:assert/strict';
import { collectPlayContext } from '../src/board-reader.js';

function node(tag, className, extra = {}) {
  return {
    tagName: String(tag).toUpperCase(),
    className: className || '',
    textContent: extra.text || '',
    children: extra.children || [],
    attrs: extra.attrs || {},
    hidden: extra.hidden || false,
    getAttribute(name) { return this.attrs[name] ?? null; },
    getBoundingClientRect() { return { width: extra.width ?? 80, height: extra.height ?? 18 }; },
  };
}

function page(children) {
  return { body: node('body', '', { children }) };
}

test('the logged-in username comes from the header, not the player names', () => {
  const ctx = collectPlayContext(page([
    node('header', '', { children: [
      node('div', 'home-user-info', { children: [node('span', 'username', { text: 'Nora' })] }),
    ] }),
    node('div', 'player-component', { children: [node('span', 'user-tagline-username', { text: 'Magnus' })] }),
    node('div', 'player-component', { children: [
      node('a', 'user-username-component', { text: 'Hikaru', attrs: { href: '/member/Hikaru' } }),
    ] }),
    node('div', 'clock-component clock-bottom clock-player-turn', { text: '5:00' }),
    node('div', 'clock-component clock-top', { text: '5:00' }),
  ]));
  assert.equal(ctx.username, 'Nora');
  assert.deepEqual(ctx.players, ['Magnus', 'Hikaru']);
  assert.equal(ctx.gameOver, false);
  assert.equal(ctx.runningClock, 'bottom');
});

test('a visible game-over modal wins over clocks that are still on the board', () => {
  const ctx = collectPlayContext(page([
    node('header', '', { children: [node('a', 'home-user-component', { attrs: { href: '/member/Nora' }, text: 'Nora' })] }),
    node('div', 'player-component', { children: [node('span', 'username', { text: 'Nora' })] }),
    node('div', 'player-component', { children: [node('span', 'username', { text: 'Magnus' })] }),
    node('div', 'clock-component', { text: '0:00' }),
    node('div', 'game-over-modal-content', { text: 'Nora won' }),
    node('div', 'move-list-component', { children: [
      node('span', 'node', { text: 'e4' }),
      node('span', 'node', { text: 'e5!' }),
      node('span', 'node', { text: 'Nf3' }),
      node('span', 'result', { text: '1-0' }),
    ] }),
  ]));
  assert.equal(ctx.username, 'Nora');
  assert.equal(ctx.gameOver, true);
  assert.deepEqual(ctx.moves, ['e4', 'e5', 'Nf3']);
});

test('a hidden result and a player-only username do not count as you, or as game over', () => {
  const ctx = collectPlayContext(page([
    node('div', 'player-component', { children: [node('span', 'username', { text: 'Magnus' })] }),
    node('div', 'game-over-modal-content', { text: 'Game Over', hidden: true, width: 0, height: 0 }),
  ]));
  assert.equal(ctx.username, null);
  assert.deepEqual(ctx.players, ['Magnus']);
  assert.equal(ctx.gameOver, null);
});
