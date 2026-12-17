import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { WebSocketServer } from 'ws';
import QRCode from 'qrcode';
import { getLanAddresses } from './network.js';
import { RoomHub } from './roomHub.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.resolve(__dirname, '../public');
const THREE_BUILD_DIR = path.resolve(__dirname, '../node_modules/three/build');

const THREE_ADDONS_DIR = path.resolve(__dirname, '../node_modules/three/examples/jsm');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.glb': 'model/gltf-binary',
  '.hdr':'application/octet-stream',
  '.jpg':'image/jpeg',
  '.webp':'image/webp',
  '.woff2':'font/woff2',
  '.ktx2':'image/ktx2',
  '.wasm':'application/wasm',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

async function serveStaticFile(req, res, baseDir, relPath) {
  const safePath = path.resolve(baseDir, '.' + relPath);
  if (safePath !== baseDir && !safePath.startsWith(baseDir + path.sep)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  try {
    const stat = await fs.stat(safePath);
    const filePath = stat.isDirectory() ? path.join(safePath, 'index.html') : safePath;
    const info = stat.isDirectory()?await fs.stat(filePath):stat;
    const etag = 'W/"'+info.size+'-'+info.mtimeMs+'"';
    if(req.headers['if-none-match']===etag){res.writeHead(304,{'ETag':etag});res.end();return;}
    const data = await fs.readFile(filePath);
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      'Cache-Control': 'no-cache', 'ETag':etag,
    });
    res.end(data);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not found');
  }
}

export async function createRacingServer({ port = Number(process.env.PORT) || 3000, host = '0.0.0.0' } = {}) {
  const hub = new RoomHub();

  const server = http.createServer(async (req, res) => {
    const reqUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);

    if (reqUrl.pathname === '/api/active-room') {
      const room = [...hub.rooms.values()].filter(r => r.host?.readyState === 1).sort((a,b)=>b.updatedAt-a.updatedAt)[0];
      res.writeHead(room ? 200 : 404, {'Content-Type':'application/json', 'Cache-Control':'no-store'});
      res.end(JSON.stringify(room ? {room:room.id} : {error:'No active host'}));
      return;
    }

    if (reqUrl.pathname === '/api/network-info') {
      const actualPort = server.address()?.port || port;
      const room = (reqUrl.searchParams.get('room') || hub.latestRoomId || 'race-1').trim();
      if (!/^[a-zA-Z0-9_-]{1,64}$/.test(room)) {
        res.writeHead(400, {'Content-Type':'application/json'});
        res.end(JSON.stringify({error:'Room ID must be 1-64 letters, numbers, underscores or hyphens'}));
        return;
      }
      let lanList = getLanAddresses();
      if (lanList.length === 0) {
        lanList = [{ name: 'local', address: '127.0.0.1' }];
      }

      const endpoints = await Promise.all(
        lanList.map(async (item) => {
          const wsUrl = `ws://${item.address}:${actualPort}/ws?role=controller&room=${encodeURIComponent(room)}`;
          const qrDataUrl = await QRCode.toDataURL(wsUrl, {
            errorCorrectionLevel: 'M',
            margin: 1,
            width: 320,
            color: {
              dark: '#0a0e17',
              light: '#ffffff',
            },
          });
          return {
            name: item.name,
            address: item.address,
            port: actualPort,
            wsUrl,
            qrDataUrl,
          };
        })
      );

      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
      });
      res.end(JSON.stringify({ room, port: actualPort, endpoints }));
      return;
    }

    if (reqUrl.pathname.startsWith('/vendor/three/addons/')) {
      await serveStaticFile(req, res, THREE_ADDONS_DIR, reqUrl.pathname.slice('/vendor/three/addons'.length));
      return;
    }

    if (reqUrl.pathname.startsWith('/vendor/three/')) {
      const subPath = reqUrl.pathname.slice('/vendor/three'.length);
      await serveStaticFile(req, res, THREE_BUILD_DIR, subPath);
      return;
    }

    const staticPath = reqUrl.pathname === '/' ? '/index.html' : reqUrl.pathname;
    await serveStaticFile(req, res, PUBLIC_DIR, staticPath);
  });

  const wss = new WebSocketServer({
    server,
    path: '/ws',
    perMessageDeflate: false,
    maxPayload: 8192,
  });

  wss.on('connection', (ws, req) => {
    if (req.socket && typeof req.socket.setNoDelay === 'function') {
      req.socket.setNoDelay(true);
    }
    const reqUrl = new URL(req.url || '/ws', `http://${req.headers.host || 'localhost'}`);
    hub.handleConnection(ws, reqUrl);
  });

  const heartbeatTimer = setInterval(() => hub.sweepDeadSockets(), 2000);
  heartbeatTimer.unref();

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, resolve);
  });

  const actualPort = server.address().port;

  return {
    server,
    wss,
    hub,
    port: actualPort,
    close: () =>
      new Promise((resolve) => {
        clearInterval(heartbeatTimer);
        for (const client of wss.clients) {
          client.terminate();
        }
        wss.close(() => {
          server.close(() => resolve());
        });
      }),
  };
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  const instance = await createRacingServer();
  const addrs = getLanAddresses();
  console.log(`Racing Game Server listening on http://localhost:${instance.port}`);
  for (const a of addrs) {
    console.log(`  LAN (${a.name}): http://${a.address}:${instance.port}`);
  }
}
