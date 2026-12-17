// Launch a local-only collision test or set DEVICE_PORT to use two real phones.
// Only this Playwright context receives the scenario setup hook.
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import WebSocket from 'ws';
import {createRacingServer} from '../src/server.js';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const port=Number(process.env.DEVICE_PORT||0);
const folder=process.env.CAPTURE_DIR||'test-results';
await mkdir(folder,{recursive:true});
const app=await createRacingServer({host:port?'0.0.0.0':'127.0.0.1',port});
const errors=[],hits=[],controllers=[];
let browser;
app.wss.on('connection',(socket,req)=>{
  if(new URL(req.url,'http://localhost').searchParams.get('role')!=='host')return;
  socket.on('message',raw=>{
    const msg=JSON.parse(raw);
    if(msg.type!=='haptic'||msg.kind!=='wall_hit')return;
    const seat=app.hub.rooms.get(app.hub.latestRoomId)?.seats[msg.player-1]?.socket;
    if(!seat || seat.readyState!==WebSocket.OPEN)return;
    const hit={player:msg.player,intensity:msg.intensity,ack:false};
    hits.push(hit);
    // The hub queued feedback before this ping. Pong confirms transport, not motor actuation.
    const token='contact-'+hits.length+'-'+Date.now();
    const onPong=data=>{if(data.toString()===token){hit.ack=true;seat.off('pong',onPong);}};
    seat.on('pong',onPong);
    seat.ping(token);
  });
});
try {
  browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH,
    args:process.platform==='darwin'?['--use-angle=metal']:[]});
  const page=await browser.newPage({viewport:{width:1920,height:1080}});
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',msg=>{if(msg.type()==='error')errors.push(msg.text().slice(0,600));});
  await page.route('**/js/main.js',async route=>{
    const response=await route.fetch();
    const body=(await response.text()).replace('function frame(now){',`
      window.stageContact=poses=>{
        window.contactFrame=null;
        const r=duel.race;
        r.players.forEach((p,i)=>{
          const [x,z,speed,heading]=poses[i];
          p.car=createCarState({x,z,speed,heading});
          p.lap=createLapTracker();
          p.lastHit=-500;
          p.distance=-z;
          Object.assign(duel.view.drivers[i],{snap:true,rear:false,mode:'far'});
        });
        duel.view.snap();
      };
      function frame(now){`).replace('duel.frame(now,dt);return;',`
        duel.frame(now,dt);
        const r=duel.race;
        if(window.contactFrame===null && r.players.every(p=>p.lastHit>0)){
          window.contactFrame={
            jpeg:renderer.domElement.toDataURL('image/jpeg',.94),
            cars:r.players.map(p=>[p.car.x,p.car.z,p.car.speed*3.6])
          };
        }
        return;`);
    await route.fulfill({response,body});
  });
  await page.goto('http://127.0.0.1:'+app.port+'/?mode=duel');
  await page.waitForFunction(()=>window.apexDebug?.hostOnline&&apexDebug.source==='duel');
  console.log('Ready for two controllers on',app.port);
  if(!port){
    for(let i=0;i<2;i++){
      const s=new WebSocket('ws://127.0.0.1:'+app.port+'/ws?role=controller&v=2&room=latest');
      controllers.push(s);
      const timer=setInterval(()=>{
        if(s.readyState===1)s.send(JSON.stringify({type:'control',steer:0,throttle:0,brake:0,rttMs:3}));
      },20);
      s.on('close',()=>clearInterval(timer));
    }
  }
  await page.waitForFunction(()=>apexDebug.mode==='racing',null,{timeout:port?240000:30000});
  await page.waitForTimeout(port?4100:250);
  for(const [name,a,b] of [
    ['rear',[0,-32,40,0],[0,-42,20,0]],
    ['side',[-1.7,-32,30,.11],[1.7,-32,30,-.11]],
    ['opposite',[0,-32,50,0],[0,-44,50,Math.PI]]
  ]){
    hits.length=0;
    await page.evaluate(poses=>window.stageContact(poses),[a,b]);
    await page.waitForFunction(()=>window.contactFrame,null,{timeout:5000});
    const {jpeg,cars}=await page.evaluate(()=>window.contactFrame);
    await writeFile(join(folder,'contact-'+name+'.jpg'),Buffer.from(jpeg.split(',')[1],'base64'));
    await page.waitForTimeout(1000);
    console.log(name,JSON.stringify({cars,hits}));
    assert.deepEqual(hits.map(h=>h.player),[1,2]);
    assert.ok(hits.every(h=>h.ack));
  }
  assert.deepEqual(errors,[]);
  console.log('PASS');
}finally{
  controllers.forEach(s=>s.terminate());
  await browser?.close();
  await app.close();
}
