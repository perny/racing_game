import test from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { getLanAddresses } from '../src/network.js';
import { createRacingServer } from '../src/server.js';

test('getLanAddresses filters loopback, link-local, and 198.18/198.19 proxy virtual NICs', () => {
  const mockInterfaces = {
    lo0: [{ address: '127.0.0.1', family: 'IPv4', internal: true }],
    utun4: [{ address: '198.18.0.1', family: 'IPv4', internal: false }],
    utun5: [{ address: '198.19.2.3', family: 'IPv4', internal: false }],
    awdl0: [{ address: '169.254.12.34', family: 'IPv4', internal: false }],
    bridge100: [{ address: '192.168.89.201', family: 'IPv4', internal: false }],
    en0: [
      { address: 'fe80::1', family: 'IPv6', internal: false },
      { address: '192.168.150.92', family: 'IPv4', internal: false },
    ],
  };

  const result = getLanAddresses(mockInterfaces);
  assert.deepEqual(
    result.map((item) => item.address),
    ['192.168.150.92', '192.168.89.201']
  );
  assert.equal(result[0].name, 'en0');
});

function waitForMessage(ws, predicate, timeoutMs = 2000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      ws.off('message', onMsg);
      reject(new Error('Timed out waiting for WebSocket message'));
    }, timeoutMs);

    function onMsg(raw) {
      const msg = JSON.parse(raw.toString());
      if (predicate(msg)) {
        clearTimeout(timer);
        ws.off('message', onMsg);
        resolve(msg);
      }
    }
    ws.on('message', onMsg);
  });
}

test('RoomHub pairs host & controller, relays 50Hz controls & haptics, and notifies on disconnect', async (t) => {
  const app = await createRacingServer({ port: 0 });
  t.after(() => app.close());

  const baseHttp = `http://127.0.0.1:${app.port}`;
  const baseWs = `ws://127.0.0.1:${app.port}/ws`;

  const netRes = await fetch(`${baseHttp}/api/network-info?room=demo1`);
  assert.equal(netRes.status, 200);
  const netJson = await netRes.json();
  assert.equal(netJson.room, 'demo1');
  assert.ok(Array.isArray(netJson.endpoints));
  assert.ok(netJson.endpoints.length >= 1);
  assert.match(netJson.endpoints[0].qrDataUrl, /^data:image\/png;base64,/);

  const hostWs = new WebSocket(`${baseWs}?role=host&room=demo1`);
  await waitForMessage(hostWs, (m) => m.type === 'room_ready');

  const connectedPromise = waitForMessage(hostWs, (m) => m.type === 'controller_connected');
  const controllerWs = new WebSocket(`${baseWs}?role=controller&room=demo1`);
  await waitForMessage(controllerWs, (m) => m.type === 'paired');
  await connectedPromise;

  // Relay control from controller -> host
  const controlPromise = waitForMessage(hostWs, (m) => m.type === 'control' && m.seq === 42);
  controllerWs.send(JSON.stringify({
    type: 'control',
    steer: -0.55,
    throttle: 1,
    brake: 0,
    seq: 42,
    ts: 123456,
  }));
  const relayedControl = await controlPromise;
  assert.equal(relayedControl.steer, -0.55);
  assert.equal(relayedControl.throttle, 1);
  assert.equal(relayedControl.brake, 0);

  // Relay haptic from host -> controller
  const hapticPromise = waitForMessage(controllerWs, (m) => m.type === 'haptic');
  hostWs.send(JSON.stringify({
    type: 'haptic',
    kind: 'wall_hit',
    intensity: 0.85,
  }));
  const relayedHaptic = await hapticPromise;
  assert.equal(relayedHaptic.kind, 'wall_hit');
  assert.equal(relayedHaptic.intensity, 0.85);

  // Ping / pong latency check
  const pongPromise = waitForMessage(controllerWs, (m) => m.type === 'pong' && m.clientTs === 999);
  controllerWs.send(JSON.stringify({ type: 'ping', clientTs: 999 }));
  const pong = await pongPromise;
  assert.equal(pong.clientTs, 999);

  // Controller disconnect notifies host immediately
  const disconnectPromise = waitForMessage(hostWs, (m) => m.type === 'controller_disconnected');
  controllerWs.close();
  await disconnectPromise;

  hostWs.close();
});

