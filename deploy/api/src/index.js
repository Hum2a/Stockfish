// Cloudflare Worker for the Stockfish extension's game recorder.
//
// The extension keeps every game locally first and then POSTs it here. Writes
// are idempotent: the game row is upserted by its UUID and moves are inserted
// with `ON CONFLICT DO NOTHING`, so a retry after a timeout is harmless.
//
// Routes (all except health require `Authorization: Bearer <RECORDER_TOKEN>`):
//   GET    /api/health
//   POST   /api/games          { game, moves }
//   GET    /api/games          ?limit=50
//   GET    /api/games/:id
//   DELETE /api/games/:id
import { neon } from '@neondatabase/serverless';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const RESULTS = new Set(['1-0', '0-1', '1/2-1/2']);
const MAX_MOVES = 600;

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function corsHeaders() {
  return {
    'access-control-allow-origin': '*',
    'access-control-allow-methods': 'GET, POST, DELETE, OPTIONS',
    'access-control-allow-headers': 'authorization, content-type',
    'access-control-max-age': '86400',
  };
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      ...corsHeaders(),
    },
  });
}

function text(value, max) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, max) : null;
}

function isoFromMs(value) {
  const ms = Number(value);
  if (!Number.isFinite(ms) || ms <= 0) return null;
  const date = new Date(ms);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function normalizePlayers(raw) {
  const out = [];
  const seen = new Set();
  for (const entry of Array.isArray(raw) ? raw : []) {
    const name = text(entry, 40);
    if (!name) continue;
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(name);
    if (out.length === 2) break;
  }
  return out;
}

function normalizeGame(raw) {
  if (!raw || typeof raw !== 'object') throw new HttpError(400, 'A game object is required.');
  const id = String(raw.id || '').trim();
  if (!UUID.test(id)) throw new HttpError(400, 'game.id must be a UUID.');
  const url = text(raw.url, 2048);
  if (!url) throw new HttpError(400, 'game.url is required.');
  const status = raw.status === 'finished' ? 'finished' : 'live';
  const moveCount = Number(raw.moveCount);
  return {
    id,
    site: text(raw.site, 40) || 'chess',
    siteName: text(raw.siteName, 80),
    url,
    gameKey: text(raw.gameKey, 300),
    username: text(raw.username, 40),
    players: normalizePlayers(raw.players),
    white: text(raw.white, 40),
    black: text(raw.black, 40),
    myColor: raw.myColor === 'w' || raw.myColor === 'b' ? raw.myColor : null,
    role: ['player', 'spectator', 'unknown'].includes(raw.role) ? raw.role : 'unknown',
    result: RESULTS.has(raw.result) ? raw.result : null,
    status,
    startFen: text(raw.startFen, 120),
    finalFen: text(raw.finalFen, 120),
    partial: raw.partial === true,
    truncated: raw.truncated === true,
    moveCount: Number.isInteger(moveCount) ? Math.max(0, Math.min(MAX_MOVES, moveCount)) : 0,
    startedAt: isoFromMs(raw.startedAt),
    endedAt: isoFromMs(raw.endedAt),
  };
}

function normalizeMoves(raw) {
  const out = [];
  const seen = new Set();
  for (const entry of Array.isArray(raw) ? raw : []) {
    if (!entry || typeof entry !== 'object') continue;
    const ply = Number(entry.ply);
    if (!Number.isInteger(ply) || ply < 1 || ply > MAX_MOVES || seen.has(ply)) continue;
    const san = text(entry.san, 16);
    if (!san) continue;
    seen.add(ply);
    out.push({
      ply,
      san,
      uci: text(entry.uci, 8),
      fen: text(entry.fen, 120),
      played_at: isoFromMs(entry.at),
    });
  }
  return out.sort((a, b) => a.ply - b.ply);
}

function gameJson(row) {
  return {
    id: row.id,
    site: row.site,
    siteName: row.site_name,
    url: row.url,
    gameKey: row.game_key,
    username: row.username,
    players: Array.isArray(row.players) ? row.players : [],
    white: row.white,
    black: row.black,
    myColor: row.my_color,
    role: row.role,
    result: row.result,
    status: row.status,
    startFen: row.start_fen,
    finalFen: row.final_fen,
    partial: row.partial === true,
    truncated: row.truncated === true,
    moveCount: row.move_count,
    startedAt: row.started_at,
    endedAt: row.ended_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function moveJson(row) {
  return {
    ply: row.ply,
    san: row.san,
    uci: row.uci,
    fen: row.fen,
    at: row.played_at,
  };
}

function database(env) {
  if (!env.DATABASE_URL) throw new HttpError(500, 'DATABASE_URL is not configured.');
  if (!database.client) database.client = neon(env.DATABASE_URL);
  return database.client;
}

async function digest(value) {
  const bytes = new TextEncoder().encode(String(value || ''));
  return new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
}

async function authorized(request, env) {
  const expected = String(env.RECORDER_TOKEN || '');
  if (!expected) return false;
  const match = /^Bearer\s+(.+)$/i.exec(request.headers.get('authorization') || '');
  if (!match) return false;
  const [given, wanted] = await Promise.all([digest(match[1].trim()), digest(expected)]);
  if (given.length !== wanted.length) return false;
  let diff = 0;
  for (let i = 0; i < given.length; i++) diff |= given[i] ^ wanted[i];
  return diff === 0;
}

async function saveGame(request, env) {
  let body;
  try {
    body = await request.json();
  } catch {
    throw new HttpError(400, 'The request body must be JSON.');
  }
  const game = normalizeGame(body?.game);
  const moves = normalizeMoves(body?.moves);
  const sql = database(env);
  const moveCount = Math.max(game.moveCount, moves.length);
  const moveJsonText = JSON.stringify(moves);

  const statements = [
    sql`
      INSERT INTO games (
        id, site, site_name, url, game_key, username, players, white, black,
        my_color, role, result, status, start_fen, final_fen, partial,
        truncated, move_count, started_at, ended_at, updated_at
      ) VALUES (
        ${game.id}, ${game.site}, ${game.siteName}, ${game.url}, ${game.gameKey},
        ${game.username}, ${JSON.stringify(game.players)}::jsonb, ${game.white},
        ${game.black}, ${game.myColor}, ${game.role}, ${game.result},
        ${game.status}, ${game.startFen}, ${game.finalFen}, ${game.partial},
        ${game.truncated}, ${moveCount}, ${game.startedAt}, ${game.endedAt}, now()
      )
      ON CONFLICT (id) DO UPDATE SET
        site = EXCLUDED.site,
        site_name = EXCLUDED.site_name,
        url = EXCLUDED.url,
        game_key = EXCLUDED.game_key,
        username = COALESCE(EXCLUDED.username, games.username),
        players = EXCLUDED.players,
        white = COALESCE(EXCLUDED.white, games.white),
        black = COALESCE(EXCLUDED.black, games.black),
        my_color = COALESCE(EXCLUDED.my_color, games.my_color),
        role = EXCLUDED.role,
        result = COALESCE(EXCLUDED.result, games.result),
        status = EXCLUDED.status,
        start_fen = COALESCE(EXCLUDED.start_fen, games.start_fen),
        final_fen = COALESCE(EXCLUDED.final_fen, games.final_fen),
        partial = games.partial AND EXCLUDED.partial,
        truncated = games.truncated OR EXCLUDED.truncated,
        move_count = GREATEST(games.move_count, EXCLUDED.move_count),
        started_at = COALESCE(games.started_at, EXCLUDED.started_at),
        ended_at = CASE WHEN EXCLUDED.status = 'live' THEN NULL ELSE COALESCE(EXCLUDED.ended_at, games.ended_at) END,
        updated_at = now()
    `,
  ];
  if (moves.length) {
    statements.push(sql`
      INSERT INTO moves (game_id, ply, san, uci, fen, played_at)
      SELECT ${game.id}, x.ply, x.san, x.uci, x.fen, x.played_at
      FROM jsonb_to_recordset(${moveJsonText}::jsonb)
        AS x(ply integer, san text, uci text, fen text, played_at timestamptz)
      ON CONFLICT (game_id, ply) DO NOTHING
    `);
  }
  await sql.transaction(statements);

  return json({ ok: true, id: game.id, moves: moves.length, moveCount });
}

async function listGames(request, env) {
  const url = new URL(request.url);
  const requested = Number(url.searchParams.get('limit'));
  const limit = Number.isInteger(requested) ? Math.max(1, Math.min(200, requested)) : 50;
  const sql = database(env);
  const rows = await sql`
    SELECT id, site, site_name, url, game_key, username, players, white, black,
           my_color, role, result, status, start_fen, final_fen, partial,
           truncated, move_count, started_at, ended_at, created_at, updated_at
    FROM games
    ORDER BY updated_at DESC
    LIMIT ${limit}
  `;
  return json({ games: rows.map(gameJson) });
}

async function readGame(id, env) {
  const sql = database(env);
  const [games, moves] = await sql.transaction([
    sql`
      SELECT id, site, site_name, url, game_key, username, players, white, black,
             my_color, role, result, status, start_fen, final_fen, partial,
             truncated, move_count, started_at, ended_at, created_at, updated_at
      FROM games WHERE id = ${id}
    `,
    sql`SELECT ply, san, uci, fen, played_at FROM moves WHERE game_id = ${id} ORDER BY ply`,
  ]);
  if (!games.length) throw new HttpError(404, 'That game is not stored.');
  return json({ game: gameJson(games[0]), moves: moves.map(moveJson) });
}

async function deleteGame(id, env) {
  const sql = database(env);
  const rows = await sql`DELETE FROM games WHERE id = ${id} RETURNING id`;
  if (!rows.length) throw new HttpError(404, 'That game is not stored.');
  return json({ ok: true, id });
}

async function route(request, env) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, '') || '/';

  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders() });
  if (path === '/api/health' && request.method === 'GET') {
    return json({ ok: true, database: Boolean(env.DATABASE_URL), auth: Boolean(env.RECORDER_TOKEN) });
  }
  if (!path.startsWith('/api/')) return json({ error: 'Not found.' }, 404);
  if (!(await authorized(request, env))) return json({ error: 'Unauthorized.' }, 401);

  if (path === '/api/games' && request.method === 'POST') return saveGame(request, env);
  if (path === '/api/games' && request.method === 'GET') return listGames(request, env);

  const match = /^\/api\/games\/([^/]+)$/.exec(path);
  if (match) {
    const id = match[1];
    if (!UUID.test(id)) throw new HttpError(400, 'The game id must be a UUID.');
    if (request.method === 'GET') return readGame(id, env);
    if (request.method === 'DELETE') return deleteGame(id, env);
  }
  return json({ error: 'Not found.' }, 404);
}

export default {
  async fetch(request, env) {
    try {
      return await route(request, env);
    } catch (err) {
      if (err instanceof HttpError) return json({ error: err.message }, err.status);
      console.error('recorder api error', err);
      return json({ error: 'The recorder API could not finish that request.' }, 500);
    }
  },
};
