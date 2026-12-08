/** A centipawn or mate score, always from White's point of view in commentary helpers. */
export interface Score {
  type: string;
  value: number;
}

/** A parsed UCI `info` line that carries a score and a principal variation. */
export interface InfoLine {
  multipv: number;
  depth?: number;
  seldepth?: number;
  nodes?: number;
  nps?: number;
  scoreType: string;
  score: number;
  pv: string[];
}

export interface AnalyseRequest {
  /** Position to search. Six-field FEN. */
  fen: string;
  /** Search limit in plies. Used when `movetime` is omitted. Default 12. */
  depth?: number;
  /** Search limit in milliseconds. When set, it is sent instead of `depth`. */
  movetime?: number;
  /** How many lines to keep. Default 1. */
  multipv?: number;
  /** UCI Threads. The bundled lite single-threaded build accepts only 1. Default 1. */
  threads?: number;
  /** UCI Hash in megabytes. Default 16. */
  hash?: number;
  /** UCI moves played from `fen` before the search, in UCI notation. */
  moves?: string[];
  /**
   * Set this when the position is from a game the user is currently playing.
   * The engine refuses the search. This package cannot see the board site;
   * the host has to set the flag, and the studio app keeps its own guards.
   */
  playingOwnGame?: boolean;
}

export interface LineView {
  multipv: number;
  san: string;
  uci: string;
  pv: string;
  evalText: string;
  score: Score;
  whitePercent: number;
  depth?: number;
}

export interface AnalysisResult {
  fen: string;
  bestMove: string;
  ponder: string | null;
  lines: InfoLine[];
  views: LineView[];
}

export interface NodeStockfish {
  listener?: (line: string) => void;
  processCommand: (command: string) => void;
  terminate?: () => void;
}

export interface WorkerLike {
  postMessage(message: string): void;
  terminate(): void;
  onmessage: ((event: { data: unknown }) => void) | null;
}

export interface WorkerConstructor {
  new (url: string | URL): WorkerLike;
}

export interface CreateEngineOptions {
  /**
   * Browser: URL of the Stockfish worker script. The matching `.wasm` file
   * must be served from the same directory. Ignored when `nodeEngine` is set.
   */
  workerUrl?: string | URL;
  /** Worker implementation. Tests pass a fake. Defaults to the global `Worker`. */
  Worker?: WorkerConstructor;
  /** An already constructed Node engine. `createNodeEngine` sets this. */
  nodeEngine?: NodeStockfish;
}

export type EngineEventMap = {
  info: (info: InfoLine, request: AnalyseRequest) => void;
  bestmove: (result: AnalysisResult, request: AnalyseRequest) => void;
  ready: () => void;
};

export interface StockfishEngine {
  /** Resolves after UCI `readyok`. */
  readonly ready: Promise<void>;
  /**
   * Start a search. A newer call stops the one in progress.
   * The replaced promise rejects with `AnalysisSupersededError`.
   * `stop()` rejects the active promise with `AnalysisStoppedError`.
   */
  analyse(request: AnalyseRequest): Promise<AnalysisResult>;
  stop(): void;
  terminate(): void;
  on<K extends keyof EngineEventMap>(event: K, handler: EngineEventMap[K]): () => void;
}
