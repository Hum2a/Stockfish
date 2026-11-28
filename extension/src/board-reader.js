// Self-contained: Chrome serializes this function into the selected tab's
// isolated world. Read DOM only; never click, access page JS, or make moves.
export function readBoard(boardIndex = 0) {
  const visible = (el) => {
    const rect = el.getBoundingClientRect();
    const style = getComputedStyle(el);
    return rect.width > 80 && rect.height > 80 && style.display !== 'none' && style.visibility !== 'hidden';
  };
  const candidates = [...document.querySelectorAll('wc-chess-board, chess-board, cg-board, [data-fen], [class*="board-b72b1"], [data-chess-board]')]
    .filter(visible).filter((el, i, all) => !all.some((other, j) => i !== j && el.contains(other))).slice(0, 16);
  const root = candidates[boardIndex];
  if (!root) {
    const chessCom = /(^|\.)chess\.com$/i.test(location.hostname);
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
  const base = { orientation, boardCount: candidates.length, boardIndex, host: location.hostname };
  const fen = root.closest('[data-fen]')?.getAttribute('data-fen');
  if (fen && /^([1-8pnbrqkPNBRQK]+\/){7}[1-8pnbrqkPNBRQK]+(?:\s|$)/.test(fen.trim())) {
    return { ...base, adapter: 'FEN board', placement: fen.trim().split(/\s/)[0], fen: fen.trim().split(/\s+/).length === 6 ? fen.trim() : null };
  }
  const squares = {};
  let adapter;
  if (root.matches('wc-chess-board, chess-board')) {
    adapter = 'Chess.com';
    for (const el of root.querySelectorAll('.piece')) {
      if (getComputedStyle(el).visibility === 'hidden' || getComputedStyle(el).display === 'none') continue;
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
      if (getComputedStyle(el).visibility === 'hidden' || getComputedStyle(el).display === 'none') continue;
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
  const RESULT_TEXT = /^(1-0|0-1|1\/2-1\/2)$/;
  const RESULT_WORD = /won|draw|stalemate|checkmate|resign|timeout|abort|insufficient|agreed|repetition|abandoned|game over/i;
  const classSet = (el) => new Set(String(el?.className || '').split(/\s+/).filter(Boolean));
  const hasClass = (el, name) => classSet(el).has(name);
  const classHas = (el, part) => [...classSet(el)].some((name) => name.includes(part));
  const nodeAttr = (el, name) => (el?.getAttribute ? el.getAttribute(name) : el?.attrs?.[name] ?? null);
  const nodeVisible = (el) => {
    if (!el || el.hidden) return false;
    let display = 'block';
    let visibility = 'visible';
    if (typeof getComputedStyle === 'function') {
      try {
        const style = getComputedStyle(el);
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
    const inPlayer = around.some((n) => hasClass(n, 'player-component') || classHas(n, 'player-component') || hasClass(n, 'player-tagline'));
    if (!inPlayer) continue;
    if (hasClass(el, 'user-tagline-username') || hasClass(el, 'username')) addPlayer(el.textContent);
    const slug = memberSlug(el);
    if (slug) addPlayer(slug);
  }

  let gameOver = null;
  for (const el of nodes) {
    if (!nodeVisible(el)) continue;
    const tag = String(el.tagName || '').toUpperCase();
    const text = el.textContent || '';
    if (classHas(el, 'game-over-modal') || hasClass(el, 'game-over-header-component') || hasClass(el, 'game-over-modal-content')) {
      gameOver = true;
      break;
    }
    if ((tag === 'H1' || tag === 'H2' || tag === 'H3') && /game over/i.test(text)) {
      gameOver = true;
      break;
    }
    if (hasClass(el, 'game-result') && RESULT_WORD.test(text)) {
      gameOver = true;
      break;
    }
    if (hasClass(el, 'result') && RESULT_TEXT.test(text.trim()) && ancestors(parent, el).some((n) => classHas(n, 'move-list'))) {
      gameOver = true;
      break;
    }
  }
  if (gameOver !== true) {
    const clock = nodes.some((el) => nodeVisible(el) && (hasClass(el, 'clock-component') || hasClass(el, 'clock-time')));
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

  const href = typeof location === 'undefined' ? '' : location.href;
  const top = typeof window === 'undefined' ? true : window === window.top;
  return { username, players, gameOver, moves, runningClock, href, top };
}
