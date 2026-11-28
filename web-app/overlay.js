import { demoLiveModel } from './commentary-format.js';

const { renderCard } = globalThis.StockfishCard;

const root = document.querySelector('#root');
const params = new URLSearchParams(location.search);

if (params.get('demo')) {
  document.body.classList.add('demo');
  renderCard(root, demoLiveModel());
} else {
  renderCard(root, { showEngine: false, reason: 'waiting', status: 'Waiting for the extension…' });
  connect(params.get('relay') || `ws://${location.host}/commentary`);
}

function connect(url) {
  let socket;
  const open = () => {
    socket = new WebSocket(url);
    socket.onmessage = (event) => {
      try { renderCard(root, JSON.parse(event.data)); } catch { /* ignore malformed relay frames */ }
    };
    socket.onclose = () => {
      renderCard(root, { showEngine: false, reason: 'waiting', status: 'Reconnecting to the local commentary relay…' });
      setTimeout(open, 1000);
    };
  };
  open();
}
