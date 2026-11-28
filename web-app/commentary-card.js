// Classic script (no imports) so the Chess.com content script and the overlay
// page can share it. Piece placement matches fenToBoard in chess-utils.js.
(function stockfishCard(root) {
  const GLYPH = {
    wK: '♔', wQ: '♕', wR: '♖', wB: '♗', wN: '♘', wP: '♙',
    bK: '♚', bQ: '♛', bR: '♜', bB: '♝', bN: '♞', bP: '♟',
  };
  const FILES = 'abcdefgh';

  function esc(value) {
    return String(value ?? '').replace(/[&<>"']/g, (ch) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    }[ch]));
  }

  function fenToBoard(fen) {
    const board = {};
    String(fen || '').split(' ')[0].split('/').forEach((row, i) => {
      let file = 0;
      for (const ch of row) {
        if (/\d/.test(ch)) { file += Number(ch); continue; }
        const color = ch === ch.toUpperCase() ? 'w' : 'b';
        board[FILES[file] + (8 - i)] = color + ch.toUpperCase();
        file += 1;
      }
    });
    return board;
  }

  function center(square, orientation) {
    const file = square.charCodeAt(0) - 97;
    const rank = Number(square[1]) - 1;
    const x = orientation === 'b' ? 7 - file : file;
    const y = orientation === 'b' ? rank : 7 - rank;
    return [(x + 0.5) * 12.5, (y + 0.5) * 12.5];
  }

  let arrowSerial = 0;
  function arrowSvg(arrow, orientation) {
    if (!arrow?.from || !arrow?.to) return '';
    const [x1, y1] = center(arrow.from, orientation);
    const [x2, y2] = center(arrow.to, orientation);
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.hypot(dx, dy) || 1;
    const ux = dx / len;
    const uy = dy / len;
    const id = `sf-head-${++arrowSerial}`;
    return `<svg class="sf-arrow" viewBox="0 0 100 100" aria-hidden="true">
      <defs><marker id="${id}" markerWidth="4.2" markerHeight="4.2" refX="1.2" refY="2.1" orient="auto">
        <path d="M0,0 L4,2.1 L0,4.2 Z" fill="#f2c14b"></path>
      </marker></defs>
      <line x1="${x1 + ux * 3.2}" y1="${y1 + uy * 3.2}" x2="${x2 - ux * 6.4}" y2="${y2 - uy * 6.4}" marker-end="url(#${id})"></line>
    </svg>`;
  }

  function miniBoard(fen, arrow, orientation) {
    if (!fen) return '';
    const board = fenToBoard(fen);
    const files = orientation === 'b' ? [...FILES].reverse() : [...FILES];
    const ranks = orientation === 'b' ? [1, 2, 3, 4, 5, 6, 7, 8] : [8, 7, 6, 5, 4, 3, 2, 1];
    const squares = [];
    for (const rank of ranks) {
      for (const file of files) {
        const sq = file + rank;
        const dark = (file.charCodeAt(0) + Number(rank)) % 2 === 0;
        const mark = arrow && (sq === arrow.from || sq === arrow.to) ? ' mark' : '';
        const code = board[sq];
        squares.push(`<i class="${dark ? 'd' : 'l'}${mark}">${code ? esc(GLYPH[code] || '') : ''}</i>`);
      }
    }
    return `<div class="sf-mini" aria-hidden="true">${squares.join('')}${arrowSvg(arrow, orientation)}</div>`;
  }

  function linesMarkup(lines) {
    return (lines || []).slice(1, 3).map((line) => (
      `<li><b>${esc(line.san)}</b><em>${esc(line.evalText)}</em><span>${esc(line.pv)}</span></li>`
    )).join('');
  }

  function mistakesMarkup(mistakes) {
    return (mistakes || []).map((m) => (
      `<li><b>${esc(m.label)}</b><em>${esc(m.swingText)}</em><span>${esc(m.sentence)}</span></li>`
    )).join('');
  }

  function liveMarkup(view) {
    const pct = view.whitePercent == null ? 50 : Math.max(0, Math.min(100, view.whitePercent));
    const alts = linesMarkup(view.lines);
    const mistakes = mistakesMarkup(view.mistakes);
    return `<article class="sf-card" aria-live="polite">
      <div class="sf-eval" style="--w:${pct}%"><span>${esc(view.evalText || '')}</span></div>
      <div class="sf-body">
        <p class="sf-kicker">${view.mode === 'recap' ? 'Post-game recap' : 'Stockfish commentary'}</p>
        <div class="sf-head">
          <h2>${esc(view.sentence || '')}</h2>
          ${view.pieceGlyph ? `<span class="sf-medallion" aria-hidden="true">${esc(view.pieceGlyph)}</span>` : ''}
        </div>
        <p class="sf-meta"><strong class="sf-evaltext">${esc(view.evalText || '')}</strong>${view.depth ? `<span class="sf-depth">depth ${esc(view.depth)}</span>` : ''}</p>
        ${view.pv ? `<p class="sf-pv">${esc(view.pv)}</p>` : ''}
        ${miniBoard(view.fen, view.arrow, view.orientation || 'w')}
        ${alts ? `<ul class="sf-lines">${alts}</ul>` : ''}
        ${mistakes ? `<ul class="sf-mistakes">${mistakes}</ul>` : ''}
      </div>
    </article>`;
  }

  function quietMarkup(view) {
    return `<article class="sf-card sf-quiet" aria-live="polite">
      <p class="sf-kicker">Stockfish commentary</p>
      <p class="sf-status">${esc(view.status || 'Engine output is off.')}</p>
    </article>`;
  }

  function paintLiveBits(container, view) {
    const pct = view.whitePercent == null ? 50 : Math.max(0, Math.min(100, view.whitePercent));
    const bar = container.querySelector('.sf-eval');
    if (bar) bar.style.setProperty('--w', `${pct}%`);
    const text = container.querySelector('.sf-evaltext');
    if (text) text.textContent = view.evalText || '';
    const barText = container.querySelector('.sf-eval span');
    if (barText) barText.textContent = view.evalText || '';
    const depth = container.querySelector('.sf-depth');
    if (depth && view.depth) depth.textContent = `depth ${view.depth}`;
    const list = container.querySelector('.sf-lines');
    if (list) list.innerHTML = linesMarkup(view.lines);
  }

  // showEngine: false always hides moves, even if a stale field is still attached.
  // Models built for the card omit the flag and are shown when they have a SAN move.
  function engineVisible(view) {
    if (!view || view.showEngine === false) return false;
    if (view.showEngine === true) return Boolean(view.san || (view.mistakes && view.mistakes.length));
    return Boolean(view.san);
  }

  function renderCard(container, model) {
    const view = model || { showEngine: false, status: 'Waiting for the extension…', reason: 'waiting' };
    const visible = engineVisible(view);
    const key = visible
      ? `${view.mode}|${view.san}|${view.fen}|${(view.mistakes || []).map((m) => m.label).join(',')}`
      : `off|${view.reason || view.status || ''}`;
    if (container.dataset.sfKey === key) {
      if (visible) paintLiveBits(container, view);
      return;
    }
    container.dataset.sfKey = key;
    container.innerHTML = visible ? liveMarkup(view) : quietMarkup(view);
  }

  root.StockfishCard = { renderCard };
})(typeof globalThis !== 'undefined' ? globalThis : self);
