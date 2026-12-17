// Run with Playwright installed or PLAYWRIGHT_MODULE pointing to its index.mjs.
// Pass duel or solo to repeat one mode. CAPTURE_DIR enables screenshots, which
// count towards timings. Set CAPTURE_PREFIX for a new set of image filenames.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import WebSocket from 'ws';
import {createCircuitData} from '../public/js/track.js';
import {createRacingServer} from '../src/server.js';

const {chromium}=await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const modes=process.argv.length>2?process.argv.slice(2):['duel','solo'];
assert.ok(modes.every(mode=>['duel','solo'].includes(mode)),'Expected duel or solo');
const track=createCircuitData();
const viewport={width:1920,height:1080};
const laps=Number(process.env.LAPS||3);
assert.ok([1,3,5].includes(laps),'Expected 1, 3 or 5 laps');
const host='127.0.0.1';
const app=await createRacingServer({host,port:0});
const base=host+':'+app.port;

// Read the car's reported position, aim ahead on the centre line and brake
// before each bend. A staggered launch keeps the two cars clear of one another.
function drive(car,i,elapsed) {
  if (i && elapsed<1050) return {steer:0,throttle:0,brake:0};
  const m=car.progressT*track.totalLength;
  const index=Math.round(car.progressT*track.sampleCount);
  const goal=track.samples[(index+14)%track.sampleCount];
  const angle=Math.atan2(goal.x-car.x,car.z-goal.z)-car.heading;
  let speed=i?58:61;
  for (const {start,end,radius} of track.corners) {
    if (m>end) continue;
    speed=Math.min(speed,Math.sqrt((i?14:14.4)*radius+21*Math.max(0,start-m-15)));
  }
  return {steer:Math.max(-1,Math.min(1,1.8*Math.atan2(Math.sin(angle),Math.cos(angle)))),
    throttle:Number(car.speed<speed),brake:Number(car.speed>speed+1)};
}

async function controller(room,devices) {
  const socket=new WebSocket('ws://'+base+'/ws?role=controller&v=2&room='+room);
  const device={socket,input:{steer:0,throttle:0,brake:0},hits:0};
  devices.push(device);
  socket.on('message',raw=>{
    const msg=JSON.parse(raw);
    if (msg.type==='haptic' && msg.kind==='wall_hit') device.hits++;
  });
  const response=await new Promise((resolve,reject)=>{
    socket.once('message',raw=>resolve(JSON.parse(raw)));
    socket.once('error',reject);
    socket.once('close',()=>reject(new Error('Controller closed before pairing')));
  });
  assert.equal(response.type,'paired');
  const tick=setInterval(()=>{
    if (socket.readyState===WebSocket.OPEN) socket.send(JSON.stringify({type:'control',...device.input,rttMs:9}));
  },20);
  socket.once('close',()=>clearInterval(tick));
}

// Collect frame intervals in the page, independent of the controller poll rate.
function monitor(laps) {
  const gl=document.querySelector('#game').getContext('webgl2');
  const ext=gl.getExtension('WEBGL_debug_renderer_info');
  const gpu=ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : 'unknown';
  const stats=window.bench={frames:[],quality:[],done:false};
  let start,last;
  function sample(now) {
    const s=window.apexDebug;
    if (start===undefined && s.mode==='racing') start=now;
    if (start!==undefined) {
      if (last!==undefined) stats.frames.push(now-last);
      last=now;
      if (stats.quality.at(-1)?.level!==s.quality) {
        stats.quality.push({ms:Math.round(now-start),level:s.quality,width:gl.drawingBufferWidth,height:gl.drawingBufferHeight});
      }
      if (s.mode!=='racing' || s.lap?.completedLaps>=laps) {
        stats.done=true;
        return;
      }
    }
    requestAnimationFrame(sample);
  }
  requestAnimationFrame(sample);
  return gpu;
}

function summarize(frames) {
  const ms=frames.reduce((a,b)=>a+b,0);
  frames.sort((a,b)=>a-b);
  const percentile=p=>+frames[Math.ceil(frames.length*p)-1].toFixed(2);
  return {seconds:+(ms/1000).toFixed(3),frames:frames.length,meanFps:+(1000*frames.length/ms).toFixed(2),
    p95Ms:percentile(.95),p99Ms:percentile(.99),maxMs:percentile(1)};
}

