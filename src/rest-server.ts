import crypto from 'node:crypto';
import http from 'node:http';
import { URL } from 'node:url';
import {
  getScreenSize,
  inputText,
  listDevices,
  openApp,
  pressKey,
  swipe,
  tap,
} from './device-controller';
import { isMirrorRunning, startMirror, stopMirror } from './mirror';
import {
  findCoordinatesByText,
  getInteractiveElementsSummary,
  takeScreenshot,
  takeScreenshotBase64,
} from './screen-reader';
import { timingSafeStringEqual } from './security';

const MAX_BODY_BYTES = 1024 * 1024;

function sendJson(res: http.ServerResponse, statusCode: number, data: unknown) {
  if (res.headersSent) return;
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(data, null, 2));
}

async function parseBody(req: http.IncomingMessage): Promise<any> {
  return new Promise((resolve, reject) => {
    let body = '';
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        req.destroy();
        reject(new Error('Payload too large'));
        return;
      }
      body += chunk.toString();
    });
    req.on('end', () => {
      try {
        resolve(body ? JSON.parse(body) : {});
      } catch {
        resolve({});
      }
    });
    req.on('error', reject);
  });
}

function isAuthorizedMirrorRequest(req: http.IncomingMessage, expectedSecret: string): boolean {
  const headerVal = req.headers['x-mirror-secret'];
  const headerToken = (Array.isArray(headerVal) ? headerVal[0] : headerVal || '').trim();
  const authHeader = req.headers['authorization'];
  const authStr = (Array.isArray(authHeader) ? authHeader[0] : authHeader || '').trim();
  const bearerMatch = authStr.match(/^Bearer\s+(.+)$/i);
  const provided = headerToken || (bearerMatch ? bearerMatch[1].trim() : '');
  if (!provided || !expectedSecret) return false;
  return timingSafeStringEqual(provided, expectedSecret);
}

