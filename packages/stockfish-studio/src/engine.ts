import { buildLineViews } from './commentary.js';
import { OwnGameRefusedError } from './fair-play.js';
import { parseBestMove, parseInfo } from './parse.js';
import type {
  AnalyseRequest,
  AnalysisResult,
  CreateEngineOptions,
  EngineEventMap,
  InfoLine,
  NodeStockfish,
  StockfishEngine,
  WorkerLike,
} from './types.js';

export class EngineClosedError extends Error {
  constructor() {
    super('The engine has been terminated.');
    this.name = 'EngineClosedError';
  }
}

export class AnalysisSupersededError extends Error {
  constructor() {
    super('This search was replaced by a newer position.');
    this.name = 'AnalysisSupersededError';
  }
}

export class AnalysisStoppedError extends Error {
  constructor() {
    super('The search was stopped.');
    this.name = 'AnalysisStoppedError';
  }
}

interface Transport {
  send(command: string): void;
  terminate(): void;
  listen(onLine: (line: string) => void): void;
}

class SearchJob {
  readonly lines = new Map<number, InfoLine>();
  readonly promise: Promise<AnalysisResult>;
  private settled = false;
  resolve!: (result: AnalysisResult) => void;
  reject!: (error: Error) => void;

  constructor(readonly request: AnalyseRequest) {
    this.promise = new Promise<AnalysisResult>((resolve, reject) => {
      this.resolve = (result) => {
        if (this.settled) return;
        this.settled = true;
        resolve(result);
      };
      this.reject = (error) => {
        if (this.settled) return;
        this.settled = true;
        reject(error);
      };
    });
  }
}

// Stockfish.js sometimes delivers several UCI commands in one callback with no
// newline, for example "uciokuciokreadyok". Longer keywords are tried first so
// "info" is not read as "id".
const UCI_KEYWORDS = ['Stockfish', 'bestmove', 'readyok', 'option', 'uciok', 'info', 'id'];

function gluedCommandStarts(chunk: string): number[] {
  const starts = [0];
  for (let i = 1; i < chunk.length; i++) {
    const previous = chunk[i - 1];
    if (previous === ' ' || previous === '\t') continue;
    for (const keyword of UCI_KEYWORDS) {
      if (!chunk.startsWith(keyword, i)) continue;
      const after = i + keyword.length;
      const next = chunk[after];
      const followedByCommand = next !== undefined && UCI_KEYWORDS.some((name) => chunk.startsWith(name, after));
      if (next === undefined || next === ' ' || next === '\t' || followedByCommand) {
        starts.push(i);
        break;
      }
    }
  }
  return starts;
}

export function splitEngineOutput(text: string): string[] {
  const lines: string[] = [];
  for (const chunk of text.split(/\r?\n/)) {
    if (!chunk) continue;
    const starts = gluedCommandStarts(chunk);
    for (let i = 0; i < starts.length; i++) {
      const line = chunk.slice(starts[i], starts[i + 1] ?? chunk.length).trim();
      if (line) lines.push(line);
    }
  }
  return lines;
}

function linesOf(text: unknown, onLine: (line: string) => void) {
  for (const line of splitEngineOutput(String(text))) onLine(line);
}

function fromWorker(worker: WorkerLike): Transport {
  return {
    send(command) { worker.postMessage(command); },
    terminate() { worker.terminate(); },
    listen(onLine) {
      worker.onmessage = (event) => linesOf(event.data, onLine);
    },
  };
}

function fromNode(engine: NodeStockfish): Transport {
  // Stockfish.js sometimes passes the whole stdout so far, not just the new
  // line. Re-reading that buffer sends "isready" again and the engine never
  // reaches the search.
  let seen = '';
  return {
    send(command) { engine.processCommand(command); },
    terminate() { engine.terminate?.(); },
    listen(onLine) {
      engine.listener = (line) => {
        const text = String(line);
        const fresh = text.startsWith(seen) ? text.slice(seen.length) : text;
        seen = text.startsWith(seen) ? text : seen + text;
        if (fresh) linesOf(fresh, onLine);
      };
    },
  };
}

function globalWorker(): CreateEngineOptions['Worker'] | undefined {
  const candidate = (globalThis as { Worker?: CreateEngineOptions['Worker'] }).Worker;
  return typeof candidate === 'function' ? candidate : undefined;
}

function connect(options: CreateEngineOptions): Transport {
  if (options.nodeEngine) return fromNode(options.nodeEngine);
  const WorkerImpl = options.Worker ?? globalWorker();
  if (!options.workerUrl || !WorkerImpl) {
    throw new Error(
      'Pass workerUrl pointing at a Stockfish worker script (the matching .wasm file must sit beside it). In Node, use createNodeEngine from @hum2a/stockfish-studio/node, which loads the bundled lite-single build.',
    );
  }
  return fromWorker(new WorkerImpl(options.workerUrl));
}

