// Runs in the page world. Chess.com calls history.pushState on its own
// window, which an isolated content script cannot wrap. This only announces
// that the URL changed; the isolated script reads location and talks to the
// extension.
const EVENT = 'stockfish-commentary-location';

if (!globalThis.__stockfishCommentaryNav) {
  globalThis.__stockfishCommentaryNav = true;
  const notify = () => window.dispatchEvent(new Event(EVENT));
  const pushState = history.pushState.bind(history);
  const replaceState = history.replaceState.bind(history);
  history.pushState = (...args) => {
    const result = pushState(...args);
    notify();
    return result;
  };
  history.replaceState = (...args) => {
    const result = replaceState(...args);
    notify();
    return result;
  };
  window.addEventListener('popstate', notify);
}