function getWebConsoleHtml(consoleSecret: string): string {
  const serializedSecret = JSON.stringify(consoleSecret);
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Android UIAutomator Mirror</title>
  <style>
    *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
    :root {
      --bg: #0d1117;
      --surface: #161b22;
      --border: #30363d;
      --text: #e6edf3;
      --muted: #8b949e;
      --green: #238636;
      --blue: #1f6feb;
      --red: #da3633;
      --accent: #58a6ff;
    }
    html, body { height: 100%; }
    body {
      background: var(--bg);
      color: var(--text);
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      display: flex;
      flex-direction: column;
      overflow: hidden;
    }
    header {
      background: var(--surface);
      border-bottom: 1px solid var(--border);
      padding: 10px 20px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      flex-shrink: 0;
      gap: 12px;
    }
    .brand { display: flex; align-items: center; gap: 8px; font-weight: 700; font-size: 15px; }
    .status-dot {
      width: 8px; height: 8px; border-radius: 50%; background: var(--red);
      box-shadow: 0 0 6px var(--red);
      transition: background 0.3s, box-shadow 0.3s;
    }
    .status-dot.live { background: #2ea043; box-shadow: 0 0 6px #2ea043; }
    .badge {
      background: var(--red); color: #fff; font-size: 11px;
      padding: 2px 8px; border-radius: 20px; font-weight: 600;
    }
    .badge.online { background: var(--green); }
    .header-controls { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
    .fps-label { font-size: 12px; color: var(--muted); }
    select {
      background: var(--surface); border: 1px solid var(--border);
      color: var(--text); border-radius: 6px; padding: 4px 8px; font-size: 12px;
    }
    .layout { display: flex; flex: 1; overflow: hidden; }
    .phone-col {
      display: flex; flex-direction: column; align-items: center;
      padding: 16px; gap: 10px; background: #0a0c10;
      border-right: 1px solid var(--border); flex-shrink: 0;
    }
    .phone-frame {
      background: #010409; border: 3px solid #21262d; border-radius: 32px;
      padding: 10px 6px 14px 6px; width: 300px;
    }
    .screen-wrap {
      position: relative; width: 100%; background: #000;
      border-radius: 22px; overflow: hidden; cursor: crosshair; user-select: none;
    }
    #screen-img { width: 100%; height: 100%; object-fit: fill; pointer-events: none; display: block; }
    .screen-overlay { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; }
    .latency-badge {
      position: absolute; top: 6px; right: 8px; background: rgba(0,0,0,0.65);
      color: #58a6ff; font-size: 10px; font-weight: 700; padding: 2px 6px; border-radius: 6px;
      pointer-events: none;
    }
    .nav-bar { display: flex; justify-content: space-around; padding-top: 10px; gap: 4px; }
    .nav-btn {
      background: #21262d; border: 1px solid var(--border); color: var(--text);
      border-radius: 8px; padding: 7px 0; font-size: 16px; cursor: pointer; flex: 1;
    }
    .swipe-row { display: flex; gap: 6px; width: 100%; }
    .swipe-btn {
      flex: 1; background: #161b22; border: 1px solid var(--border);
      color: var(--muted); border-radius: 8px; padding: 6px; font-size: 13px; cursor: pointer;
    }
    .panel-col { flex: 1; display: flex; flex-direction: column; overflow-y: auto; padding: 16px; gap: 12px; }
    .card { background: var(--surface); border: 1px solid var(--border); border-radius: 10px; padding: 14px 16px; }
    .card-title { font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.8px; color: var(--muted); margin-bottom: 10px; }
    .row { display: flex; gap: 8px; }
    .input { flex: 1; background: var(--bg); border: 1px solid var(--border); border-radius: 6px; padding: 8px 12px; color: var(--text); font-size: 14px; outline: none; }
    .btn { background: var(--green); border: none; color: #fff; font-weight: 600; padding: 8px 14px; border-radius: 6px; cursor: pointer; font-size: 13px; }
    .btn-secondary { background: #21262d; border: 1px solid var(--border); }
    .btn-blue { background: var(--blue); }
    .hint { font-size: 12px; color: var(--muted); margin-top: 6px; min-height: 14px; }
    .log-area {
      background: var(--bg); border: 1px solid var(--border); border-radius: 6px;
      padding: 10px; font-family: monospace; font-size: 12px; color: #7ee787;
      height: 150px; overflow-y: auto; white-space: pre-wrap;
    }
    .coords-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
  </style>
</head>
<body>
  <header>
    <div class="brand">
      <span class="status-dot" id="dot"></span>
      Android UIAutomator Mirror
      <span class="badge" id="device-badge">Connecting...</span>
    </div>
    <div class="header-controls">
      <span class="fps-label" id="fps-label">0 fps</span>
      <label style="font-size:12px;color:var(--muted);display:flex;align-items:center;gap:6px;">
        <input type="checkbox" id="live-toggle" checked> Live
      </label>
      <select id="fps-select">
        <option value="200">5 fps</option>
        <option value="333">3 fps</option>
        <option value="500" selected>2 fps</option>
        <option value="1000">1 fps</option>
      </select>
      <button class="btn btn-secondary" style="padding:6px 12px;font-size:12px;" onclick="refreshScreen()">Refresh</button>
    </div>
  </header>
  <div class="layout">
    <div class="phone-col">
      <div class="phone-frame">
        <div class="screen-wrap" id="screen-wrap">
          <img id="screen-img" src="" alt="Android Screen">
          <div class="screen-overlay" id="screen-overlay"></div>
          <div class="latency-badge" id="latency-badge">-</div>
        </div>
        <div class="nav-bar">
          <button class="nav-btn" onclick="sendKey('BACK')" title="Back">Back</button>
          <button class="nav-btn" onclick="sendKey('HOME')" title="Home">Home</button>
          <button class="nav-btn" onclick="sendKey('APP_SWITCH')" title="Recents">Apps</button>
          <button class="nav-btn" onclick="sendKey('POWER')" title="Power">Pwr</button>
        </div>
      </div>
      <div class="swipe-row">
        <button class="swipe-btn" onclick="doSwipe('up')">Scroll Up</button>
        <button class="swipe-btn" onclick="doSwipe('down')">Scroll Down</button>
      </div>
      <div class="hint" id="touch-status">Click or drag on screen to interact</div>
    </div>
    <div class="panel-col">
      <div class="card">
        <div class="card-title">Type on Device</div>
        <div class="row">
          <input class="input" type="text" id="type-input" placeholder="Text for focused field..." />
          <button class="btn" onclick="sendText()">Send</button>
          <button class="btn btn-secondary" onclick="sendKey('ENTER')">Enter</button>
        </div>
      </div>
      <div class="card">
        <div class="card-title">Tap by Text (UIAutomator Dump)</div>
        <div class="row">
          <input class="input" type="text" id="find-input" placeholder="e.g. Next, Search, Settings..." />
          <button class="btn btn-blue" onclick="tapByText()">Find & Tap</button>
        </div>
        <div class="hint" id="find-status"></div>
      </div>
      <div class="card">
        <div class="card-title">Tap by Coordinates</div>
        <div class="coords-grid">
          <input class="input" type="number" id="tap-x" placeholder="X" />
          <input class="input" type="number" id="tap-y" placeholder="Y" />
        </div>
        <div class="row" style="margin-top:8px;">
          <button class="btn btn-secondary" onclick="tapCoords()">Tap Coordinates</button>
        </div>
      </div>
      <div class="card">
        <div class="card-title">Action Log</div>
        <div class="log-area" id="log-area"></div>
      </div>
    </div>
  </div>
  <script>
    const MIRROR_TOKEN = ${serializedSecret};
    const _rawFetch = window.fetch.bind(window);
    window.fetch = (input, init = {}) => {
      const headers = new Headers(init.headers || {});
      headers.set('x-mirror-secret', MIRROR_TOKEN);
      return _rawFetch(input, { ...init, headers });
    };
    let nativeWidth = 1080, nativeHeight = 2400, isFetching = false, startX = 0, startY = 0;
    const wrap = document.getElementById('screen-wrap');
    function log(msg) {
      const el = document.getElementById('log-area');
      el.textContent = '[' + new Date().toLocaleTimeString('en-US') + '] ' + msg + '\\n' + el.textContent;
    }
    async function init() {
      try {
        const devData = await fetch('/api/devices').then(r => r.json());
        const badge = document.getElementById('device-badge');
        const dot = document.getElementById('dot');
        if (devData.devices && devData.devices.length > 0) {
          badge.textContent = (devData.devices[0].model || devData.devices[0].id);
          badge.classList.add('online');
          dot.classList.add('live');
        } else {
          badge.textContent = 'No device';
        }
        const uiData = await fetch('/api/ui').then(r => r.json());
        if (uiData.screenSize) {
          nativeWidth = uiData.screenSize.width;
          nativeHeight = uiData.screenSize.height;
          wrap.style.aspectRatio = nativeWidth + '/' + nativeHeight;
        }
      } catch (e) { log('Init error: ' + e.message); }
      refreshScreen();
    }
    async function refreshScreen() {
      if (isFetching) return;
      isFetching = true;
      const t0 = performance.now();
      try {
        const res = await fetch('/api/screenshot?t=' + Date.now());
        if (res.ok) {
          const url = URL.createObjectURL(await res.blob());
          const img = document.getElementById('screen-img');
          img.onload = () => {
            URL.revokeObjectURL(url);
            const dt = performance.now() - t0;
            document.getElementById('latency-badge').textContent = Math.round(dt) + 'ms';
            document.getElementById('fps-label').textContent = (1000 / Math.max(1, dt)).toFixed(1) + ' fps';
            isFetching = false;
          };
          img.onerror = () => { URL.revokeObjectURL(url); isFetching = false; };
          img.src = url;
        } else { isFetching = false; }
      } catch { isFetching = false; }
    }
    function liveLoop() {
      if (document.getElementById('live-toggle').checked) refreshScreen();
      setTimeout(liveLoop, parseInt(document.getElementById('fps-select').value, 10));
    }
    setTimeout(liveLoop, 500);
    wrap.addEventListener('mousedown', (e) => {
      const rect = wrap.getBoundingClientRect();
      startX = e.clientX - rect.left; startY = e.clientY - rect.top;
    });
    wrap.addEventListener('mouseup', async (e) => {
      const rect = wrap.getBoundingClientRect();
      const endX = e.clientX - rect.left, endY = e.clientY - rect.top;
      const scaleX = nativeWidth / rect.width, scaleY = nativeHeight / rect.height;
      if (Math.hypot(endX - startX, endY - startY) < 8) {
        const x = Math.round(endX * scaleX), y = Math.round(endY * scaleY);
        log('tap ' + x + ',' + y);
        await fetch('/api/tap', { method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({ x, y }) });
      } else {
        const x1 = Math.round(startX * scaleX), y1 = Math.round(startY * scaleY);
        const x2 = Math.round(endX * scaleX), y2 = Math.round(endY * scaleY);
        log('swipe ' + x1 + ',' + y1 + ' -> ' + x2 + ',' + y2);
        await fetch('/api/swipe', { method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({ x1, y1, x2, y2, durationMs: 300 }) });
      }
      setTimeout(refreshScreen, 350);
    });
    async function sendKey(key) {
      log('key ' + key);
      await fetch('/api/key', { method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({ key }) });
      setTimeout(refreshScreen, 300);
    }
    async function doSwipe(dir) {
      const cx = Math.round(nativeWidth / 2), cy = Math.round(nativeHeight / 2), step = Math.round(nativeHeight * 0.35);
      const coords = dir === 'up' ? { x1: cx, y1: cy + step, x2: cx, y2: cy - step } : { x1: cx, y1: cy - step, x2: cx, y2: cy + step };
      await fetch('/api/swipe', { method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({ ...coords, durationMs: 300 }) });
      setTimeout(refreshScreen, 400);
    }
    async function sendText() {
      const inp = document.getElementById('type-input');
      if (!inp.value.trim()) return;
      await fetch('/api/type', { method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({ text: inp.value.trim() }) });
      inp.value = '';
      setTimeout(refreshScreen, 400);
    }
    async function tapByText() {
      const text = document.getElementById('find-input').value.trim();
      if (!text) return;
      const res = await fetch('/api/tap-by-text', { method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({ text }) });
      const data = await res.json();
      document.getElementById('find-status').textContent = res.ok ? 'Tapped: ' + JSON.stringify(data.clicked) : (data.error || 'Not found');
      setTimeout(refreshScreen, 500);
    }
    async function tapCoords() {
      const x = parseInt(document.getElementById('tap-x').value, 10), y = parseInt(document.getElementById('tap-y').value, 10);
      if (isNaN(x) || isNaN(y)) return;
      await fetch('/api/tap', { method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({ x, y }) });
      setTimeout(refreshScreen, 400);
    }
    init();
  </script>
</body>
</html>`;
}

export function createRestRequestHandler(configuredSecret?: string) {
  const effectiveSecret =
    (configuredSecret || process.env.MIRROR_REST_SECRET || '').trim() ||
    crypto.randomBytes(24).toString('hex');

  return async (req: http.IncomingMessage, res: http.ServerResponse) => {
    const rawHost = String(req.headers.host || '').trim().toLowerCase();
    if (rawHost) {
      const hostWithoutPort = rawHost.startsWith('[')
        ? rawHost.slice(0, rawHost.indexOf(']') + 1)
        : rawHost.split(':')[0];
      if (!['127.0.0.1', 'localhost', '[::1]'].includes(hostWithoutPort)) {
        return sendJson(res, 403, { error: 'Host not allowed' });
      }
    }

    if (req.method === 'OPTIONS') {
      res.writeHead(204, { 'Cache-Control': 'no-store' });
      res.end();
      return;
    }

    let parsedUrl: URL;
    try {
      parsedUrl = new URL(req.url || '/', 'http://127.0.0.1');
    } catch {
      return sendJson(res, 400, { error: 'Invalid request URL' });
    }
    const pathname = parsedUrl.pathname;
    const method = req.method;

    try {
      if (pathname === '/health') {
        return sendJson(res, 200, {
          service: 'Android UIAutomator REST API',
          status: 'running',
          mirrorRunning: isMirrorRunning(),
          time: new Date().toISOString(),
        });
      }

      if (pathname === '/' && method === 'GET') {
        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-store',
        });
        res.end(getWebConsoleHtml(effectiveSecret));
        return;
      }

      if (pathname.startsWith('/api/') && !isAuthorizedMirrorRequest(req, effectiveSecret)) {
        return sendJson(res, 401, {
          error: 'Unauthorized: x-mirror-secret or Bearer token required',
        });
      }

      if (pathname === '/api/devices' && method === 'GET') {
        const devices = await listDevices();
        return sendJson(res, 200, { success: true, count: devices.length, devices });
      }

      if (pathname === '/api/mirror/start' && method === 'POST') {
        const body = await parseBody(req);
        const result = await startMirror(body);
        return sendJson(res, 200, { success: true, ...result });
      }

      if (pathname === '/api/mirror/stop' && method === 'POST') {
        const stopped = await stopMirror();
        return sendJson(res, 200, { success: true, stopped, mirrorRunning: isMirrorRunning() });
      }

      if (pathname === '/api/screenshot' && method === 'GET') {
        const deviceId = parsedUrl.searchParams.get('deviceId') || undefined;
        const format = parsedUrl.searchParams.get('format');
        if (format === 'base64') {
          const { base64, mimeType } = await takeScreenshotBase64(deviceId);
          return sendJson(res, 200, { success: true, mimeType, base64 });
        }
        const buffer = await takeScreenshot(deviceId);
        if (res.headersSent) return;
        res.writeHead(200, {
          'Content-Type': 'image/png',
          'Content-Length': buffer.length,
          'Cache-Control': 'no-store',
        });
        res.end(buffer);
        return;
      }

      if (pathname === '/api/ui' && method === 'GET') {
        const deviceId = parsedUrl.searchParams.get('deviceId') || undefined;
        const elements = await getInteractiveElementsSummary(deviceId);
        const size = await getScreenSize(deviceId);
        return sendJson(res, 200, {
          success: true,
          screenSize: size,
          count: elements.length,
          elements,
        });
      }

      if (pathname === '/api/tap' && method === 'POST') {
        const body = await parseBody(req);
        if (
          typeof body.x !== 'number' ||
          typeof body.y !== 'number' ||
          !Number.isFinite(body.x) ||
          !Number.isFinite(body.y) ||
          body.x < 0 ||
          body.y < 0 ||
          body.x > 10000 ||
          body.y > 10000
        ) {
          return sendJson(res, 400, { error: 'Valid numeric x and y fields are required' });
        }
        const result = await tap({
          x: Math.round(body.x),
          y: Math.round(body.y),
          deviceId: body.deviceId,
        });
        return sendJson(res, 200, result);
      }

      if (pathname === '/api/tap-by-text' && method === 'POST') {
        const body = await parseBody(req);
        if (!body.text) return sendJson(res, 400, { error: '"text" field is required' });
        const found = await findCoordinatesByText(body.text, body.deviceId);
        if (!found) return sendJson(res, 404, { error: `Element "${body.text}" not found` });
        await tap({ x: found.x, y: found.y, deviceId: body.deviceId });
        return sendJson(res, 200, { success: true, clicked: found });
      }

      if (pathname === '/api/swipe' && method === 'POST') {
        const body = await parseBody(req);
        const coords = [body.x1, body.y1, body.x2, body.y2];
        const validCoords = coords.every(
          (v) => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 10000,
        );
        const validDuration =
          body.durationMs === undefined ||
          (typeof body.durationMs === 'number' &&
            Number.isFinite(body.durationMs) &&
            body.durationMs >= 1 &&
            body.durationMs <= 30000);
        if (!validCoords || !validDuration) {
          return sendJson(res, 400, {
            error: 'Valid numeric x1, y1, x2, y2 and durationMs fields are required',
          });
        }
        const result = await swipe({
          x1: Math.round(body.x1),
          y1: Math.round(body.y1),
          x2: Math.round(body.x2),
          y2: Math.round(body.y2),
          durationMs: body.durationMs === undefined ? 300 : Math.round(body.durationMs),
          deviceId: body.deviceId,
        });
        return sendJson(res, 200, result);
      }

      if (pathname === '/api/type' && method === 'POST') {
        const body = await parseBody(req);
        if (typeof body.text !== 'string') {
          return sendJson(res, 400, { error: '"text" field is required' });
        }
        const result = await inputText({ text: body.text, deviceId: body.deviceId });
        return sendJson(res, 200, result);
      }

      if (pathname === '/api/key' && method === 'POST') {
        const body = await parseBody(req);
        if (!body.key) return sendJson(res, 400, { error: '"key" field is required' });
        const result = await pressKey({ key: body.key, deviceId: body.deviceId });
        return sendJson(res, 200, result);
      }

      if (pathname === '/api/open' && method === 'POST') {
        const body = await parseBody(req);
        if (!body.packageName) {
          return sendJson(res, 400, { error: '"packageName" field is required' });
        }
        const result = await openApp({
          packageName: body.packageName,
          activityName: body.activityName,
          deviceId: body.deviceId,
        });
        return sendJson(res, 200, result);
      }

      return sendJson(res, 404, { error: `Endpoint not found: ${method} ${pathname}` });
    } catch (err: any) {
      console.error('[REST Server Error]', err);
      sendJson(res, 500, { error: err.message || 'Internal error' });
    }
  };
}

export function startRestServer(port = 2026): http.Server {
  const effectiveSecret =
    (process.env.MIRROR_REST_SECRET || '').trim() || crypto.randomBytes(24).toString('hex');
  const server = http.createServer(createRestRequestHandler(effectiveSecret));

  server.listen(port, '127.0.0.1', () => {
    console.log(
      `[Android UIAutomator Mirror] REST server listening on http://127.0.0.1:${port} (x-mirror-secret auth enabled)`,
    );
  });

  return server;
}
