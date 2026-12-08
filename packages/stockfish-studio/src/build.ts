/**
 * Engine files shipped in this package. The neural net is inside the lite
 * WASM file (Stockfish.js "lite"), not a separate NNUE download.
 *
 * Byte sizes are the Stockfish.js 19.0.1 lite-single release assets.
 */
export const STOCKFISH_BUILD = {
  id: 'stockfish-19-lite-single',
  stockfish: '19',
  stockfishJs: '19.0.1',
  script: 'stockfish-19-lite-single.js',
  wasm: 'stockfish-19-lite-single.wasm',
  network: 'nn-61e7af4bb97d',
  threads: 'single',
  bytes: {
    script: 28230,
    wasm: 1845971,
  },
} as const;
