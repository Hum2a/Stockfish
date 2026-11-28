// Registered chess apps. A registered app is a site the extension is allowed
// to watch for games. Chess.com is built in; other origins are added from the
// popup after Chrome grants access to that origin.

export const BUILTIN_SITES = Object.freeze([
  Object.freeze({
    id: 'chess-com',
    name: 'Chess.com',
    origin: 'https://www.chess.com',
    hosts: Object.freeze(['www.chess.com', 'chess.com']),
    matches: Object.freeze(['https://www.chess.com/*', 'https://chess.com/*']),
    builtin: true,
  }),
]);

const MAX_SITES = 8;
const MAX_NAME = 40;
const HOST = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i;

export function normalizeSiteOrigin(value) {
  try {
    const url = new URL(String(value || '').trim());
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    if (url.username || url.password) return null;
    if (!url.hostname || url.hostname.includes('*')) return null;
    const host = url.hostname.toLowerCase();
    const local = host === 'localhost' || host === '127.0.0.1';
    if (url.protocol !== 'https:' && !local) return null;
    if (!local && !HOST.test(host)) return null;
    return `${url.protocol}//${host}${url.port ? `:${url.port}` : ''}`;
  } catch {
    return null;
  }
}

function siteId(host) {
  return `site-${host.replace(/^www\./, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')}`;
}

// Accepts an origin string, or an object with origin/url and an optional name.
export function normalizeSite(raw) {
  const source = typeof raw === 'string' ? { origin: raw } : (raw && typeof raw === 'object' ? raw : {});
  const origin = normalizeSiteOrigin(source.origin || source.url);
  if (!origin) return null;
  const url = new URL(origin);
  const host = url.hostname.toLowerCase();
  const bare = host.replace(/^www\./, '');
  if (bare === 'chess.com' || bare.endsWith('.chess.com')) return null;
  const hosts = bare.includes('.') ? [bare, `www.${bare}`] : [bare];
  const matches = hosts.map((entry) => `${url.protocol}//${entry}${url.port ? `:${url.port}` : ''}/*`);
  const name = String(source.name || bare).trim().slice(0, MAX_NAME) || bare;
  return {
    id: siteId(bare),
    name,
    origin: `${url.protocol}//${bare}${url.port ? `:${url.port}` : ''}`,
    hosts,
    matches,
    builtin: false,
  };
}

export function normalizeSites(raw) {
  const out = [];
  const seen = new Set();
  for (const entry of Array.isArray(raw) ? raw : []) {
    const site = normalizeSite(entry);
    if (!site || seen.has(site.id)) continue;
    seen.add(site.id);
    out.push(site);
    if (out.length >= MAX_SITES) break;
  }
  return out;
}

export function allSites(custom = []) {
  return [...BUILTIN_SITES, ...normalizeSites(custom)];
}

export function siteForUrl(url, custom = []) {
  let parsed;
  try { parsed = new URL(String(url || '')); } catch { return null; }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
  const host = parsed.hostname.toLowerCase();
  return allSites(custom).find((site) => site.hosts.includes(host)) || null;
}

export function siteMatches(custom = []) {
  return [...new Set(allSites(custom).flatMap((site) => site.matches))];
}

export function publicSite(site) {
  return {
    id: site.id,
    name: site.name,
    origin: site.origin,
    hosts: [...site.hosts],
    matches: [...site.matches],
    builtin: site.builtin === true,
  };
}