/**
 * Start a Stockfish worker (browser) or use a Node engine passed in
 * `nodeEngine`. Sends `uci` immediately. Does not look at any chess site.
 */
export function createEngine(options: CreateEngineOptions = {}): StockfishEngine {
  const transport = connect(options);
  const listeners: { [K in keyof EngineEventMap]: Set<EngineEventMap[K]> } = {
    info: new Set(),
    bestmove: new Set(),
    ready: new Set(),
  };

  let readyFlag = false;
  let uciOk = false;
  let searching = false;
  let stopping = false;
  let closed = false;
  let threads = 1;
  let hash = 16;
  let current: SearchJob | null = null;
  let queued: SearchJob | null = null;
  let resolveReady: () => void = () => {};
  let rejectReady: (error: Error) => void = () => {};
  const ready = new Promise<void>((resolve, reject) => {
    resolveReady = resolve;
    rejectReady = reject;
  });
  // Callers who never await `ready` should not see an unhandled rejection on terminate.
  // Awaiting `ready` still rejects.
  ready.catch(() => {});

  function emit<K extends keyof EngineEventMap>(event: K, ...args: Parameters<EngineEventMap[K]>) {
    for (const handler of listeners[event]) {
      (handler as (...handlerArgs: Parameters<EngineEventMap[K]>) => void)(...args);
    }
  }

  function start() {
    const job = queued;
    queued = null;
    if (!job || closed) return;
    current = job;
    searching = true;
    const nextThreads = job.request.threads ?? 1;
    const nextHash = job.request.hash ?? 16;
    if (nextThreads !== threads) {
      transport.send(`setoption name Threads value ${nextThreads}`);
      threads = nextThreads;
    }
    if (nextHash !== hash) {
      transport.send(`setoption name Hash value ${nextHash}`);
      hash = nextHash;
    }
    transport.send(`setoption name MultiPV value ${job.request.multipv ?? 1}`);
    const moves = job.request.moves?.length ? ` moves ${job.request.moves.join(' ')}` : '';
    transport.send(`position fen ${job.request.fen}${moves}`);
    if (job.request.movetime != null) transport.send(`go movetime ${job.request.movetime}`);
    else transport.send(`go depth ${job.request.depth ?? 12}`);
  }

  function kick() {
    if (!readyFlag || closed) return;
    if (searching) {
      if (!stopping) {
        stopping = true;
        transport.send('stop');
      }
      return;
    }
    start();
  }

  function handle(line: string) {
    if (closed) return;
    if (line === 'uciok') {
      if (!uciOk) {
        uciOk = true;
        transport.send('isready');
      }
    } else if (line === 'readyok') {
      if (!readyFlag) {
        readyFlag = true;
        resolveReady();
        emit('ready');
        start();
      }
    } else if (line.startsWith('info')) {
      if (!searching || stopping || !current) return;
      const info = parseInfo(line);
      if (!info) return;
      current.lines.set(info.multipv, info);
      emit('info', info, current.request);
    } else if (line.startsWith('bestmove')) {
      const wasStopped = stopping;
      searching = false;
      stopping = false;
      const job = current;
      current = null;
      const parsed = parseBestMove(line);
      if (queued) {
        job?.reject(new AnalysisSupersededError());
        start();
      } else if (wasStopped || !job) {
        job?.reject(new AnalysisStoppedError());
      } else {
        const lines = [...job.lines.values()].sort((a, b) => a.multipv - b.multipv);
        const result: AnalysisResult = {
          fen: job.request.fen,
          bestMove: parsed?.bestMove ?? '',
          ponder: parsed?.ponder ?? null,
          lines,
          views: buildLineViews(job.request.fen, lines),
        };
        emit('bestmove', result, job.request);
        job.resolve(result);
      }
    }
  }

  transport.listen(handle);
  transport.send('uci');

  return {
    ready,
    analyse(request) {
      if (closed) return Promise.reject(new EngineClosedError());
      if (request?.playingOwnGame) return Promise.reject(new OwnGameRefusedError());
      if (!request?.fen || typeof request.fen !== 'string') {
        return Promise.reject(new TypeError('analyse() requires a FEN string.'));
      }
      const job = new SearchJob(request);
      if (queued) queued.reject(new AnalysisSupersededError());
      queued = job;
      if (readyFlag) kick();
      return job.promise;
    },
    stop() {
      if (queued) {
        queued.reject(new AnalysisStoppedError());
        queued = null;
      }
      if (searching && !stopping) {
        stopping = true;
        transport.send('stop');
      }
    },
    terminate() {
      if (closed) return;
      closed = true;
      rejectReady(new EngineClosedError());
      current?.reject(new EngineClosedError());
      queued?.reject(new EngineClosedError());
      current = null;
      queued = null;
      transport.terminate();
    },
    on(event, handler) {
      listeners[event].add(handler);
      return () => listeners[event].delete(handler);
    },
  };
}
