import { describe, expect, it } from 'vitest';
import { STOCKFISH_BUILD } from '../src/build.js';
import { bundledEnginePath, createNodeEngine } from '../src/node.js';

const foolsmate = 'rnbqkbnr/pppp1ppp/8/4p3/6P1/5P2/PPPPP2P/RNBQKBNR b KQkq g3 0 2';

describe('bundled Stockfish in Node', () => {
  it('finds the mate in one and a second line', async () => {
    const engine = createNodeEngine();
    const infos: Array<{ multipv: number; scoreType: string; score: number }> = [];
    engine.on('info', (info) => infos.push({ multipv: info.multipv, scoreType: info.scoreType, score: info.score }));
    try {
      await engine.ready;
      const result = await engine.analyse({ fen: foolsmate, depth: 8, multipv: 2 });
      expect(result.bestMove).toBe('d8h4');
      const top = infos.filter((line) => line.multipv === 1).at(-1);
      expect(top).toMatchObject({ scoreType: 'mate', score: 1 });
      expect(infos.some((line) => line.multipv === 2)).toBe(true);
      expect(result.views[0]?.san).toBe('Qh4#');
      expect(STOCKFISH_BUILD.id).toBe('stockfish-19-lite-single');
      expect(STOCKFISH_BUILD.bytes.wasm).toBeGreaterThan(1_000_000);
    } finally {
      engine.terminate();
    }
  });
});