test('active-room returns a live host and replacement controller relays only valid controls', async (t) => {
  const app = await createRacingServer({port:0});
  t.after(()=>app.close());
  const url = `http://127.0.0.1:${app.port}`;
  assert.equal((await fetch(`${url}/api/active-room`)).status,404);
  const host = new WebSocket(`ws://127.0.0.1:${app.port}/ws?role=host&room=test-active`);
  await waitForMessage(host,m=>m.type==='room_ready');
  assert.equal((await (await fetch(`${url}/api/active-room`)).json()).room,'test-active');
  const controller = new WebSocket(`ws://127.0.0.1:${app.port}/ws?role=controller&room=latest`);
  await waitForMessage(controller,m=>m.type==='paired');
  const replacement = new WebSocket(`ws://127.0.0.1:${app.port}/ws?role=controller&room=latest`);
  await waitForMessage(replacement,m=>m.type==='paired');
  const received=[];
  host.on('message',raw=>received.push(JSON.parse(raw)));
  replacement.send('null');
  replacement.send('{"type":"control","steer":null,"throttle":1,"brake":0}');
  const good = waitForMessage(host,m=>m.type==='control'&&m.seq===123);
  replacement.send(JSON.stringify({type:'control',steer:0.2,throttle:1,brake:0,seq:123,ts:Date.now()}));
  await good;
  assert.equal(received.filter(m=>m.type==='control').length,1,'malformed controls must not be relayed');
  host.close(); replacement.close();
});


test('latest pairing selects a remaining live host when the newest host closed', async (t) => {
  const app = await createRacingServer({port:0}); t.after(()=>app.close());
  const base=`ws://127.0.0.1:${app.port}/ws`;
  const older=new WebSocket(`${base}?role=host&room=older`);
  await waitForMessage(older,m=>m.type==='room_ready');
  const newer=new WebSocket(`${base}?role=host&room=newer`);
  await waitForMessage(newer,m=>m.type==='room_ready');
  await new Promise(resolve=>{newer.on('close',resolve);newer.close();});
  const controller=new WebSocket(`${base}?role=controller&room=latest`);
  const paired=await waitForMessage(controller,m=>m.type==='paired');
  assert.equal(paired.room,'older'); assert.equal(paired.hostConnected,true);
  controller.close(); older.close();
});

test('QR API rejects oversized room IDs instead of failing the HTTP handler', async(t)=>{
  const app=await createRacingServer({port:0});t.after(()=>app.close());
  const result=await fetch(`http://127.0.0.1:${app.port}/api/network-info?room=${'a'.repeat(80)}`);
  assert.equal(result.status,400);
});

