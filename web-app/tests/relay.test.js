import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { attachCommentaryRelay, sanitizeRelayPayload } from '../relay.js';

test('the relay strips engine fields unless the update is explicitly showable', () => {
  const blocked = sanitizeRelayPayload({
    showEngine: false, mode: 'block', reason: 'own-game-ongoing', san: 'Nf3', fen: 'leak', lines: [{ san: 'Nf3' }],
  });
  assert.equal(blocked.showEngine, false);
  assert.equal(blocked.san, null);
  assert.equal(blocked.fen, null);
  assert.equal(blocked.lines, null);
  const disguised = sanitizeRelayPayload({ showEngine: true, mode: 'block', san: 'Qh5', evalText: '+9.0' });
  assert.equal(disguised.san, null);
  assert.equal(disguised.evalText, null);
});

test('overlays receive published updates, and a blocked update clears the previous move', async () => {
  const server = http.createServer((_req, res) => { res.writeHead(200).end('ok'); });
  const relay = attachCommentaryRelay(server);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const open = (url) => new Promise((resolve, reject) => {
    const socket = new WebSocket(url);
    const queue = [];
    let waiting = null;
    socket.onmessage = (event) => {
      const data = JSON.parse(event.data);
      if (waiting) { const done = waiting; waiting = null; done(data); }
      else queue.push(data);
    };
    socket.next = () => (queue.length ? Promise.resolve(queue.shift()) : new Promise((done) => { waiting = done; }));
    socket.onopen = () => resolve(socket);
    socket.onerror = () => reject(new Error('socket failed'));
  });
  const url = `ws://127.0.0.1:${port}/commentary`;
  const overlay = await open(url);
  const publisher = await open(url);

  const first = overlay.next();
  publisher.send(JSON.stringify({
    type: 'publish',
    payload: { v: 1, showEngine: true, mode: 'allow', san: 'Nf3', sentence: 'The best move is Nf3', evalText: '+1.3' },
  }));
  assert.equal((await first).sentence, 'The best move is Nf3');

  const cleared = overlay.next();
  publisher.send(JSON.stringify({
    type: 'publish',
    payload: { showEngine: false, mode: 'block', reason: 'own-game-ongoing', status: 'Engine output is off while you are playing.', san: 'Qh5', fen: 'leak' },
  }));
  const hidden = await cleared;
  assert.equal(hidden.san, null);
  assert.equal(hidden.fen, null);
  assert.equal(hidden.evalText, null);
  assert.match(hidden.status, /playing/);

  const late = await open(url);
  const replay = await late.next();
  assert.equal(replay.san, null);
  assert.equal(replay.showEngine, false);

  overlay.close();
  publisher.close();
  late.close();
  relay.close();
  await new Promise((resolve) => server.close(resolve));
});
