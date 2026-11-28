// Top-frame overlay only. It renders messages from the engine host and never
// starts Stockfish itself. A null payload removes the card so a stale move
// cannot stay on screen.
const HOST_ID = 'stockfish-commentary-host';

function hostElement() {
  return document.getElementById(HOST_ID);
}

function mount() {
  let host = hostElement();
  if (host?.shadowRoot) return host;
  host = document.createElement('div');
  host.id = HOST_ID;
  host.setAttribute('data-stockfish-commentary', 'on');
  host.style.cssText = 'position:fixed;top:16px;right:16px;z-index:2147483646;width:420px;max-width:calc(100vw - 24px);pointer-events:none;';
  const shadow = host.attachShadow({ mode: 'open' });
  const style = document.createElement('style');
  style.textContent = globalThis.STOCKFISH_OVERLAY_CSS || '';
  const root = document.createElement('div');
  root.className = 'sf-anchor';
  shadow.append(style, root);
  (document.body || document.documentElement).append(host);
  host._root = root;
  return host;
}

if (window === window.top) {
  let reported = location.href;
  const reportLocation = () => {
    const href = location.href;
    if (href === reported) return;
    reported = href;
    chrome.runtime.sendMessage({ type: 'commentary-location', href }).catch(() => {});
  };
  const pushState = history.pushState.bind(history);
  const replaceState = history.replaceState.bind(history);
  history.pushState = (...args) => {
    const result = pushState(...args);
    reportLocation();
    return result;
  };
  history.replaceState = (...args) => {
    const result = replaceState(...args);
    reportLocation();
    return result;
  };
  window.addEventListener('popstate', reportLocation);
  window.addEventListener('pageshow', () => {
    reported = '';
    reportLocation();
  });

  chrome.runtime.onMessage.addListener((message) => {
    if (message?.type !== 'commentary-render') return;
    if (!message.payload) {
      hostElement()?.remove();
      return;
    }
    const host = mount();
    globalThis.StockfishCard?.renderCard(host._root, message.payload);
  });
}
