// Self-contained: Chrome serializes this function into the selected tab's
// isolated world. Read DOM only; never click, access page JS, or make moves.
export function readBoard(boardIndex = 0) {
  const scoped = boardIndex && typeof boardIndex === 'object';
  const index = scoped ? (Number(boardIndex.boardIndex) || 0) : boardIndex;
  const doc = scoped && boardIndex.doc ? boardIndex.doc : (typeof document === 'undefined' ? null : document);
  const view = doc && doc.defaultView ? doc.defaultView : globalThis;
  const styleOf = (el) => {
    try { return typeof view.getComputedStyle === 'function' ? view.getComputedStyle(el) : { display: 'block', visibility: 'visible' }; }
    catch { return { display: 'block', visibility: 'visible' }; }
  };
  const hostName = (view.location && view.location.hostname) || '';
  const visible = (el) => {
    const rect = el.getBoundingClientRect();
    const style = styleOf(el);
    return rect.width > 80 && rect.height > 80 && style.display !== 'none' && style.visibility !== 'hidden';
  };
  if (!doc) return { error: 'No document.', boardCount: 0 };
  const candidates = [...doc.querySelectorAll('wc-chess-board, chess-board, cg-board, [data-fen], [class*="board-b72b1"], [data-chess-board], .board-board, [class*="chessboard"]')]
    .filter(visible).filter((el, i, all) => !all.some((other, j) => i !== j && el.contains(other))).slice(0, 16);
  const root = candidates[index];
  if (!root) {
    const chessCom = /(^|\.)chess\.com$/i.test(hostName);
    return {
      error: candidates.length
        ? 'That board is no longer visible. Select it again.'
        : chessCom
          ? 'No chessboard on this Chess.com page. Open Analysis, a live game, or a replay — not the homepage — then click the extension again.'
          : 'No supported board found. Open a Chess.com board, Chessground board, or a board exposing data-fen.',
      boardCount: candidates.length,
    };
  }
  const orientation = root.closest('.flipped, .orientation-black, [data-orientation="black"]') ? 'b' : 'w';
  const base = { orientation, boardCount: candidates.length, boardIndex: index, host: hostName };
  const fen = root.closest('[data-fen]')?.getAttribute('data-fen');
  if (fen && /^([1-8pnbrqkPNBRQK]+\/){7}[1-8pnbrqkPNBRQK]+(?:\s|$)/.test(fen.trim())) {
    return { ...base, adapter: 'FEN board', placement: fen.trim().split(/\s/)[0], fen: fen.trim().split(/\s+/).length === 6 ? fen.trim() : null };
  }
  const squares = {};
  let adapter;
  if (root.matches('wc-chess-board, chess-board')) {
    adapter = 'Chess.com';
    for (const el of (root.shadowRoot || root).querySelectorAll('.piece')) {
      if (styleOf(el).visibility === 'hidden' || styleOf(el).display === 'none') continue;
      if (el.classList.contains('ghost') || el.classList.contains('dragging')) return { ...base, transient: true };
      const classes = el.getAttribute('class') || '';
      const piece = classes.match(/(?:^|\s)([wb])([pnbrqk])(?:\s|$)/);
      const square = classes.match(/(?:^|\s)square-([1-8])([1-8])(?:\s|$)/);
      if (!piece || !square) continue;
      const sq = 'abcdefgh'[Number(square[1]) - 1] + square[2];
      if (squares[sq]) return { ...base, transient: true };
      squares[sq] = piece[1] === 'w' ? piece[2].toUpperCase() : piece[2];
    }
  } else if (root.matches('cg-board')) {
    adapter = 'Chessground';
    const rect = root.getBoundingClientRect();
    const names = { pawn: 'p', knight: 'n', bishop: 'b', rook: 'r', queen: 'q', king: 'k' };
    for (const el of root.querySelectorAll('piece')) {
      if (styleOf(el).visibility === 'hidden' || styleOf(el).display === 'none') continue;
      if (el.classList.contains('ghost') || el.classList.contains('dragging') || el.classList.contains('anim')) return { ...base, transient: true };
      const type = Object.keys(names).find((name) => el.classList.contains(name));
      if (!type || (!el.classList.contains('white') && !el.classList.contains('black'))) continue;
      const r = el.getBoundingClientRect();
      const x = Math.round((r.left - rect.left) / (rect.width / 8));
      const y = Math.round((r.top - rect.top) / (rect.height / 8));
      if (x < 0 || x > 7 || y < 0 || y > 7) return { ...base, transient: true };
      const sq = 'abcdefgh'[orientation === 'b' ? 7 - x : x] + (orientation === 'b' ? y + 1 : 8 - y);
      if (squares[sq]) return { ...base, transient: true };
      squares[sq] = el.classList.contains('white') ? names[type].toUpperCase() : names[type];
    }
  } else {
    adapter = 'Annotated board';
    for (const el of root.querySelectorAll('[data-piece]')) {
      const square = el.closest('[data-square]')?.getAttribute('data-square');
      const piece = el.getAttribute('data-piece');
      if (!/^[a-h][1-8]$/.test(square || '') || !/^[wb][pnbrqk]$/i.test(piece || '')) continue;
      if (squares[square]) return { ...base, transient: true };
      squares[square] = piece[0].toLowerCase() === 'w' ? piece[1].toUpperCase() : piece[1].toLowerCase();
    }
  }
  if (Object.values(squares).filter((p) => p === 'K').length !== 1 || Object.values(squares).filter((p) => p === 'k').length !== 1) return { ...base, error: 'Waiting for a complete board with both kings.' };
  const ranks = [];
  for (let rank = 8; rank >= 1; rank--) {
    let row = ''; let empty = 0;
    for (const file of 'abcdefgh') {
      const piece = squares[file + rank];
      if (!piece) { empty++; continue; }
      if (empty) { row += empty; empty = 0; }
      row += piece;
    }
    if (empty) row += empty;
    ranks.push(row);
  }
  return { ...base, adapter, placement: ranks.join('/'), fen: null };
}