async function benchmark(browser,mode) {
  const duel=mode==='duel', devices=[], errors=[], soloLaps=[];
  const page=await browser.newPage({viewport,deviceScaleFactor:1});
  page.on('pageerror',e=>{errors.push(e.message); console.error(e);});
  // Fingerprint the actual page code, including uncommitted changes.
  const files=[];
  page.on('response',response=>{
    const path=new URL(response.url()).pathname;
    if (path==='/' || path.endsWith('.css') || path.startsWith('/js/')) {
      files.push(response.body().then(data=>[path,createHash('sha256').update(data).digest('hex')])
        .catch(error=>{errors.push(error.message); return [path,null];}));
    }
  });
  const prefix=process.env.CAPTURE_PREFIX||'bench';
  const capture=async label=>{
    if (process.env.CAPTURE_DIR) await page.screenshot({
      path:join(process.env.CAPTURE_DIR,prefix+'-'+mode+'-'+label+'.jpg'),quality:91});
  };
  try {
    await page.goto('http://'+base+'/');
    await page.waitForFunction(()=>window.apexDebug?.hostOnline && document.querySelector('#qr').naturalWidth>0);
    if (duel) {
      await page.click('#duel-mode');
      await page.waitForFunction(()=>window.apexDebug.source==='duel' && window.apexDebug.hostOnline);
      await page.click('[data-laps="'+laps+'"]');
    }
    const room=await page.evaluate(()=>window.apexDebug.room);
    const sources=(await Promise.all(files)).sort();
    const codeSha256=createHash('sha256').update(JSON.stringify(sources)).digest('hex');
    const gpu=await page.evaluate(monitor,laps);
    console.log({mode,viewport,gpu,chrome:browser.version(),meters:track.totalLength,codeSha256});
    await controller(room,devices);
    if (duel) await controller(room,devices);
    await page.waitForFunction(()=>window.apexDebug.mode==='racing');
    const deadline=Date.now()+180000*laps;
    const landmarks=[85,390,920,1460,1910,2420,3150,3860,4210];
    let next=0,maxOffset=0,topKmh=0;
    while (Date.now()<deadline) {
      const state=await page.evaluate(()=>window.apexDebug);
      const players=duel?state.players:[state];
      if (!duel && state.lap.completedLaps>soloLaps.length) {
        const {lastLapSec,lastLapInvalid}=state.lap;
        soloLaps.push({seconds:+lastLapSec.toFixed(3),invalid:lastLapInvalid});
      }
      if (state.mode!=='racing'||soloLaps.length===laps) break;
      for (const [i,{car}] of players.entries()) {
        devices[i].input=drive(car,i,state.elapsed);
        maxOffset=Math.max(maxOffset,Math.abs(car.offset));
        topKmh=Math.max(topKmh,car.speed*3.6);
      }
      const m=Math.round(players[0].car.progressT*track.totalLength);
      if (Date.now()>=next) {
        console.log(new Date().toISOString(),mode,state.quality,players.map(p=>[duel?p.lap:p.lap.currentLap,
          Math.round(p.car.progressT*track.totalLength),Math.round(p.car.speed*3.6)]),'maxOffset',maxOffset.toFixed(2));
        next=Date.now()+15000;
      }
      if (m>=landmarks[0]) await capture(landmarks.shift());
      await delay(28);
    }
    await page.waitForFunction(()=>window.bench.done,null,{timeout:3000});
    const {frames,quality}=await page.evaluate(()=>window.bench);
    const final=await page.evaluate(()=>window.apexDebug);
    const results=duel?await page.locator('#results').innerText():soloLaps;
    await capture('finish');
    console.log(JSON.stringify({mode,codeSha256,gpu,viewport,laps,...summarize(frames),quality,results,
      topKmh:Math.round(topKmh),maxOffset:+maxOffset.toFixed(2),hits:devices.map(d=>d.hits),errors},null,2));
    assert.deepEqual(errors,[]);
    if (duel) {
      assert.equal(final.mode,'results');
      assert.match(results,/全部完赛/);
      assert.doesNotMatch(results,/DNF|无效/);
    } else {
      assert.equal(final.lap.completedLaps,laps);
      assert.ok(soloLaps.every(l=>!l.invalid));
    }
  } finally {
    devices.forEach(d=>d.socket.terminate());
    await page.close();
  }
}

let browser;
try {
  const mac=process.platform==='darwin';
  browser=await chromium.launch({headless:true,channel:process.env.CHROME_PATH?undefined:'chrome',
    executablePath:process.env.CHROME_PATH,args:['--disable-background-networking',
      '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',...(mac?['--use-angle=metal']:[])]});
  for (const mode of modes) await benchmark(browser,mode);
} finally {
  await browser?.close();
  await app.close();
}
