// Run from the repo with "node IOSClient/Tests/run.mjs" on macOS after installing Server dependencies.
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { RoomHub } from '../../Server/src/roomHub.js';

const { WebSocketServer, WebSocket } = createRequire(new URL('../../Server/package.json', import.meta.url))('ws');
const build = mkdtempSync(join(tmpdir(), 'apex-ios-tests-'));
const binary = join(build, 'controller');
const sources = ['Duel', 'Steering', 'RaceConnection'].map(name =>
  fileURLToPath(new URL('../Racing Game Client/Racing Game Client/' + name + '.swift', import.meta.url)));
execFileSync('swiftc', [...sources, fileURLToPath(new URL('ControllerTests.swift', import.meta.url)), '-o', binary],
  { stdio: 'inherit' });

const hub = new RoomHub();
const server = new WebSocketServer({ host: '127.0.0.1', port: 0 });
await once(server, 'listening');
const address = 'ws://127.0.0.1:' + server.address().port + '/ws';
let quit = 0;
let joined = 0;
let p1;
const controls = [];
const actions = [];
server.on('connection', (ws, request) => {
  const url = new URL(request.url, address);
  const query = url.searchParams;
  const room = query.get('room');
  if (query.get('role') === 'controller') {
    assert.equal(query.get('v'), '2');
    if (room === 'old') return ws.close(4003);
    if (room === 'expired') return ws.close(4005);
    if (room === 'legacy') {
      ws.send(JSON.stringify({type:'paired', hostConnected:false}));
      ws.send(JSON.stringify({type:'host_connected'}));
      ws.send(JSON.stringify({type:'telemetry', speedKmh:88, lap:4}));
      return;
    }
    if (query.has('token')) {
      assert.equal(room, 'alpha');
      assert.equal(query.get('token'), hub.rooms.get(room).seats[0].token);
    }
  }
  hub.handleConnection(ws, url);
  if (hub.rooms.get('alpha')?.seats[0]?.socket === ws) p1 = ws;
});

const host = new WebSocket(address + '?role=host&room=alpha&mode=duel');
host.on('message', data => {
  const msg = JSON.parse(data);
  const player = msg.player;
  if (msg.type === 'controller_connected') {
    if (player === 1) joined++;
    const send = obj => host.send(JSON.stringify({player, ...obj}));
    send({type:'telemetry', phase:'countdown', countdown:3, speedKmh:player * 50,
          lap:2, laps:4, rank:player, score:'1 : 2', status:'开始 ' + joined});
    send({type:'haptic', kind:player === 1 ? 'go' : 'lose'});
    if (player === 1) {
      // Simulate misdirected frames at the client boundary.
      p1.send(JSON.stringify({type:'haptic', player:2, kind:'lose'}));
      p1.send(JSON.stringify({type:'telemetry', player:2, speedKmh:999}));
    }
  }
  if (player !== 1) return;
  if (msg.type === 'control') controls.push(msg);
  if (msg.type === 'action') actions.push(msg.action);
  if (msg.action === 'quit') quit++;
  if (msg.action === 'reset_car') {
    if (joined === 2) p1.terminate();
    else host.close();
  }
});
await once(host, 'open');
const client = spawn(binary, [address], {stdio:'inherit', timeout: 30000});
const [code] = await once(client, 'exit');
for (const socket of server.clients) socket.terminate();
server.close();
assert.equal(code, 0);
assert.equal(quit, 1, 'only long press forfeits a seat');
assert.equal(joined, 5);
assert.deepEqual(actions, ['cycle_camera','rear_on','rear_off','cycle_hud','rear_on','rear_off','reset_car','quit','reset_car']);
assert(controls.some(m => Number.isInteger(m.rttMs)));
assert(controls.some((m, i) => m.throttle === 1 && controls[i+1]?.brake === 1 && controls[i+2]?.throttle === 0));
assert(controls.length >= 20, 'missing continuous control frames');
console.log('PASS · Swift WebSocket clients + RoomHub, controls and quit');
