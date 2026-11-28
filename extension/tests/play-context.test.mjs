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

test('daily rows, a spectating label, and a logged-out header are separate signals', () => {
  const daily = collectPlayContext(page([
    node('header', 'nav-component', { children: [node('a', '', { text: 'Log In' })] }),
    node('div', 'player-row', { children: [node('div', '', { text: 'Magnus', attrs: { 'data-test-element': 'user-tagline-username' } })] }),
    node('div', 'board-player-component', { children: [node('span', 'username', { text: 'Hikaru' })] }),
    node('div', 'clock-time clock-bottom', { text: '1 day' }),
    node('div', '', { text: 'Spectating' }),
    node('wc-chess-board', 'board-board', {}),
  ]));
  assert.equal(daily.username, null);
  assert.equal(daily.loggedOut, true);
  assert.equal(daily.spectating, true);
  assert.equal(daily.hasBoard, true);
  assert.deepEqual(daily.players, ['Magnus', 'Hikaru']);
  assert.equal(daily.gameOver, false);
});

test('a canonical link supplies the game url when the document is a saved page', () => {
  const root = {
    head: node('head', '', { children: [node('link', '', { attrs: { rel: 'canonical', href: 'https://www.chess.com/game/live/9001' } })] }),
    body: node('body', '', { children: [
      node('header', '', { children: [node('span', 'username home-user-info', { text: 'Nora' })] }),
    ] }),
  };
  const ctx = collectPlayContext(root);
  assert.equal(ctx.href, 'https://www.chess.com/game/live/9001');
  assert.equal(ctx.username, 'Nora');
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
