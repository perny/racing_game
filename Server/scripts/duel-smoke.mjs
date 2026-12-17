// Run with Playwright installed locally or pass a path to its index.mjs.
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import {createCircuitData,resolveTrackCollision} from '../public/js/track.js';
import {createRacingServer} from '../src/server.js';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const app=await createRacingServer({port:0,host:'127.0.0.1'});
let browser;
const errors=[], devices=[];
const base='127.0.0.1:'+app.port;
async function phone(room,token='') {
  const socket=new WebSocket('ws://'+base+'/ws?role=controller&v=2&room='+room+'&token='+token);
  const player={socket,throttle:0,steer:0,brake:0};
  devices.push(player);
  socket.on('message',raw=>{
    const msg=JSON.parse(raw);
    if(msg.type==='paired') Object.assign(player,{player:msg.player,token:msg.token});
    if(msg.type==='telemetry') player.data=msg;
  });
  await new Promise((res,rej)=>{socket.once('message',res);socket.once('error',rej);});
  const tick=setInterval(()=>{
    if(socket.readyState===1) socket.send(JSON.stringify({type:'control',throttle:player.throttle,brake:player.brake,steer:player.steer,rttMs:9}));
  },20);
  socket.once('close',()=>clearInterval(tick));
  return player;
}
try {
  browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH,args:process.platform==='darwin'?['--use-angle=metal']:['--enable-unsafe-swiftshader']});
  const page=await browser.newPage({viewport:{width:1366,height:768}});
  page.setDefaultTimeout(16000);
  const screenshot=async name=>{
    if (process.env.CAPTURE_DIR) await page.screenshot({path:process.env.CAPTURE_DIR+'/'+name+'.png'});
  };
  page.on('pageerror',e=>{errors.push(e.message);console.error(e);});
  page.on('console',msg=>{if(msg.type()==='error') errors.push(msg.text().slice(0,900));});
  page.on('dialog',dialog=>dialog.accept());
  const state=()=>page.evaluate(()=>window.apexDebug);
  const mode=async m=>{
    await page.waitForFunction(m=>window.apexDebug?.mode===m,m);
    console.log('mode',m);
  };
  await page.goto('http://'+base+'/');
  await page.waitForFunction(()=>window.apexDebug?.hostOnline && document.querySelector('#qr').naturalWidth>0);
  assert.equal((await state()).model,'APEX GT3 01');
  const measure=async label=>{
    if (!process.env.MEASURE_FPS) return;
    const stats=await page.evaluate(async ()=>{
      const gl=document.getElementById('game').getContext('webgl2');
      const ext=gl.getExtension('WEBGL_debug_renderer_info');
      const gpu=ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : 'unknown';
      const start=performance.now();
      let frames=0,elapsed=0;
      while(elapsed<2200){
        await new Promise(requestAnimationFrame);
        frames++;
        elapsed=performance.now()-start;
      }
      return {gpu,fps:Math.round(1000*frames/elapsed),quality:window.apexDebug.quality};
    });
    console.log(label,stats);
  };
  await screenshot('solo');
  await page.setViewportSize({width:1440,height:900});
  await page.click('#keyboard');
  await mode('racing');
  await page.keyboard.down('w');
  await page.waitForFunction(()=>window.apexDebug.car.speed>22);
  await screenshot('gameplay');
  await measure('solo');
  await page.keyboard.up('w');
  await page.keyboard.down('s');
  await page.waitForTimeout(230);
  await screenshot('brake');
  await page.keyboard.up('s');
  await page.keyboard.press('Escape');
  await page.click('#watch');
  await page.waitForSelector('#director:not([hidden])');
  await page.selectOption('#director select','0.25');
  await page.keyboard.press('Escape');
  await page.click('#photo');
  await page.waitForSelector('#director.photography');
  await screenshot('photo');
  if(process.env.CHECK_4K){
    const download=page.waitForEvent('download',{timeout:60000});
    await page.click('[data-act="save"]');
    const photo=await download;
    const bytes=await readFile(await photo.path());
    assert.equal(bytes.readUInt32BE(16),3840);
    assert.equal(bytes.readUInt32BE(20),2160);
    if(process.env.CAPTURE_DIR)await photo.saveAs(process.env.CAPTURE_DIR+'/4k.png');
  }
  await page.keyboard.press('Escape');
  await page.click('#solo-home');
  await mode('pairing');
  await page.setViewportSize({width:1366,height:768});
  await page.click('#duel-mode');
  await page.waitForFunction(()=>window.apexDebug?.source==='duel' && window.apexDebug.hostOnline);
  await page.click('[data-laps="1"]');
  const room=(await state()).room;
  const a=await phone(room);
  await page.waitForFunction(()=>window.apexDebug.players[0].online);
  await screenshot('pair');
  const b=await phone(room);
  assert.deepEqual([a.player,b.player],[1,2]);
  await mode('countdown');
  await page.keyboard.down('w');
  await mode('racing');
  await page.waitForFunction(()=>window.apexDebug.elapsed>600);
  assert.equal((await state()).players[0].car.speed,0);
  await page.keyboard.up('w');
  a.throttle=1;
  await page.waitForFunction(()=>window.apexDebug.players[0].car.speed>5);
  assert.equal((await state()).players[1].car.speed,0);
  assert.equal(a.data.player,1);
  assert.equal(b.data.player,2);
  b.throttle=1;
  assert.deepEqual((await state()).players.map(p=>p.model),['APEX GT3 01','APEX GT3 02']);
  await page.waitForFunction(()=>window.apexDebug.players[1].car.speed>23);
  await screenshot('race');
  await measure('split');
  await screenshot('split');
  const action=(player,action)=>player.socket.send(JSON.stringify({type:'action',action}));
  action(a,'cycle_camera');
  action(b,'rear_on');
  action(b,'cycle_hud');
  await page.waitForFunction(()=>apexDebug.players[0].camera==='far' && apexDebug.players[1].rear);
  assert.equal((await state()).players[1].camera,'close');
  assert.equal(await page.locator('.driver').nth(1).getAttribute('data-hud'),'clean');
  action(b,'rear_off');
  await page.waitForFunction(()=>!apexDebug.players[1].rear);
  await page.keyboard.press('Escape');
  await mode('paused');
  const paused=await state();
  await page.click('#resume');
  await mode('countdown');
  assert.equal((await state()).elapsed,paused.elapsed);
  b.socket.close();
  await mode('reconnecting');
  await screenshot('lost');
  const rejoined=await phone(room,b.token);
  assert.equal(rejoined.player,2);
  await mode('racing');
  await page.keyboard.press('Escape');
  await mode('paused');
  await page.click('#restart');
  await mode('countdown');
  await mode('racing');
  if (process.env.FULL_RACE) {
    const track=createCircuitData();
    const start=await state();
    const deadline=Date.now()+195000;
    while(Date.now()<deadline) {
      const snapshot=await state();
      if(snapshot.mode==='results') break;
      for(const [i,phone] of [a,rejoined].entries()) {
        const car=snapshot.players[i].car;
        const point=resolveTrackCollision(track,car).nearestSample;
        const goal=track.samples[(point.index+14)%track.sampleCount];
        const angle=Math.atan2(goal.x-car.x,-(goal.z-car.z))-car.heading;
        let speed=i?39:46;
        for(const {start,end,radius} of track.corners) {
          if(point.m>end) continue;
          speed=Math.min(speed,Math.sqrt((i?10:12)*radius+17*Math.max(0,start-point.m-19)));
        }
        phone.throttle=car.speed<speed?1:0;
        phone.brake=car.speed>speed+1?1:0;
        phone.steer=Math.max(-1,Math.min(1,Math.atan2(Math.sin(angle),Math.cos(angle))*1.65));
      }
      await new Promise(resolve=>setTimeout(resolve,40));
    }
    await mode('results');
    await screenshot('finish');
    const result=await state();
    console.log(result.players.map(p=>[p.result,p.score,p.status]));
    assert.equal(result.players[0].result,'win');
    assert.equal(result.players[0].score,'1 : 0');
    assert.doesNotMatch(await page.locator('#results table').innerText(),/DNF/);
    await page.click('#duel-watch');
    await page.click('[data-act="driver"]');
    await page.click('[data-act="cam"]');
    await screenshot('review');
    await page.keyboard.press('Escape');
    await page.click('#again');
    await mode('countdown');
    const next=await state();
    assert.equal(next.players[0].score,'1 : 0');
    assert.ok(Math.abs(next.players[0].car.x-start.players[1].car.x)<.1);
    await mode('racing');
  }
  rejoined.socket.send(JSON.stringify({type:'action',action:'quit'}));
  await mode('results');
  await page.waitForSelector('#results:not(.hidden)');
  assert.match(await page.locator('#results h2').innerText(),/P1/);
  await screenshot('results');
  await page.click('#leave');
  await mode('pairing');
  await page.click('#keyboard');
  await mode('racing');
  await page.keyboard.down('w');
  await page.waitForFunction(()=>window.apexDebug.car.speed>1);
  assert.equal((await state()).source,'keyboard');
  assert.deepEqual(errors,[]);
  console.log('PASS');
}finally{
  devices.forEach(p=>p.socket.terminate());
  await browser?.close();
  await app.close();
}
