import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { FAIR_PLAY_INTENT } from '../src/fair-play.js';

describe('fair play', () => {
  it('states that engine help is not for a live game the user is playing', () => {
    expect(FAIR_PLAY_INTENT).toMatch(/live game the user is playing/i);
    expect(FAIR_PLAY_INTENT).toMatch(/does not connect to live chess sites/i);
    expect(FAIR_PLAY_INTENT).toMatch(/does not bypass/i);
  });

  it('keeps the package free of live-site adapters', () => {
    const source = ['engine.ts', 'index.ts', 'node.ts', 'commentary.ts', 'fair-play.ts']
      .map((name) => readFileSync(new URL(`../src/${name}`, import.meta.url), 'utf8'))
      .join('\n');
    expect(source).not.toMatch(/chess\.com/i);
    expect(source).not.toMatch(/lichess\.org/i);
    expect(source).not.toMatch(/content-script|manifest\.json|chrome\.tabs/);
  });
});
