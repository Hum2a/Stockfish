import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { createEngine } from './engine.js';
import type { CreateEngineOptions, NodeStockfish, StockfishEngine } from './types.js';

export interface NodeEngineOptions extends Omit<CreateEngineOptions, 'nodeEngine' | 'Worker' | 'workerUrl'> {
  /** Filesystem path to a Stockfish.js build. Defaults to the bundled lite-single script. */
  enginePath?: string;
}

/** Path to the Stockfish 19 lite single-threaded script shipped with this package. */
export function bundledEnginePath(): string {
  return fileURLToPath(new URL('../engine/stockfish-19-lite-single.js', import.meta.url));
}

/**
 * Load the bundled Stockfish 19 lite-single WASM build in Node and speak UCI
 * through the same wrapper the browser uses. The matching `.wasm` file is
 * read from beside the script.
 */
export function createNodeEngine(options: NodeEngineOptions = {}): StockfishEngine {
  const require = createRequire(import.meta.url);
  const enginePath = options.enginePath ?? bundledEnginePath();
  const factory = require(enginePath) as () => NodeStockfish;
  const nodeEngine = factory();
  return createEngine({ nodeEngine });
}

export {
  createEngine,
  AnalysisStoppedError,
  AnalysisSupersededError,
  EngineClosedError,
} from './engine.js';
export { FAIR_PLAY_INTENT, OwnGameRefusedError } from './fair-play.js';
export { parseBestMove, parseInfo } from './parse.js';
export * from './commentary.js';
export * from './notation.js';
export { STOCKFISH_BUILD } from './build.js';
export type {
  AnalyseRequest,
  AnalysisResult,
  CreateEngineOptions,
  InfoLine,
  LineView,
  Score,
  StockfishEngine,
} from './types.js';
