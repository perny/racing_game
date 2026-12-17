import * as THREE from 'three';
import {createCircuitData,populateTrackScene,resolveTrackCollision,createLapTracker,updateLapProgress} from './track.js';
import {createCarState,stepCarPhysics,getDriveReadout} from './carPhysics.js';
import {RaceAudioEngine} from './audio.js';
import {RaceSession} from './raceSession.js';
import {DuelScreen} from './duelScreen.js';
import {loadRaceCars,updateRaceCar,chaseCamera,renderDriver,cycleCamera,CAMERA_LABELS} from './raceCar.js';

import {Director} from './director.js';
import {createValley} from './valley.js';
import {buildPaddock} from './paddock.js';
import {mapPoint,outline,showCircuit} from './lobby.js';
import {Timing} from './timing.js';

let createCar,director,paused=false,resuming=false,ready=false,elapsed=0,carry=0;
const savedDetail=Number(localStorage.getItem('apex-detail')??2);
let quality=[0,1,2,3].includes(savedDetail)?savedDetail:2;
const timing=new Timing();
const grades=['low','medium','high','ultra'];
const $=id=>document.getElementById(id);
const race=new RaceSession();
const circuit=createCircuitData();
const audio=new RaceAudioEngine();
let duel, retry;
let room=sessionStorage.getItem('apex-room')||`apex-${Array.from(crypto.getRandomValues(new Uint32Array(2)), n=>n.toString(16)).join('')}`;
sessionStorage.setItem('apex-room',room);
let car=createCarState(circuit.startPose), lap=createLapTracker();
let ws, connected=false, hostOnline=false, endpoints=[], selectedAddress='', lastBeat=0, lastTelemetry=0;
let lastTick=performance.now(), lastCountdown='', lastHit=-1000, goUntil=0, uiTime=0, toastTimer;
let orbit=0, fpsFrames=0, fpsTime=0, fps=0;
const keys=new Set();
const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
const map=$('minimap').getContext('2d');
const rpmBars=Array.from({length:12},()=>{const el=document.createElement('i');$('rpm-bars').append(el);return el;});
$('track-length').textContent=`${(circuit.totalLength/1000).toFixed(2)} km · 16 弯 · 65 m 高差`;