// Who is logged in, who is seated, and whether the game is already over.
// Helpers live inside the function so chrome.scripting.executeScript, which
// serializes only this function, still has them when it runs in the tab.
export function collectPlayContext(doc) {
  const SAN = /^(O-O-O|O-O|[KQRBN]?[a-h]?[1-8]?x?[a-h][1-8](?:=[QRBN])?[+#]?)$/;
  const RESULT_TEXT = /^(1-0|0-1|1\/2-1\/2|½-½)$/;
  const RESULT_WORD = /won|draw|stalemate|checkmate|resign|timeout|abort|insufficient|agreed|repetition|abandoned|game over/i;
  const usernameToken = (el) => [...classSet(el)].some((name) => name === 'player-name-name' || name === 'user-tagline-username' || /(^|-)username($|-)/.test(name));
  const classSet = (el) => new Set(String(el?.className || '').split(/\s+/).filter(Boolean));
  const hasClass = (el, name) => classSet(el).has(name);
  const classHas = (el, part) => [...classSet(el)].some((name) => name.includes(part));
  const nodeAttr = (el, name) => (el?.getAttribute ? el.getAttribute(name) : el?.attrs?.[name] ?? null);
  const nodeVisible = (el) => {
    if (!el || el.hidden) return false;
    let display = 'block';
    let visibility = 'visible';
    const view = el.ownerDocument?.defaultView;
    const styleFn = view?.getComputedStyle || (typeof getComputedStyle === 'function' ? getComputedStyle : null);
    if (styleFn) {
      try {
        const style = styleFn(el);
        display = style?.display || 'block';
        visibility = style?.visibility || 'visible';
      } catch { /* plain test nodes have no computed style */ }
    }
    const rect = typeof el.getBoundingClientRect === 'function' ? el.getBoundingClientRect() : { width: 10, height: 10 };
    return display !== 'none' && visibility !== 'hidden' && rect.width > 0 && rect.height > 0;
  };
  const flattenTree = (root) => {
    const nodes = [];
    const parent = new Map();
    const walk = (node, p) => {
      nodes.push(node);
      if (p) parent.set(node, p);
      for (const child of node.children || []) walk(child, node);
    };
    const start = root.body || root;
    if (root.head) walk(root.head, root);
    for (const child of start.children || []) walk(child, start);
    return { nodes, parent };
  };
  const ancestors = (parent, node) => {
    const out = [];
    let cur = node;
    while (cur) {
      out.push(cur);
      cur = parent.get(cur);
    }
    return out;
  };
  const cleanPlayerName = (name) => {
    const text = String(name || '').trim().replace(/^@/, '');
    if (!text || text.length > 40) return null;
    if (/^(log in|sign up|guest|player|opponent)$/i.test(text)) return null;
    return text;
  };
  const memberSlug = (el) => {
    const href = nodeAttr(el, 'href') || '';
    const match = href.match(/\/member\/([^/?#]+)/i);
    if (!match) return null;
    try { return decodeURIComponent(match[1]); } catch { return match[1]; }
  };

  const { nodes, parent } = flattenTree(doc || document);
  let username = null;
  for (const el of nodes) {
    if (!hasClass(el, 'username')) continue;
    const around = ancestors(parent, el);
    const inHeader = around.some((n) => hasClass(n, 'home-user-info') || hasClass(n, 'home-user-component') || hasClass(n, 'nav-user-component') || n.tagName === 'HEADER');
    if (!inHeader) continue;
    username = cleanPlayerName(el.textContent);
    if (username) break;
  }
  if (!username) {
    for (const el of nodes) {
      const slug = memberSlug(el);
      if (!slug) continue;
      const around = ancestors(parent, el);
      const inHeader = around.some((n) => n.tagName === 'HEADER' || hasClass(n, 'home-user-component') || hasClass(n, 'nav-user-component') || hasClass(n, 'home-user-info'));
      if (!inHeader) continue;
      username = cleanPlayerName(slug);
      if (username) break;
    }
  }

  const players = [];
  const seen = new Set();
  const addPlayer = (name) => {
    const text = cleanPlayerName(name);
    if (!text || seen.has(text.toLowerCase())) return;
    seen.add(text.toLowerCase());
    players.push(text);
  };
  for (const el of nodes) {
    const around = ancestors(parent, el);
    const inPlayer = around.some((n) => classHas(n, 'player-component') || classHas(n, 'player-tagline') || classHas(n, 'player-row') || classHas(n, 'board-player'));
    if (!inPlayer) continue;
    const testId = nodeAttr(el, 'data-test-element');
    if (testId === 'user-tagline-username' || usernameToken(el)) addPlayer(el.textContent);
    const slug = memberSlug(el);
    if (slug) addPlayer(slug);
  }

  let gameOver = null;
  let result = null;
  const shown = (el) => {
    if (!el || el.hidden) return false;
    let display = 'block';
    let visibility = 'visible';
    const view = el.ownerDocument?.defaultView;
    const styleFn = view?.getComputedStyle || (typeof getComputedStyle === 'function' ? getComputedStyle : null);
    if (styleFn) {
      try {
        const style = styleFn(el);
        display = style?.display || 'block';
        visibility = style?.visibility || 'visible';
      } catch { /* plain test nodes have no computed style */ }
    }
    return display !== 'none' && visibility !== 'hidden';
  };
  for (const el of nodes) {
    const score = String(el.textContent || '').trim();
    const scored = RESULT_TEXT.test(score);
    // A finished archive keeps the score in the move list even when that
    // column is laid out at 0×0. The token is the result; the box size is not.
    if (!result && scored && (hasClass(el, 'game-result') || hasClass(el, 'result')) && ancestors(parent, el).some((n) => classHas(n, 'move-list') || classHas(n, 'result-row')) && shown(el)) {
      gameOver = true;
      result = score === '½-½' ? '1/2-1/2' : score;
    }
    if (!nodeVisible(el)) continue;
    const tag = String(el.tagName || '').toUpperCase();
    const text = el.textContent || '';
    if (classHas(el, 'game-over-modal') || hasClass(el, 'game-over-header-component') || hasClass(el, 'game-over-modal-content')) gameOver = true;
    if ((tag === 'H1' || tag === 'H2' || tag === 'H3') && /game over/i.test(text)) gameOver = true;
    if (classHas(el, 'player-game-over')) gameOver = true;
    const visibleScore = text.trim();
    if ((hasClass(el, 'game-result') || hasClass(el, 'result')) && RESULT_WORD.test(visibleScore)) gameOver = true;
  }
  if (gameOver !== true) {
    const clock = nodes.some((el) => nodeVisible(el) && (hasClass(el, 'clock-component') || hasClass(el, 'clock-time') || classHas(el, 'clock-component') || classHas(el, 'clock-time')));
    gameOver = clock ? false : null;
  }

  const moves = [];
  for (const el of nodes) {
    if (!hasClass(el, 'node')) continue;
    if (!ancestors(parent, el).some((n) => classHas(n, 'move-list'))) continue;
    const text = String(el.textContent || '').trim().replace(/[?!]/g, '');
    if (SAN.test(text)) moves.push(text);
  }

  const clockRunning = (name) => {
    const clocks = nodes.filter((el) => hasClass(el, name));
    return clocks.some((clock) => hasClass(clock, 'clock-player-turn') || nodes.some((el) => hasClass(el, 'clock-player-turn') && ancestors(parent, el).includes(clock)));
  };
  let runningClock = null;
  if (clockRunning('clock-bottom')) runningClock = 'bottom';
  else if (clockRunning('clock-top')) runningClock = 'top';

  const source = doc || (typeof document === 'undefined' ? null : document);
  const view = (source && source.defaultView) || (typeof window === 'undefined' ? null : window);
  let href = '';
  try { href = view?.location?.href || ''; } catch { href = ''; }
  if (!/chess\.com/i.test(href)) {
    for (const el of nodes) {
      if (String(el.tagName || '').toUpperCase() !== 'LINK') continue;
      const rel = String(nodeAttr(el, 'rel') || '').toLowerCase().split(/\s+/);
      if (!rel.includes('canonical')) continue;
      const canon = nodeAttr(el, 'href');
      if (canon) { href = canon; break; }
    }
  }
  let hasBoard = false;
  let spectating = false;
  let puzzleUi = false;
  let loginControl = false;
  for (const el of nodes) {
    const tag = String(el.tagName || '').toUpperCase();
    if (tag === 'WC-CHESS-BOARD' || tag === 'CHESS-BOARD' || tag === 'CG-BOARD' || classHas(el, 'board-board') || classHas(el, 'chessboard') || nodeAttr(el, 'data-fen') || nodeAttr(el, 'data-chess-board')) hasBoard = true;
    if (classHas(el, 'puzzle-board') || classHas(el, 'puzzle-controller') || hasClass(el, 'puzzles-container')) puzzleUi = true;
    if ((tag === 'H1' || tag === 'H2') && /^puzzle\b/i.test(String(el.textContent || '').trim()) && String(el.textContent || '').trim().length < 48) puzzleUi = true;
    if (!nodeVisible(el)) continue;
    const text = String(el.textContent || '').replace(/\s+/g, ' ').trim();
    if (text.length <= 32 && /^(spectating|watching)$/i.test(text)) spectating = true;
    const role = String(nodeAttr(el, 'role') || '').toLowerCase();
    if ((tag === 'A' || tag === 'BUTTON' || role === 'button') && text.length <= 28 && /^(log\s*in|sign\s*up)$/i.test(text)) loginControl = true;
  }
  const loggedOut = !username && loginControl;
  const top = !view || view === view.top;
  return { username, players, gameOver, result, moves, runningClock, href, top, loggedOut, spectating, puzzleUi, hasBoard };
}