test('duel reserves both seats, isolates controls, rejects legacy and resumes by token', async t => {
  const app = await createRacingServer({port:0});
  t.after(()=>app.close());
  const url = `ws://127.0.0.1:${app.port}/ws?room=split&role=`;
  const host = new WebSocket(url+'host&mode=duel');
  assert.equal((await waitForMessage(host, m=>m.type==='room_ready')).mode,'duel');
  const join = query => new WebSocket(url+'controller'+query);
  const closed = socket => new Promise(resolve=>socket.once('close',resolve));
  const legacy = waitForMessage(host,m=>m.type==='upgrade_required');
  assert.equal(await closed(join('')),4003);
  await legacy;
  const a = join('&v=2'), first = await waitForMessage(a,m=>m.type==='paired');
  const b = join('&v=2'), second = await waitForMessage(b,m=>m.type==='paired');
  assert.equal(first.player,1);
  assert.equal(second.player,2);
  assert.notEqual(first.token,second.token);
  assert.equal(await closed(join('&v=2')),4002);
  const input=waitForMessage(host,m=>m.type==='control');
  b.send(JSON.stringify({type:'control',player:1,steer:.2,throttle:1,brake:0,rttMs:12}));
  assert.equal((await input).player,2);
  const seen=[];
  b.on('message',raw=>seen.push(JSON.parse(raw)));
  const buzz=waitForMessage(a,m=>m.type==='haptic');
  host.send(JSON.stringify({type:'haptic',player:1,kind:'go'}));
  await buzz;
  const offline=waitForMessage(host,m=>m.type==='controller_disconnected');
  a.close();
  assert.equal((await offline).player,1);
  assert.equal(await closed(join('&v=2')),4002);
  assert.equal(await closed(join('&v=2&token=invalid')),4005);
  const c=join('&v=2&token='+first.token);
  assert.equal((await waitForMessage(c,m=>m.type==='paired')).player,1);
  assert.equal(seen.length,0);
  const quit=waitForMessage(host,m=>m.action==='quit');
  c.send(JSON.stringify({type:'action',action:'quit',player:2}));
  assert.equal((await quit).player,1);
  const leave=closed(b);
  host.close();
  assert.equal(await leave,4004);
});

test('solo and duel view actions use only the sending seat and release rear view on takeover', async t => {
  const app = await createRacingServer({port:0});
  t.after(() => app.close());
  for (const mode of ['solo','duel']) {
    const url = `ws://127.0.0.1:${app.port}/ws?room=view-${mode}&role=`;
    const host = new WebSocket(url+'host&mode='+mode);
    await waitForMessage(host, m => m.type === 'room_ready');
    const join = (query = '') => new WebSocket(url+'controller'+query);
    const first = join(mode === 'duel' ? '&v=2' : '');
    await waitForMessage(first, m => m.type === 'paired');
    const phone = mode === 'duel' ? join('&v=2') : first;
    const player = mode === 'duel' ? 2 : 1;
    const token = mode === 'duel' ? (await waitForMessage(phone, m => m.type === 'paired')).token : null;
    const actions = [];
    host.on('message', raw => {
      const m = JSON.parse(raw);
      if (m.type === 'action') actions.push([m.action, m.player]);
    });
    const act = action => phone.send(JSON.stringify({type:'action', action, player:3-player}));
    const done = waitForMessage(host, m => m.type === 'control');
    act('unknown');
    if (mode === 'solo') act('quit');
    const expected = ['cycle_camera','rear_on','rear_off','cycle_hud','rear_on'];
    expected.forEach(act);
    phone.send(JSON.stringify({type:'control', steer:0, throttle:1, brake:0}));
    await done;
    assert.deepEqual(actions, expected.map(a => [a,player]));
    const connected = waitForMessage(host, m => m.type === 'controller_connected' && m.player === player);
    const replacement = join(token ? '&v=2&token='+token : '');
    await connected;
    assert.deepEqual(actions.at(-1), ['rear_off',player]);
    replacement.close();
    first.close();
    host.close();
  }
});

test('post-start quit cannot give another phone the same cumulative score', async t=>{
  const app=await createRacingServer({port:0});
  t.after(()=>app.close());
  const url=`ws://127.0.0.1:${app.port}/ws?room=locked&role=`;
  const host=new WebSocket(url+'host&mode=duel');
  await waitForMessage(host,m=>m.type==='room_ready');
  const join=()=>new WebSocket(url+'controller&v=2');
  const a=join();
  await waitForMessage(a,m=>m.type==='paired');
  const b=join();
  await waitForMessage(b,m=>m.type==='paired');
  host.send(JSON.stringify({type:'lock_grid'}));
  host.send(JSON.stringify({type:'ping'}));
  await waitForMessage(host,m=>m.type==='pong');
  a.send(JSON.stringify({type:'action',action:'quit'}));
  await waitForMessage(host,m=>m.type==='controller_disconnected');
  assert.equal(await new Promise(resolve=>join().once('close',resolve)),4002);
});