function notify(text){$('toast').textContent=text;$('toast').classList.add('visible');clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').classList.remove('visible'),3500);}
function send(msg){if(ws?.readyState===WebSocket.OPEN)ws.send(JSON.stringify(msg));}
function resetCar(resetLap=true){car=createCarState(circuit.startPose);if(resetLap){lap=timing.restart(createLapTracker());elapsed=carry=0;director?.reset();}chase.snap=true;}
function begin(source){director?.close();cancelPause();resetCar();if(source==='controller')race.pair(performance.now());else race.keyboard(performance.now());lastCountdown='';goUntil=0;updateMode();}
function updateMode(){
  const pairing=race.mode==='pairing';
  if(pairing){orbit=0;chase.mode='close';chase.rear=false;document.body.classList.remove('cockpit');$('toast').classList.remove('visible');}
  $('pairing').classList.toggle('hidden',!pairing);
  $('footer').classList.toggle('hidden',!pairing);
  $('race-hud').classList.toggle('hidden',pairing);
  $('pair-toggle').style.display=pairing?'none':'inline-block';
  $('input-source').textContent=race.source==='controller'?'手机体感操控':'键盘操控';
  document.body.classList.toggle('driving',!pairing);
}
function setConnection(text,online=false){$('connection').innerHTML=`<i></i><span></span>`;$('connection').lastElementChild.textContent=text;$('connection').classList.toggle('online',online);}
function disconnected(message){director?.close();cancelPause();resetCar();connected=false;race.disconnect();keys.clear();$('countdown').textContent='';lastCountdown='';goUntil=0;setConnection(message);$('latency').textContent='— ms';updateMode();}
function switchMode(enabled) {
  if (!!duel.race===enabled) return;
  clearTimeout(retry);
  ws?.close();
  hostOnline=false;
  connected=false;
  keys.clear();
  race.disconnect();
  updateMode();
  resetCar();
  duel.setMode(enabled);
  room=(enabled?'duel-':'apex-')+Array.from(crypto.getRandomValues(new Uint32Array(2)), n=>n.toString(16)).join('');
  if (!enabled) sessionStorage.setItem('apex-room',room);
  $('qr').style.display='none';
  $('qr-loading').style.display='block';
  $('networks').replaceChildren();
  setConnection('连接服务中…');
  connectHost();
  refreshNetworks();
}
$('duel-mode').onclick=()=>switchMode(true);
document.querySelector('.wordmark').addEventListener('click',e=>{
  if(duel?.race){ e.preventDefault(); $('lobby').click(); }
});
function connectHost(){
  ws=new WebSocket(`${location.protocol==='https:'?'wss:':'ws:'}//${location.host}/ws?role=host&room=${encodeURIComponent(room)}&mode=${duel.race?'duel':'solo'}`);
  const socket=ws;
  ws.addEventListener('open',()=>{if(socket!==ws)return;hostOnline=true;lastBeat=performance.now();if(duel.race)duel.count=null;else setConnection('等待手机接入');});
  ws.addEventListener('message',event=>{
    if(socket!==ws)return;
    let msg;try{msg=JSON.parse(event.data);}catch{return;}
    if(msg.type==='action'&&['cycle_camera','rear_on','rear_off','cycle_hud'].includes(msg.action)){
      const d=duel.race ? duel.view.drivers[msg.player-1] : chase;
      if(d) viewAction(d,msg.action);
      return;
    }
    if(msg.type==='controller_disconnected'){const d=duel.race?duel.view.drivers[msg.player-1]:chase;if(d)d.rear=false;}
    if(duel.race && msg.type==='room_ready' && msg.mode!=='duel') {
      switchMode(false);
      notify('当前服务版本过旧，请重启 Node 服务后再进入双人竞速');
      return;
    }
    if(duel.race && msg.type!=='pong') {
      duel.message(msg,performance.now());
      return;
    }
    if(msg.type==='room_ready'&&msg.controllerConnected){connected=true;setConnection('手机已连接',true);begin('controller');}
    if(msg.type==='controller_connected'){connected=true;setConnection('手机已连接',true);begin('controller');}
    if(msg.type==='controller_disconnected'){disconnected('手机已断开');notify('手机已断开，赛车自动刹停。重新扫码即可接管。');}
    if(msg.type==='control'&&connected){
      if(!Number.isFinite(msg.steer)||Math.abs(msg.steer)>1)return;
      race.control(msg,performance.now());
    }
    if(!paused && msg.type==='action'&&msg.action==='reset_car'){resetCar();notify('赛车已回到起点');}
    if(msg.type==='pong'){lastBeat=performance.now();$('latency').textContent=`${Math.max(0,Math.round(Date.now()-msg.clientTs))} ms`;}
  });
  ws.addEventListener('close',event=>{
    if(socket!==ws)return;
    if(duel.race) {
      duel.setMode(false);
      resetCar();
      room=sessionStorage.getItem('apex-room');
      refreshNetworks();
      notify('主机连接已中断，本局作废。请重新选择双人竞速。');
    }
    hostOnline=false;disconnected(event.code===4000?'此房间已在其他窗口打开':'服务连接中断');
    if(event.code!==4000)retry=setTimeout(connectHost,1200);
    else $('pair-error').textContent='请刷新此页创建连接，或使用另一窗口继续驾驶。';
  });
  ws.addEventListener('error',()=>{setConnection('正在重连服务…');});
}
async function refreshNetworks(){
  const requested=room;
  $('refresh-network').disabled=true;
  try{
    const response=await fetch(`/api/network-info?room=${encodeURIComponent(room)}`);
    if(!response.ok)throw new Error('network');
    const info=await response.json();
    if(requested!==room)return;
    endpoints=info.endpoints;
    if(!endpoints.length)throw new Error('empty');
    if(!endpoints.some(e=>e.address===selectedAddress))selectedAddress=endpoints[0].address;
    renderNetworks();$('pair-error').textContent='';
  }catch{if(requested!==room)return;$('pair-error').textContent='无法获取连接地址。检查服务是否启动，然后点击刷新。';$('qr-loading').textContent='暂时无法生成二维码';}
  finally{$('refresh-network').disabled=false;}
}
function renderNetworks(){
  $('networks').replaceChildren();
  for(const endpoint of endpoints){
    const button=document.createElement('button');button.textContent=endpoint.address;button.classList.toggle('selected',endpoint.address===selectedAddress);button.setAttribute('aria-pressed',String(endpoint.address===selectedAddress));
    button.onclick=()=>{selectedAddress=endpoint.address;renderNetworks();};$('networks').append(button);
  }
  const endpoint=endpoints.find(e=>e.address===selectedAddress);
  if(endpoint){$('qr').src=endpoint.qrDataUrl;$('qr').style.display='block';$('qr-loading').style.display='none';}
}
$('keyboard').onclick=()=>{if(!ready||duel.race)return;audio.ensureContext();if(connected){notify('手机已连接，请使用手机操控');return;}begin('keyboard');setConnection('键盘试驾中',true);};
$('reset').onclick=()=>{if(duel.race)return;audio.ensureContext();resetCar();notify('赛车已回到起点');};
$('mute').onclick=()=>{const muted=audio.toggleMute();$('mute').textContent=`音效：${muted?'关':'开'}`;$('mute').setAttribute('aria-pressed',String(muted));};
$('refresh-network').onclick=refreshNetworks;
$('pair-toggle').onclick=()=>{if(connected){notify('请在手机上点击「断开重扫」');return;}race.disconnect();updateMode();setConnection('等待手机接入');};
window.addEventListener('pointerdown',()=>audio.ensureContext(),{once:true});
let renderer, scene, camera, carMesh;
const chase={target:new THREE.Vector3(),snap:true,yaw:0,offset:0,shake:0};
const sparks=Array.from({length:30},()=>({x:0,y:-10,z:0,vx:0,vy:0,vz:0,life:0}));
let sparkGeometry;
let road,valley,paddock;
async function initScene(){
  renderer=new THREE.WebGLRenderer({canvas:$('game'),antialias:true,powerPreference:'high-performance'});
  renderer.setSize(innerWidth,innerHeight);
  renderer.shadowMap.type=THREE.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate=false;
  renderer.toneMapping=THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure=1.01;
  scene=new THREE.Scene();
  camera=new THREE.PerspectiveCamera(50,innerWidth/innerHeight,.12,5200);
  let count=0;
  const progress=()=>{$('progress').value=++count;};
  $('keyboard').disabled=true;
  outline($('course'),circuit);
  const textures=new Promise(resolve=>{THREE.DefaultLoadingManager.onLoad=resolve;});
  road=populateTrackScene(scene,circuit);
  const cars=loadRaceCars().then(factory=>{progress();return factory;});
  const building=buildPaddock(scene,circuit,renderer).then(group=>{progress();return group;});
  valley=await createValley(renderer,scene,circuit,road,progress);
  [createCar,paddock]=await Promise.all([cars,building,textures]);
  if(quality>=2)valley.captureProbes();
  carMesh=createCar(1);
  scene.add(carMesh.root);
  Object.assign(chase,{camera,mesh:carMesh,circuit,mode:'close'});
  scene.userData.valley=valley;
  scene.userData.showLobby=(cam,waiting,pos)=>{
    if(waiting) showCircuit(cam,circuit,reduced?0:orbit,true);
    else {cam.position.copy(pos).add(new THREE.Vector3(9,3,8));cam.lookAt(pos);cam.fov=42;cam.updateProjectionMatrix();}
    valley.before(cam,pos);
  };
  scene.userData.weather=(t,q)=>{
    const seconds=duel?.race?.phase==='waiting'?orbit:t;
    valley.update(seconds,q);
    paddock.update(seconds,grades[q]);
  };

  // Bright sparks on contact, with a short lifetime and no external sprites.
  sparkGeometry=new THREE.BufferGeometry();sparkGeometry.setAttribute('position',new THREE.Float32BufferAttribute(new Float32Array(sparks.length*3),3));
  scene.add(new THREE.Points(sparkGeometry,new THREE.PointsMaterial({color:0xffc363,size:.17,transparent:true,opacity:.95})));

  window.addEventListener('resize',()=>{camera.aspect=innerWidth/innerHeight;camera.updateProjectionMatrix();renderer.setSize(innerWidth,innerHeight);});
  $('game').addEventListener('webglcontextlost',event=>{event.preventDefault();car.speed=0;showFatal('画面连接中断，请刷新页面重新进入赛道。');});
}
function showFatal(message){$('fatal').classList.remove('hidden');$('fatal').replaceChildren();const div=document.createElement('div');const p=document.createElement('p');p.textContent=message;const button=document.createElement('button');button.textContent='刷新页面';button.onclick=()=>location.reload();div.append(p,button);$('fatal').append(div);}
function fmtTime(sec){if(sec===null)return '— — : — —';const ms=Math.floor(sec*1000);return `${String(Math.floor(ms/60000)).padStart(2,'0')}:${String(Math.floor(ms/1000)%60).padStart(2,'0')}.${String(ms%1000).padStart(3,'0')}`;}
function drawMap(){
  outline($('minimap'),circuit);
  const [x,y]=mapPoint(circuit,car.x,car.z);map.save();map.translate(x,y);map.rotate(car.heading);map.beginPath();map.moveTo(0,-7);map.lineTo(4,5);map.lineTo(-4,5);map.closePath();map.fillStyle='#ddf86d';map.fill();map.restore();
}
function updateHud(input,now,{speedKmh,gear,speedRatio,rpmRatio}){
  $('speed').textContent=String(speedKmh).padStart(3,'0');$('gear').textContent=gear;
  $('speed-arc').setAttribute('stroke-dasharray',`${speedRatio*100} 100`);
  rpmBars.forEach((el,i)=>el.classList.toggle('on',i<Math.ceil(rpmRatio*rpmBars.length)));
  $('wheel').style.transform=`rotate(${car.steerCurrent*105}deg)`;$('throttle-bar').style.width=`${input.throttle*100}%`;$('brake-bar').style.width=`${input.brake*100}%`;
  $('lap').textContent=String(lap.currentLap).padStart(2,'0');$('lap-time').textContent=fmtTime(lap.currentLapSec);$('best-time').textContent=fmtTime(lap.bestLapSec);
  [...$('sectors').children].forEach((el,i)=>el.classList.toggle('passed',lap.passedCheckpoints[i]));
  if(connected&&race.mode==='racing')$('input-source').textContent=race.safeStop(now)?'控制信号中断 · 已刹车':'手机体感操控';
  timing.draw(lap);drawMap();
}
function frame(now){
  const dt=Math.min(.25,(now-lastTick)/1000);lastTick=now;
  requestAnimationFrame(frame);
  if(!ready)return;
  if(director.active){director.frame(dt);return;}
  if(!reduced&&!paused&&(duel.race?.phase==='waiting'||(!duel.race&&race.mode==='pairing')))orbit+=dt;
  if(duel.race){if(duel.race.phase!=='waiting')$('settings').close();duel.frame(now,dt);return;}
  if(paused)return;
  race.tick(now);
  if(resuming&&race.mode==='racing')resuming=false;
  let input=race.input(now);
  if(race.source==='keyboard'&&race.mode==='racing')input={steer:(keys.has('d')||keys.has('arrowright')?1:0)-(keys.has('a')||keys.has('arrowleft')?1:0),throttle:keys.has('w')||keys.has('arrowup')?1:0,brake:keys.has('s')||keys.has('arrowdown')?1:0};
  const safety=race.safeStop(now)||document.hidden;
  const running=race.mode==='racing'&&!safety;
  carry+=dt;
  while(carry>=.01){
    carry-=.01;
    if(!running&&race.mode!=='racing')continue;
    if(running)elapsed+=.01;
    car=stepCarPhysics(car,safety?{steer:0,throttle:1,brake:1}:input,.01,Math.max(.4,1-elapsed/800));
    const projected=resolveTrackCollision(circuit,car);car=projected.car;
    if(projected.wallHit&&now-lastHit>240&&Math.abs(car.speed)>1){
      lastHit=now;audio.playWallThud(projected.wallHitIntensity);send({type:'haptic',kind:'wall_hit',intensity:projected.wallHitIntensity});
      sparks.forEach(p=>{p.x=car.x;p.y=car.y+.5;p.z=car.z;p.life=.2+Math.random()*.35;p.vx=(Math.random()-.5)*10;p.vy=2+Math.random()*5;p.vz=(Math.random()-.5)*10;});
    }
    lap=updateLapProgress(lap,projected.progressT,.01,running,projected.invalid);
    if(running){
      director.record([{car,input}],.01,elapsed);timing.record(lap);
      if(lap.justFinishedLap){
        director.finish(timing.keep);
        audio.playLapChime(lap.isNewBest);send({type:'haptic',kind:'lap_complete'});
        notify(lap.lastLapInvalid?'本圈越界，成绩无效':(lap.isNewBest?'个人最佳　':'完成一圈　')+fmtTime(lap.lastLapSec));
      }
    }
  }
  const countdown=race.mode==='countdown'?String(Math.max(1,Math.ceil((race.startAt-now)/1000))):'';
  if(countdown&&countdown!==lastCountdown){$('countdown').textContent=countdown;$('countdown').classList.remove('pop');void $('countdown').offsetWidth;$('countdown').classList.add('pop');audio.playCountdownBeep(false);lastCountdown=countdown;}
  if(race.mode==='racing'&&lastCountdown){lastCountdown='';goUntil=now+850;$('countdown').textContent='GO!';audio.playCountdownBeep(true);}
  if(!countdown&&now>goUntil)$('countdown').textContent='';

  const lobby=race.mode==='pairing';
  updateRaceCar(carMesh,car,input,dt,{snap:chase.snap,reduced,low:quality===0,circuit});
  if(lobby){showCircuit(camera,circuit,reduced?0:orbit);chase.snap=true;}
  else chaseCamera(chase,car,camera.aspect,dt,reduced);
  const sec=lobby?orbit:elapsed;
  scene.userData.weather(sec,quality);
  road.lamps.forEach((lamp,i)=>lamp.color.setHex(countdown&&i<4-Number(countdown)?0xf3210f:now<goUntil?0x56ff81:0x303533));
  valley.before(camera,carMesh.root.position);
  const positions=sparkGeometry.attributes.position;
  sparks.forEach((p,i)=>{p.life-=dt;if(p.life>0){p.x+=p.vx*dt;p.y+=p.vy*dt;p.z+=p.vz*dt;p.vy-=14*dt;}positions.setXYZ(i,p.x,p.life>0?p.y:-10,p.z);});positions.needsUpdate=true;
  const drive=getDriveReadout(car.speed);
  audio.updateEngine(drive,input.throttle,race.mode==='racing'&&!document.hidden);
  if(!lobby && now-uiTime>50){updateHud(input,now,drive);uiTime=now;}
  if(now-lastTelemetry>100&&connected){send({type:'telemetry',speedKmh:Math.round(car.speed*3.6),lap:lap.currentLap});lastTelemetry=now;}
  fpsFrames++;if(now-fpsTime>1000){fps=Math.round(fpsFrames*1000/(now-fpsTime));fpsTime=now;fpsFrames=0;}
  if(lobby)renderer.render(scene,camera);else renderDriver(renderer,scene,chase);
}
// Read-only state makes integration checks inspect actual gameplay rather than UI text alone.
Object.defineProperty(window,'apexDebug',{get:()=>duel?.race ? {
  mode:duel.race.phase,source:'duel',room,hostOnline,quality:duel.view.quality,elapsed:duel.race.elapsed,
  players:duel.race.players.map((p,i)=>({...duel.race.telemetry(i),camera:duel.view.drivers[i].mode,rear:!!duel.view.drivers[i].rear,model:duel.view.drivers[i].mesh.root.name,car:{...p.car},online:p.online})),
}:({model:carMesh?.root.name,mode:paused?'paused':race.mode,source:race.source,connected,hostOnline,room,car:{...car},lap:{...lap},fps,quality:grades[quality],camera:chase.mode,paused,studio:director?.active,controls:{...race.controls}})});
const startDuel=new URLSearchParams(location.search).get('mode')==='duel';
$('duel-mode').disabled=true;
$('gear-menu').disabled=true;
if(!startDuel)refreshNetworks();
try{await initScene();
  director=new Director({renderer,scene,circuit,createCar,reduced,
    getHidden:()=>[...scene.children.filter(o=>o.isPoints),duel?.view.root],
    onExit:()=>{chase.snap=true;chase.rear=false;keys.clear();duel.view.snap();lastTick=performance.now();},
    onWeather:(t,c,cam)=>{
      scene.userData.weather(t??(duel.race?duel.race.elapsed/1000:elapsed),quality);
      valley.before(cam,new THREE.Vector3(c.x,c.y??cam.position.y,c.z));
    }
  });
  duel=new DuelScreen({director,renderer,scene,circuit,carMesh,createCar,audio,reduced,notify,send,setConnection,fmtTime,
    trackLabel:$('track-length').textContent,exit:()=>switchMode(false)});
  setupControls();
  applyQuality();
  updateRaceCar(carMesh,car,race.input(0),0,{snap:true,reduced,circuit});
  showCircuit(camera,circuit,0);
  valley.update(0,quality);
  await renderer.compileAsync(scene,camera);
  renderer.render(scene,camera);
  $('progress').value=9;
  $('loading').hidden=true;
  $('keyboard').disabled=false;
  ready=true;
  setTimeout(()=>valley.enhance(quality),750);
  $('gear-menu').disabled=false;
  $('duel-mode').disabled=false;
  if(startDuel) switchMode(true);
  else {updateMode();connectHost();}
  requestAnimationFrame(frame);}catch(error){$('loading').hidden=true;console.error(error);showFatal('无法启动 3D 画面。请使用支持 WebGL 的浏览器，并开启图形加速后重试。');}
setInterval(()=>{if(ws?.readyState===WebSocket.OPEN){if(performance.now()-lastBeat>4500){ws.close();return;}send({type:'ping',clientTs:Date.now()});}},1000);

function applyQuality(){
  const ratio=Math.min([.75,1,1.25,2][quality],devicePixelRatio);
  renderer.setPixelRatio(ratio);
  scene.userData.autoQuality=$('adaptive').checked;
  renderer.shadowMap.enabled=scene.userData.sun.castShadow=quality>=2;
  duel.view.maxLevel=quality;
  if(ready && quality>=2){
    valley.enhance(quality);
    if(!scene.userData.reflections)valley.captureProbes();
  }
  if(duel.race){
    Object.assign(duel.view.solo,{shadows:quality>=2,castShadow:quality>=2,ratio});
    duel.view.setQuality(quality);
  }
}
function cancelPause(){
  paused=false;resuming=false;
  $('solo-break').hidden=true;
  $('settings').close();
}
function silence(){
  for(let i=0;i<2;i++)audio.updateEngine(getDriveReadout(0),0,false,i);
}
function pauseSolo(){
  if(duel.race||race.mode!=='racing'||paused)return;
  keys.clear();silence();paused=true;
  $('solo-break').hidden=false;
  $('watch').disabled=director.best.length<2&&director.current.length<2;
  $('watch').textContent=director.best.length?'最佳圈回放':'回放本圈';
  timing.table(fmtTime);
}
function resumeSolo(){
  if(!paused)return;
  cancelPause();keys.clear();lastCountdown='';carry=0;
  race.mode='countdown';race.startAt=performance.now()+3000;
  resuming=true;
}
function openPhoto(){
  if(duel.race){
    if(duel.race.phase==='results')director.photo(duel.race.players);
    return;
  }
  pauseSolo();
  if(paused)director.photo([{car,input:race.input(performance.now())}]);
}
function viewAction(d,action){
  if(action==='cycle_camera'){
    const name=CAMERA_LABELS[cycleCamera(d)];
    notify((duel.race?'P'+(duel.view.drivers.indexOf(d)+1)+'　':'')+name);
    if(!duel.race)document.body.classList.toggle('cockpit',d.mode==='cockpit');
  }
  if(action==='rear_on'||action==='rear_off'){d.rear=action==='rear_on';d.snap=true;}
  if(action==='cycle_hud'){
    const el=duel.race?document.querySelectorAll('.driver')[duel.view.drivers.indexOf(d)]:$('race-hud');
    el.dataset.hud=({full:'compact',compact:'clean',clean:'full'})[el.dataset.hud||'compact'];
  }
}
function setupControls(){
  $('solo-go').onclick=resumeSolo;
  $('solo-home').onclick=()=>{
    cancelPause();
    if(connected){ws.close();ws=null;connected=false;room='apex-'+crypto.getRandomValues(new Uint32Array(2)).join('');sessionStorage.setItem('apex-room',room);connectHost();refreshNetworks();}
    race.disconnect();resetCar();setConnection('等待手机接入');updateMode();
  };
  $('photo').onclick=$('duel-photo').onclick=openPhoto;
  $('watch').onclick=()=>director.play(director.best.length?director.best:director.current);
  $('duel-watch').onclick=()=>{silence();if(!director.play(director.duel))notify('暂无回放');};
  $('gear-menu').onclick=$('solo-settings').onclick=()=>$('settings').showModal();
  $('quality').value=quality;
  $('quality').onchange=e=>{quality=Number(e.target.value);localStorage.setItem('apex-detail',quality);applyQuality();};
  $('adaptive').onchange=applyQuality;
  $('hud-level').onchange=e=>document.querySelectorAll('#race-hud,.driver').forEach(el=>el.dataset.hud=e.target.value);
  $('hud-level').onchange({target:$('hud-level')});
  for(const key of ['height','depth','fov']){
    $(key).oninput=e=>{
      for(const d of [chase,...duel.view.drivers]){
        d.seat??={height:0,depth:0,fov:68};d.seat[key]=Number(e.target.value);
      }
    };
  }
  $('driving-menu').onclick=()=>duel.race?duel.togglePause():pauseSolo();
  window.addEventListener('keydown',event=>{
    if($('settings').open||director.active||event.repeat)return;
    const k=event.key.toLowerCase();
    if(k==='escape'){if(duel.race)duel.togglePause();else if(paused)resumeSolo();else pauseSolo();return;}
    if(k==='p'){openPhoto();return;}
    if(paused)return;
    if(duel.race){
      if(k==='1'||k==='2')viewAction(duel.view.drivers[Number(k)-1],'cycle_camera');
      return;
    }
    if(race.mode==='pairing')return;
    if(['c','h','b'].includes(k))viewAction(chase,({c:'cycle_camera',h:'cycle_hud',b:'rear_on'})[k]);
    if(k.startsWith('arrow')||k===' ')event.preventDefault();
    keys.add(k);if(k==='r')$('reset').click();audio.ensureContext();
  });
  window.addEventListener('keyup',e=>{keys.delete(e.key.toLowerCase());if(e.key.toLowerCase()==='b')viewAction(chase,'rear_off');});
  window.addEventListener('blur',()=>{keys.clear();chase.rear=false;});
  document.addEventListener('visibilitychange',()=>{if(document.hidden){keys.clear();duel.race?.pause(true,performance.now());pauseSolo();race.lastControl=-Infinity;}});
  window.addEventListener('pagehide',()=>ws?.close());
}
