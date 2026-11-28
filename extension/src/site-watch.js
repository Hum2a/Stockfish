// Content script for registered chess apps. It only says "this page is open"
// and whether a board element is present. The service worker reads the board
// and decides whether a game is running. No page data is read here, so the
// same script works on any registered site.
(() => {
  if (globalThis.__stockfishSiteWatch) return;
  globalThis.__stockfishSiteWatch = true;

  const BOARD = 'wc-chess-board, chess-board, cg-board, [data-fen], [data-chess-board], .board-board, [class*="chessboard"]';
  const BOARD_GAP_MS = 700;
  const IDLE_GAP_MS = 4000;
  let lastPing = 0;
  let lastBoard = null;
  let scheduled = null;
  let reportedUrl = location.href;
  let alive = true;

  const hasBoard = () => {
    try { return Boolean(document.querySelector(BOARD)); } catch { return false; }
  };

  const send = (reason, board, force) => {
    if (!alive) return;
    const now = Date.now();
    const changed = lastBoard !== null && lastBoard !== board;
    const gap = board ? BOARD_GAP_MS : IDLE_GAP_MS;
    if (!force && !changed && now - lastPing < gap) return;
    if (!force && now - lastPing < 250) return;
    lastPing = now;
    lastBoard = board;
    try {
      const result = chrome.runtime.sendMessage({
        type: 'site-activity',
        href: location.href,
        reason,
        hasBoard: board,
      });
      if (result?.catch) result.catch(() => {});
    } catch {
      // The extension was reloaded or removed. Stop waking a dead context.
      alive = false;
    }
  };

  const ping = (reason, force = false) => {
    const board = hasBoard();
    // Mutations on a page with no board are noise, unless a board just left.
    if (!board && reason === 'mutation' && lastBoard !== true) return;
    send(reason, board, force || (lastBoard === true && !board));
  };

  const schedule = () => {
    if (!alive) return;
    clearTimeout(scheduled);
    scheduled = setTimeout(() => ping('mutation'), 350);
  };

  try {
    new MutationObserver(schedule).observe(document.documentElement, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['class', 'data-fen', 'data-square', 'data-piece'],
    });
  } catch { /* a very early document has no root yet; the poll below still runs */ }

  window.addEventListener('popstate', () => ping('popstate', true));
  window.addEventListener('hashchange', () => ping('hashchange', true));
  window.addEventListener('stockfish-commentary-location', () => ping('route', true));
  window.addEventListener('pageshow', () => ping('pageshow', true));

  setInterval(() => {
    if (!alive) return;
    if (location.href !== reportedUrl) {
      reportedUrl = location.href;
      ping('route', true);
      return;
    }
    ping('poll');
  }, 1000);

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => ping('load', true), { once: true });
  } else {
    ping('load', true);
  }
})();
