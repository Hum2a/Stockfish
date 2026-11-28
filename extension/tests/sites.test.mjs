import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BUILTIN_SITES, normalizeSite, normalizeSiteOrigin, normalizeSites, publicSite,
  siteForUrl, siteMatches,
} from '../dist/sites.js';

test('site origins accept https and localhost, and reject everything else', () => {
  assert.equal(normalizeSiteOrigin('https://lichess.org'), 'https://lichess.org');
  assert.equal(normalizeSiteOrigin('https://www.lichess.org/play'), 'https://www.lichess.org');
  assert.equal(normalizeSiteOrigin('http://localhost:5173'), 'http://localhost:5173');
  assert.equal(normalizeSiteOrigin('http://127.0.0.1:8080/game'), 'http://127.0.0.1:8080');
  assert.equal(normalizeSiteOrigin('http://example.com'), null);
  assert.equal(normalizeSiteOrigin('ftp://example.com'), null);
  assert.equal(normalizeSiteOrigin('javascript:alert(1)'), null);
  assert.equal(normalizeSiteOrigin('https://user:pass@example.com'), null);
  assert.equal(normalizeSiteOrigin('https://*.example.com'), null);
  assert.equal(normalizeSiteOrigin('not a url'), null);
});

test('a custom site gets stable hosts, matches, and a name', () => {
  const site = normalizeSite({ origin: 'https://www.lichess.org', name: 'Lichess' });
  assert.equal(site.id, 'site-lichess-org');
  assert.equal(site.name, 'Lichess');
  assert.deepEqual(site.hosts, ['lichess.org', 'www.lichess.org']);
  assert.deepEqual(site.matches, ['https://lichess.org/*', 'https://www.lichess.org/*']);
  assert.equal(site.builtin, false);
  assert.equal(normalizeSite('https://lichess.org').name, 'lichess.org');
});

test('Chess.com is built in and cannot be registered twice', () => {
  assert.equal(normalizeSite('https://www.chess.com'), null);
  assert.equal(normalizeSite('https://live.chess.com'), null);
  assert.equal(BUILTIN_SITES[0].id, 'chess-com');
  const listed = publicSite(BUILTIN_SITES[0]);
  assert.equal(listed.builtin, true);
  assert.ok(listed.hosts.includes('www.chess.com'));
});

test('custom sites are deduplicated and capped', () => {
  const raw = [
    'https://lichess.org',
    'https://www.lichess.org',
    'https://chess24.com',
    ...Array.from({ length: 10 }, (_, i) => `https://site${i}.example`),
  ];
  const sites = normalizeSites(raw);
  assert.equal(sites.length, 8);
  assert.equal(sites.filter((site) => site.hosts.includes('lichess.org')).length, 1);
  assert.deepEqual(normalizeSites('not an array'), []);
});

test('URL lookup matches the built-in app and added apps only', () => {
  const custom = normalizeSites(['https://lichess.org']);
  assert.equal(siteForUrl('https://www.chess.com/game/live/1').id, 'chess-com');
  assert.equal(siteForUrl('https://chess.com/analysis').id, 'chess-com');
  assert.equal(siteForUrl('https://lichess.org/abc', custom).id, 'site-lichess-org');
  assert.equal(siteForUrl('https://www.lichess.org/abc', custom).id, 'site-lichess-org');
  assert.equal(siteForUrl('https://evil.example/chess.com'), null);
  assert.equal(siteForUrl('chrome://extensions'), null);
  assert.equal(siteForUrl('not a url'), null);
});

test('registered matches include the built-in hosts and custom origins', () => {
  const matches = siteMatches(normalizeSites(['https://lichess.org']));
  assert.ok(matches.includes('https://www.chess.com/*'));
  assert.ok(matches.includes('https://chess.com/*'));
  assert.ok(matches.includes('https://lichess.org/*'));
  assert.equal(new Set(matches).size, matches.length);
});
