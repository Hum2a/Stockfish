// Local WebSocket relay for the OBS browser source.
// The HTTP server binds to loopback; this only accepts the /commentary path.
import { createHash } from 'node:crypto';

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const MAX_FRAME = 256 * 1024;

export function sanitizeRelayPayload(payload) {
  const hidden = {
    sentence: null, san: null, uci: null, piece: null, pieceGlyph: null,
    evalText: null, whitePercent: null, fen: null, orientation: null, arrow: null,
    lines: null, mistakes: null, depth: null, pv: null,
  };
  if (!payload || payload.showEngine !== true || (payload.mode !== 'allow' && payload.mode !== 'recap')) {
    return {
      v: 1,
      showEngine: false,
      mode: 'block',
      reason: payload?.reason || 'withheld',
      status: payload?.status || 'Engine output is off.',
      kind: null,
      ...hidden,
    };
  }
  return payload;
}

export function createFrameParser(onMessage) {
  let buf = Buffer.alloc(0);
  let fragments = [];
  return function push(chunk) {
    buf = Buffer.concat([buf, Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)]);
    while (buf.length >= 2) {
      const fin = (buf[0] & 0x80) !== 0;
      const op = buf[0] & 0x0f;
      const masked = (buf[1] & 0x80) !== 0;
      let len = buf[1] & 0x7f;
      let offset = 2;
      if (len === 126) {
        if (buf.length < 4) return;
        len = buf.readUInt16BE(2);
        offset = 4;
      } else if (len === 127) {
        if (buf.length < 10) return;
        const big = buf.readBigUInt64BE(2);
        if (big > BigInt(MAX_FRAME)) throw new Error('frame too large');
        len = Number(big);
        offset = 10;
      }
      if (len > MAX_FRAME) throw new Error('frame too large');
      const maskLen = masked ? 4 : 0;
      if (buf.length < offset + maskLen + len) return;
      let payload = buf.subarray(offset + maskLen, offset + maskLen + len);
      if (masked) {
        const mask = buf.subarray(offset, offset + 4);
        payload = Buffer.from(payload);
        for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i % 4];
      } else {
        payload = Buffer.from(payload);
      }
      buf = buf.subarray(offset + maskLen + len);
      if (op === 0x8) { onMessage({ type: 'close', payload }); continue; }
      if (op === 0x9) { onMessage({ type: 'ping', payload }); continue; }
      if (op === 0xA) continue;
      if (op === 0x1) fragments = [payload];
      else if (op === 0x0) fragments.push(payload);
      else { fragments = []; continue; }
      if (fin) {
        const text = Buffer.concat(fragments).toString('utf8');
        fragments = [];
        onMessage({ type: 'text', text });
      }
    }
  };
}

export function encodeTextFrame(text) {
  const payload = Buffer.from(String(text));
  let header;
  if (payload.length < 126) header = Buffer.from([0x81, payload.length]);
  else if (payload.length < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x81;
    header[1] = 126;
    header.writeUInt16BE(payload.length, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x81;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(payload.length), 2);
  }
  return Buffer.concat([header, payload]);
}

function acceptKey(key) {
  return createHash('sha1').update(String(key) + GUID).digest('base64');
}

export function attachCommentaryRelay(server) {
  const clients = new Set();
  let latest = null;

  const broadcast = (payload, except) => {
    const frame = encodeTextFrame(JSON.stringify(payload));
    for (const client of clients) {
      if (client === except || client.destroyed) continue;
      client.write(frame);
    }
  };

  server.on('upgrade', (req, socket, head) => {
    let pathname = '';
    try { pathname = new URL(req.url, 'http://127.0.0.1').pathname; } catch { /* reject below */ }
    if (pathname !== '/commentary') {
      socket.destroy();
      return;
    }
    const key = req.headers['sec-websocket-key'];
    if (!key) {
      socket.destroy();
      return;
    }
    socket.write(
      'HTTP/1.1 101 Switching Protocols\r\n'
      + 'Upgrade: websocket\r\n'
      + 'Connection: Upgrade\r\n'
      + `Sec-WebSocket-Accept: ${acceptKey(key)}\r\n`
      + '\r\n',
    );
    clients.add(socket);
    if (latest) socket.write(encodeTextFrame(JSON.stringify(latest)));

    const parser = createFrameParser((message) => {
      if (message.type === 'close') {
        clients.delete(socket);
        socket.end();
        return;
      }
      if (message.type === 'ping') {
        const pong = Buffer.concat([Buffer.from([0x8a, message.payload.length]), message.payload]);
        socket.write(pong);
        return;
      }
      if (message.type !== 'text') return;
      let data;
      try { data = JSON.parse(message.text); } catch { return; }
      if (data?.type !== 'publish') return;
      latest = sanitizeRelayPayload(data.payload);
      broadcast(latest);
    });

    if (head?.length) {
      try { parser(head); } catch { socket.destroy(); }
    }
    socket.on('data', (chunk) => {
      try { parser(chunk); } catch { socket.destroy(); }
    });
    socket.on('close', () => clients.delete(socket));
    socket.on('error', () => clients.delete(socket));
  });

  return {
    latest: () => latest,
    close() {
      for (const client of clients) client.destroy();
      clients.clear();
    },
  };
}
