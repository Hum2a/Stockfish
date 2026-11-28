// Reads a tab and merges the board and play-context results from every frame.
// Shared by the recorder and the commentary host so both see the same page.
import { collectPlayContext, readBoard } from './board-reader.js';

export function mergeTabRead(boardResults, playResults) {
  const entries = [];
  const count = Math.max(boardResults?.length || 0, playResults?.length || 0);
  for (let i = 0; i < count; i++) entries.push({ board: boardResults?.[i]?.result, play: playResults?.[i]?.result });
  const boardEntry = entries.find((entry) => entry.board && (entry.board.placement || entry.board.fen) && !entry.board.transient)
    || entries.find((entry) => entry.board?.transient)
    || entries.find((entry) => entry.board?.boardCount);
  const top = entries.find((entry) => entry.play?.top) || entries[0] || {};
  const play = boardEntry?.play || {};
  const topPlay = top.play || {};
  return {
    board: boardEntry?.board || null,
    play: {
      username: play.username || topPlay.username || null,
      players: play.players?.length ? play.players : (topPlay.players || []),
      gameOver: play.gameOver != null ? play.gameOver : (topPlay.gameOver ?? null),
      moves: play.moves?.length ? play.moves : (topPlay.moves || []),
      result: play.result || topPlay.result || null,
      runningClock: play.runningClock || topPlay.runningClock || null,
      href: play.href || topPlay.href || '',
      loggedOut: play.loggedOut === true || topPlay.loggedOut === true,
      spectating: play.spectating === true || topPlay.spectating === true,
      puzzleUi: play.puzzleUi === true || topPlay.puzzleUi === true,
      hasBoard: play.hasBoard === true || topPlay.hasBoard === true,
    },
    hasBoard: Boolean(
      (boardEntry?.board && (boardEntry.board.placement || boardEntry.board.fen || boardEntry.board.boardCount || boardEntry.board.transient))
      || play.hasBoard
      || topPlay.hasBoard,
    ),
  };
}

export async function readTabSnapshot(tabId, boardIndex = 0) {
  const target = { tabId, allFrames: true };
  const [boards, plays] = await Promise.all([
    chrome.scripting.executeScript({ target, func: readBoard, args: [boardIndex || 0] }),
    chrome.scripting.executeScript({ target, func: collectPlayContext }),
  ]);
  return mergeTabRead(boards, plays);
}
