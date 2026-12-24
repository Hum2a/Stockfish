-- Neon Postgres schema for recorded chess games.
-- Run with `npm run migrate --prefix deploy/api` after setting DATABASE_URL.
-- Idempotent: CREATE TABLE/INDEX IF NOT EXISTS only, safe to re-run on an
-- existing database (no DROP, TRUNCATE, or destructive ALTER).

CREATE TABLE IF NOT EXISTS games (
  id uuid PRIMARY KEY,
  site text NOT NULL DEFAULT 'chess',
  site_name text,
  url text NOT NULL,
  game_key text,
  username text,
  players jsonb NOT NULL DEFAULT '[]'::jsonb,
  white text,
  black text,
  my_color text,
  role text,
  result text,
  status text NOT NULL DEFAULT 'live',
  start_fen text,
  final_fen text,
  partial boolean NOT NULL DEFAULT false,
  truncated boolean NOT NULL DEFAULT false,
  move_count integer NOT NULL DEFAULT 0,
  started_at timestamptz,
  ended_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS games_updated_at_idx ON games (updated_at DESC);
CREATE INDEX IF NOT EXISTS games_game_key_idx ON games (game_key);
CREATE INDEX IF NOT EXISTS games_status_idx ON games (status);

CREATE TABLE IF NOT EXISTS moves (
  game_id uuid NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  ply integer NOT NULL,
  san text NOT NULL,
  uci text,
  fen text,
  played_at timestamptz,
  PRIMARY KEY (game_id, ply)
);

CREATE INDEX IF NOT EXISTS moves_played_at_idx ON moves (played_at);
