const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');

const PORT = process.env.PORT || 8080;
const ACTIVATION_SECRET = process.env.ACTIVATION_SECRET || 'mido-join-activate-secret-2026';
const OFFLINE_AFTER_MS = 60 * 1000;
const CHECK_INTERVAL_MS = 15 * 1000;

const STATE_FILE = path.join(__dirname, 'state.json');

const state = {
  activated: false,
  activatedBy: null,
  activatedAt: null,
  serverOnline: false,
  playersOnline: 0,
  lastHeartbeat: null,
};

function loadState() {
  try {
    if (fs.existsSync(STATE_FILE)) {
      const saved = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
      Object.assign(state, saved);
    }
  } catch (err) {
    console.error('Could not load state.json:', err.message);
  }
}

function saveState() {
  try {
    fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2));
  } catch (err) {
    console.error('Could not save state.json:', err.message);
  }
}

let wss = null;

function broadcast() {
  if (!wss) return;
  const payload = JSON.stringify({ type: 'status', ...state });
  for (const client of wss.clients) {
    if (client.readyState === client.OPEN) client.send(payload);
  }
}

function update(patch) {
  Object.assign(state, patch);
  saveState();
  broadcast();
}

function sendJson(res, code, data) {
  res.writeHead(code, {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type, X-Activation-Secret',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  });
  res.end(JSON.stringify(data));
}

function readBody(req) {
  return new Promise((resolve) => {
    let data = '';
    req.on('data', (chunk) => (data += chunk));
    req.on('end', () => {
      try {
        resolve(JSON.parse(data || '{}'));
      } catch {
        resolve({});
      }
    });
  });
}

const STATUS_PAGE = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Mido Join Backend</title>
<style>
  body{font-family:system-ui,sans-serif;background:#0b0f1a;color:#e8f4ef;display:grid;place-items:center;min-height:100vh;margin:0}
  .card{background:#121a2a;border:1px solid #2ed573;border-radius:14px;padding:28px 40px;text-align:center}
  h1{color:#2ed573;letter-spacing:2px;font-size:20px}
  .badge{display:inline-block;margin-top:14px;padding:8px 16px;border-radius:999px;font-weight:700}
  .on{background:#1e8a4e;color:#c8ffdd}.off{background:#7a2a30;color:#ffd5d5}
  code{color:#9fd8ff}
  p{font-size:13px;color:#8aa0a0}
</style>
</head>
<body>
  <div class="card">
    <h1>MIDO JOIN BACKEND</h1>
    <div id="badge" class="badge off">Loading…</div>
    <p>Get status: <code>GET /api/status</code></p>
  </div>
  <script>
    const badge = document.getElementById('badge');
    function refresh() {
      fetch('/api/status')
        .then(function (r) { return r.json(); })
        .then(function (s) {
          badge.className = 'badge ' + (s.activated ? 'on' : 'off');
          badge.textContent = s.activated ? 'SERVER ACTIVATED' : 'SERVER OFFLINE';
        })
        .catch(function () { badge.className = 'badge off'; badge.textContent = 'BACKEND UNREACHABLE'; });
    }
    refresh();
    setInterval(refresh, 3000);
  </script>
</body>
</html>`;

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);

  if (req.method === 'OPTIONS') {
    sendJson(res, 204, {});
    return;
  }

  if (req.method === 'GET' && url.pathname === '/') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(STATUS_PAGE);
    return;
  }

  if (req.method === 'GET' && url.pathname === '/api/status') {
    sendJson(res, 200, state);
    return;
  }

  if (
    req.method === 'POST' &&
    (url.pathname === '/api/activate' ||
      url.pathname === '/api/reset' ||
      url.pathname === '/api/heartbeat')
  ) {
    if (req.headers['x-activation-secret'] !== ACTIVATION_SECRET) {
      sendJson(res, 401, { ok: false, error: 'unauthorized' });
      return;
    }

    const body = await readBody(req);

    if (url.pathname === '/api/activate') {
      update({
        activated: true,
        activatedBy: typeof body.player === 'string' ? body.player : 'unknown',
        activatedAt: new Date().toISOString(),
      });
      console.log('ACTIVATED by', body.player);
      sendJson(res, 200, { ok: true, status: state });
      return;
    }

    if (url.pathname === '/api/reset') {
      update({ activated: false, activatedBy: null, activatedAt: null });
      console.log('RESET');
      sendJson(res, 200, { ok: true, status: state });
      return;
    }

    if (url.pathname === '/api/heartbeat') {
      const players = Number.isFinite(body.players) ? Math.max(0, body.players) : 0;
      const wasOnline = state.serverOnline;
      update({ serverOnline: true, playersOnline: players, lastHeartbeat: Date.now() });
      if (!wasOnline) console.log('Minecraft server reported ONLINE');
      sendJson(res, 200, { ok: true });
      return;
    }
  }

  sendJson(res, 404, { ok: false, error: 'not found' });
});

wss = new WebSocketServer({ server });

wss.on('connection', (ws) => {
  ws.send(JSON.stringify({ type: 'status', ...state }));
});

setInterval(() => {
  if (
    state.serverOnline &&
    state.lastHeartbeat &&
    Date.now() - state.lastHeartbeat > OFFLINE_AFTER_MS
  ) {
    console.log('Minecraft server went OFFLINE (no heartbeat)');
    update({ serverOnline: false, playersOnline: 0 });
  }
}, CHECK_INTERVAL_MS);

loadState();

server.listen(PORT, () => {
  console.log('Mido Minecraft Join backend listening on http://0.0.0.0:' + PORT);
  console.log('For the app use ws://YOUR-PUBLIC-HOST:' + PORT + ' (or wss:// on https)');
});
