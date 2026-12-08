import { describe, expect, it } from 'vitest';
import {
  AnalysisStoppedError,
  AnalysisSupersededError,
  EngineClosedError,
  createEngine,
} from '../src/engine.js';
import { OwnGameRefusedError } from '../src/fair-play.js';
import type { WorkerLike } from '../src/types.js';

class FakeWorker implements WorkerLike {
  static last: FakeWorker;
  sent: string[] = [];
  onmessage: ((event: { data: unknown }) => void) | null = null;
  terminated = false;

  constructor() {
    FakeWorker.last = this;
  }

  postMessage(command: string) {
    this.sent.push(command);
  }

  terminate() {
    this.terminated = true;
  }

  emit(line: string) {
    this.onmessage?.({ data: line });
  }
}

function readyEngine() {
  const engine = createEngine({ Worker: FakeWorker, workerUrl: 'stockfish.js' });
  const worker = FakeWorker.last;
  worker.emit('uciok');
  worker.emit('readyok');
  return { engine, worker };
}

describe('createEngine', () => {
  it('waits for readyok, then stops an old search and ignores its late output', async () => {
    const infos: Array<[string, number | undefined]> = [];
    const bests: string[] = [];
    const engine = createEngine({ Worker: FakeWorker, workerUrl: 'stockfish.js' });
    engine.on('info', (info, request) => infos.push([request.fen, info.depth]));
    engine.on('bestmove', (result) => bests.push(result.bestMove));
    const worker = FakeWorker.last;

    const first = engine.analyse({ fen: 'A', depth: 10, multipv: 1 });
    expect(worker.sent).not.toContain('position fen A');
    worker.emit('uciok');
    worker.emit('readyok');
    expect(worker.sent).toContain('position fen A');
    expect(worker.sent).toContain('go depth 10');

    worker.emit('info depth 1 score cp 10 pv e2e4');
    const replaced = engine.analyse({ fen: 'B', depth: 10, multipv: 2 });
    const start = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
    const third = engine.analyse({ fen: start, depth: 10, multipv: 2 });
    await expect(replaced).rejects.toBeInstanceOf(AnalysisSupersededError);
    expect(worker.sent.filter((command) => command === 'stop')).toHaveLength(1);

    worker.emit('info depth 2 score cp 12 pv e2e4');
    worker.emit('bestmove e2e4');
    await expect(first).rejects.toBeInstanceOf(AnalysisSupersededError);
    expect(worker.sent).not.toContain('position fen B');
    expect(worker.sent).toContain(`position fen ${start}`);
    expect(worker.sent).toContain('setoption name MultiPV value 2');

    worker.emit('info depth 1 score cp 5 multipv 2 pv d2d4');
    worker.emit('bestmove d2d4 ponder d7d5');
    const result = await third;

    expect(infos).toEqual([['A', 1], [start, 1]]);
    expect(bests).toEqual(['d2d4']);
    expect(result.bestMove).toBe('d2d4');
    expect(result.ponder).toBe('d7d5');
    expect(result.lines[0]?.pv).toEqual(['d2d4']);
    expect(result.views[0]?.san).toBe('d4');
  });

  it('sends custom threads and hash, then returns to the defaults', () => {
    const { engine, worker } = readyEngine();
    const pending = engine.analyse({ fen: 'A', depth: 8, multipv: 1, threads: 4, hash: 64 });
    pending.catch(() => {});
    expect(worker.sent).toContain('setoption name Threads value 4');
    expect(worker.sent).toContain('setoption name Hash value 64');
    worker.emit('bestmove e2e4');
    const next = engine.analyse({ fen: 'B', depth: 8, multipv: 1 });
    next.catch(() => {});
    expect(worker.sent).toContain('setoption name Threads value 1');
    expect(worker.sent).toContain('setoption name Hash value 16');
    worker.emit('bestmove e2e4');
  });

  it('prefers movetime over depth and appends UCI moves', () => {
    const { engine, worker } = readyEngine();
    const pending = engine.analyse({ fen: 'A', depth: 20, movetime: 500, moves: ['e2e4', 'e7e5'] });
    pending.catch(() => {});
    expect(worker.sent).toContain('position fen A moves e2e4 e7e5');
    expect(worker.sent).toContain('go movetime 500');
    expect(worker.sent).not.toContain('go depth 20');
    worker.emit('bestmove g1f3');
  });

  it('rejects a stopped search and a search after terminate', async () => {
    const { engine, worker } = readyEngine();
    const pending = engine.analyse({ fen: 'A', depth: 8 });
    engine.stop();
    expect(worker.sent).toContain('stop');
    worker.emit('bestmove e2e4');
    await expect(pending).rejects.toBeInstanceOf(AnalysisStoppedError);

    engine.terminate();
    expect(worker.terminated).toBe(true);
    await expect(engine.analyse({ fen: 'B' })).rejects.toBeInstanceOf(EngineClosedError);
  });

  it('rejects ready when the worker is terminated before uciok', async () => {
    const engine = createEngine({ Worker: FakeWorker, workerUrl: 'stockfish.js' });
    engine.terminate();
    await expect(engine.ready).rejects.toBeInstanceOf(EngineClosedError);
    expect(FakeWorker.last.terminated).toBe(true);
  });

  it('refuses a search marked as the user\'s own live game', async () => {
    const { engine, worker } = readyEngine();
    await expect(engine.analyse({
      fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
      playingOwnGame: true,
    })).rejects.toBeInstanceOf(OwnGameRefusedError);
    expect(worker.sent.some((command) => command.startsWith('go'))).toBe(false);
  });

  it('requires a worker URL when no Node engine is injected', () => {
    const holder = globalThis as { Worker?: unknown };
    const previous = holder.Worker;
    holder.Worker = undefined;
    expect(() => createEngine()).toThrow(/workerUrl/);
    holder.Worker = previous;
  });
});
