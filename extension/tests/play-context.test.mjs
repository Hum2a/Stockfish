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

test('a public finished game reads current Chess.com usernames, the score, and the moves even while clocks remain', () => {
  const finished = collectPlayContext(page([
    node('header', '', { children: [node('a', '', { text: 'Log In', attrs: { role: 'button' } })] }),
    node('div', 'player-component player-top', { children: [
      node('div', 'cc-text-medium-bold cc-user-username-component cc-user-username-white', { text: 'Carnivoras' }),
    ] }),
    node('div', 'player-component player-bottom', { children: [
      node('div', 'cc-text-medium-bold cc-user-username-component cc-user-username-white', { text: 'Hikaru' }),
    ] }),
    node('div', 'clock-component clock-bottom clock-player-turn', { text: '0:03' }),
    node('div', 'clock-component clock-top', { text: '0:12' }),
    node('div', 'move-list-component', { children: [
      node('div', 'node white-move main-line-ply', { text: 'd4 ' }),
      node('div', 'node black-move main-line-ply', { text: 'd5' }),
      node('span', 'game-result', { text: '1-0 ' }),
    ] }),
    node('wc-chess-board', 'board', {}),
  ]));
  assert.equal(finished.username, null);
  assert.equal(finished.loggedOut, true);
  assert.deepEqual(finished.players, ['Carnivoras', 'Hikaru']);
  assert.equal(finished.gameOver, true);
  assert.equal(finished.result, '1-0');
  assert.deepEqual(finished.moves, ['d4', 'd5']);
});

test('a collapsed move-list score still marks the game finished', () => {
  const finished = collectPlayContext(page([
    node('div', 'clock-component clock-top', { text: '0:10' }),
    node('div', 'move-list-component', { children: [
      node('div', 'main-line-row move-list-row result-row', { children: [
        node('span', 'game-result', { text: '0-1 ', width: 0, height: 0 }),
      ] }),
    ] }),
  ]));
  assert.equal(finished.gameOver, true);
  assert.equal(finished.result, '0-1');
});

test('an event board uses the player-name row', () => {
  const live = collectPlayContext(page([
    node('header', '', { children: [node('a', '', { text: 'Log In' })] }),
    node('div', 'player-tagline-component', { children: [
      node('span', 'player-name-name', { text: 'David Brodsky' }),
    ] }),
    node('div', 'player-tagline-component', { children: [
      node('span', 'player-name-name', { text: 'Olexiy Bilych' }),
    ] }),
    node('div', 'clock-component clock-top clock-player-turn', { text: '1:16:53' }),
    node('wc-chess-board', 'board', {}),
  ]));
  assert.deepEqual(live.players, ['David Brodsky', 'Olexiy Bilych']);
  assert.equal(live.gameOver, false);
  assert.equal(live.result, null);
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
