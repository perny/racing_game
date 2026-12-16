import * as THREE from 'three';
import {createCircuitData,populateTrackScene,resolveTrackCollision,createLapTracker,updateLapProgress} from './track.js';
import {createCarState,stepCarPhysics,getDriveReadout} from './carPhysics.js';
import {RaceAudioEngine} from './audio.js';
import {RaceSession} from './raceSession.js';
import {DuelScreen} from './duelScreen.js';
import {loadRaceCars,updateRaceCar,chaseCamera} from './raceCar.js';

const createCar = await loadRaceCars();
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
$('track-length').textContent=`${(circuit.totalLength/1000).toFixed(2)} km · 自由计时 · 四段检查点`;

function notify(text){$('toast').textContent=text;$('toast').classList.add('visible');clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').classList.remove('visible'),3500);}
function send(msg){if(ws?.readyState===WebSocket.OPEN)ws.send(JSON.stringify(msg));}
function resetCar(resetLap=true){car=createCarState(circuit.startPose);if(resetLap)lap=createLapTracker();chase.snap=true;}
function begin(source){resetCar();if(source==='controller')race.pair(performance.now());else race.keyboard(performance.now());lastCountdown='';goUntil=0;updateMode();}
function updateMode(){
  const pairing=race.mode==='pairing';
  $('pairing').classList.toggle('hidden',!pairing);
  $('footer').classList.toggle('hidden',!pairing);
  $('race-hud').classList.toggle('hidden',pairing);
  $('pair-toggle').style.display=pairing?'none':'inline-block';
  $('input-source').textContent=race.source==='controller'?'手机体感操控':'键盘操控';
  document.body.classList.toggle('driving',!pairing);
}
function setConnection(text,online=false){$('connection').innerHTML=`<i></i><span></span>`;$('connection').lastElementChild.textContent=text;$('connection').classList.toggle('online',online);}
function disconnected(message){connected=false;race.disconnect();keys.clear();$('countdown').textContent='';lastCountdown='';goUntil=0;setConnection(message);$('latency').textContent='— ms';updateMode();}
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
    if(msg.type==='action'&&msg.action==='reset_car'){resetCar();notify('赛车已回到起点');}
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
$('keyboard').onclick=()=>{if(duel.race)return;audio.ensureContext();if(connected){notify('手机已连接，请使用手机操控');return;}begin('keyboard');setConnection('键盘试驾中',true);};
$('reset').onclick=()=>{if(duel.race)return;audio.ensureContext();resetCar();notify('赛车已回到起点');};
$('mute').onclick=()=>{const muted=audio.toggleMute();$('mute').textContent=`音效：${muted?'关':'开'}`;$('mute').setAttribute('aria-pressed',String(muted));};
$('refresh-network').onclick=refreshNetworks;
$('pair-toggle').onclick=()=>{if(connected){notify('请在手机上点击「断开重扫」');return;}race.disconnect();updateMode();setConnection('等待手机接入');};
window.addEventListener('pointerdown',()=>audio.ensureContext(),{once:true});
window.addEventListener('keydown',event=>{
  if(duel.race){
    if(event.key==='Escape'&&!event.repeat)duel.togglePause();
    return;
  }
  if(['ArrowUp','ArrowDown','ArrowLeft','ArrowRight',' '].includes(event.key))event.preventDefault();
  keys.add(event.key.toLowerCase());if(event.key.toLowerCase()==='r'&&!event.repeat){resetCar();notify('赛车已回到起点');}audio.ensureContext();
});
window.addEventListener('keyup',event=>keys.delete(event.key.toLowerCase()));
window.addEventListener('blur',()=>keys.clear());
document.addEventListener('visibilitychange',()=>{keys.clear();if(document.hidden){duel?.race?.pause(true,performance.now());car.speed=0;race.lastControl=-Infinity;}});
window.addEventListener('pagehide',()=>ws?.close());

let renderer, scene, camera, carMesh;
const chase={target:new THREE.Vector3(),snap:true,yaw:0,offset:0,shake:0};
const sparks=Array.from({length:30},()=>({x:0,y:-10,z:0,vx:0,vy:0,vz:0,life:0}));
let sparkGeometry;
function initScene(){
  renderer=new THREE.WebGLRenderer({canvas:$('game'),antialias:true,powerPreference:'high-performance'});
  renderer.setPixelRatio(Math.min(devicePixelRatio,2));renderer.setSize(innerWidth,innerHeight);
  renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFSoftShadowMap;
  renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1.15;
  scene=new THREE.Scene();scene.background=new THREE.Color(0xa9b9ae);scene.fog=new THREE.Fog(0xa9b9ae,130,700);
  camera=new THREE.PerspectiveCamera(58,innerWidth/innerHeight,.2,1200);
  chase.camera=camera;
  scene.add(new THREE.HemisphereLight(0xe4f1e7,0x526346,2.4));
  const sun=new THREE.DirectionalLight(0xffe4b3,3.1);sun.position.set(-100,180,-120);sun.castShadow=true;sun.shadow.mapSize.set(2048,2048);sun.shadow.camera.left=-45;sun.shadow.camera.right=45;sun.shadow.camera.top=45;sun.shadow.camera.bottom=-45;sun.shadow.camera.far=450;sun.shadow.normalBias=.04;scene.add(sun,sun.target);
  populateTrackScene(scene,circuit);carMesh=createCar(1);scene.add(carMesh.root);
  // Trackside pit structures and seating give the opening straight a distinct landmark.
  const start=circuit.startPose;
  const concrete=new THREE.MeshStandardMaterial({color:0x6f7c73,roughness:.9});
  const dark=new THREE.MeshStandardMaterial({color:0x253b34,roughness:.7});
  const accent=new THREE.MeshStandardMaterial({color:0xd9ed98,roughness:.6});
  const pit=new THREE.Group();pit.position.set(start.x-23,0,start.z-32);
  for(let i=0;i<7;i++){
    const box=new THREE.Mesh(new THREE.BoxGeometry(8,4,7.2),concrete);box.position.set(0,2,i*8);box.castShadow=true;box.receiveShadow=true;pit.add(box);
    const door=new THREE.Mesh(new THREE.BoxGeometry(.1,2.6,5.7),dark);door.position.set(4.06,1.5,i*8);pit.add(door);
    const stripe=new THREE.Mesh(new THREE.BoxGeometry(.12,.24,5.9),accent);stripe.position.set(4.1,3.25,i*8);pit.add(stripe);
  }
  const roof=new THREE.Mesh(new THREE.BoxGeometry(10,.35,58),dark);roof.position.set(1,4.3,24);pit.add(roof);scene.add(pit);
  const stand=new THREE.Group();stand.position.set(start.x+26,0,start.z-25);
  for(let i=0;i<5;i++){const row=new THREE.Mesh(new THREE.BoxGeometry(2,1+i*.75,48),i%2?accent:concrete);row.position.set(i*2,(1+i*.75)/2,0);row.castShadow=true;stand.add(row);}scene.add(stand);
  // Low polygon hills are scenery geometry, fully generated offline.
  const mountainMat=new THREE.MeshStandardMaterial({color:0x5b7464,roughness:1,flatShading:true});
  for(let i=0;i<32;i++){const angle=i/32*Math.PI*2;const hill=new THREE.Mesh(new THREE.ConeGeometry(65+(i*7)%65,75+(i*17)%100,5),mountainMat);hill.position.set(130+Math.cos(angle)*580,20,Math.sin(angle)*580);hill.rotation.y=i*.7;scene.add(hill);}
  // Direction boards at the first braking zone.
  for(let i=0;i<3;i++){
    const sample=circuit.samples[Math.floor(circuit.sampleCount*(.19-i*.022))];
    const canvas=document.createElement('canvas');canvas.width=128;canvas.height=128;const ctx=canvas.getContext('2d');ctx.fillStyle='#e9ecd8';ctx.fillRect(0,0,128,128);ctx.fillStyle='#1c2c22';ctx.font='bold 52px sans-serif';ctx.textAlign='center';ctx.fillText(String((i+1)*50),64,83);
    const board=new THREE.Mesh(new THREE.PlaneGeometry(2.1,2.1),new THREE.MeshBasicMaterial({map:new THREE.CanvasTexture(canvas),side:THREE.DoubleSide}));board.position.set(sample.x-sample.rightX*11,2.4,sample.z-sample.rightZ*11);board.rotation.y=-sample.heading;scene.add(board);
  }
  // Bright sparks on contact, with a short lifetime and no external sprites.
  sparkGeometry=new THREE.BufferGeometry();sparkGeometry.setAttribute('position',new THREE.Float32BufferAttribute(new Float32Array(sparks.length*3),3));
  scene.add(new THREE.Points(sparkGeometry,new THREE.PointsMaterial({color:0xffc363,size:.17,transparent:true,opacity:.95})));
  scene.userData.sun=sun;
  window.addEventListener('resize',()=>{camera.aspect=innerWidth/innerHeight;camera.updateProjectionMatrix();renderer.setSize(innerWidth,innerHeight);});
  $('game').addEventListener('webglcontextlost',event=>{event.preventDefault();car.speed=0;showFatal('画面连接中断，请刷新页面重新进入赛道。');});
}
function showFatal(message){$('fatal').classList.remove('hidden');$('fatal').replaceChildren();const div=document.createElement('div');const p=document.createElement('p');p.textContent=message;const button=document.createElement('button');button.textContent='刷新页面';button.onclick=()=>location.reload();div.append(p,button);$('fatal').append(div);}
function fmtTime(sec){if(sec===null)return '— — : — —';const ms=Math.floor(sec*1000);return `${String(Math.floor(ms/60000)).padStart(2,'0')}:${String(Math.floor(ms/1000)%60).padStart(2,'0')}.${String(ms%1000).padStart(3,'0')}`;}
function drawMap(){
  map.clearRect(0,0,220,230);const points=circuit.samples;
  const convert=(x,z)=>[24+x*.55,125+z*.40];
  map.beginPath();points.forEach((s,i)=>{const [x,y]=convert(s.x,s.z);if(i===0)map.moveTo(x,y);else map.lineTo(x,y);});map.closePath();map.lineJoin='round';map.strokeStyle='#111c17b0';map.lineWidth=12;map.stroke();map.strokeStyle='#e3e9d3b5';map.lineWidth=4;map.stroke();
  const [sx,sy]=convert(circuit.startPose.x,circuit.startPose.z);map.fillStyle='#ddf86d';map.fillRect(sx-5,sy-2,10,4);
  const [x,y]=convert(car.x,car.z);map.save();map.translate(x,y);map.rotate(car.heading);map.beginPath();map.moveTo(0,-7);map.lineTo(4,5);map.lineTo(-4,5);map.closePath();map.fillStyle='#ddf86d';map.fill();map.restore();
}
function updateHud(input,now,{speedKmh,gear,speedRatio,rpmRatio}){
  $('speed').textContent=String(speedKmh).padStart(3,'0');$('gear').textContent=gear;
  $('speed-arc').setAttribute('stroke-dasharray',`${speedRatio*100} 100`);
  rpmBars.forEach((el,i)=>el.classList.toggle('on',i<Math.ceil(rpmRatio*rpmBars.length)));
  $('wheel').style.transform=`rotate(${car.steerCurrent*105}deg)`;$('throttle-bar').style.width=`${input.throttle*100}%`;$('brake-bar').style.width=`${input.brake*100}%`;
  $('lap').textContent=String(lap.currentLap).padStart(2,'0');$('lap-time').textContent=fmtTime(lap.currentLapSec);$('best-time').textContent=fmtTime(lap.bestLapSec);
  [...$('sectors').children].forEach((el,i)=>el.classList.toggle('passed',lap.passedCheckpoints[i]));
  if(connected&&race.mode==='racing')$('input-source').textContent=race.safeStop(now)?'控制信号中断 · 已刹车':'手机体感操控';
  drawMap();
}
function frame(now){
  const dt=Math.min(.05,(now-lastTick)/1000);lastTick=now;
  if (duel.race) {
    duel.frame(now,dt);
    requestAnimationFrame(frame);
    return;
  }
  race.tick(now);
  let input=race.input(now);
  if(race.source==='keyboard'&&race.mode==='racing')input={steer:(keys.has('d')||keys.has('arrowright')?1:0)-(keys.has('a')||keys.has('arrowleft')?1:0),throttle:keys.has('w')||keys.has('arrowup')?1:0,brake:keys.has('s')||keys.has('arrowdown')?1:0};
  const safety=race.safeStop(now)||document.hidden;
  if(safety){car=stepCarPhysics(car,{steer:0,throttle:1,brake:1},dt);if(race.mode==='countdown')car.speed=0;}
  else car=stepCarPhysics(car,input,dt);
  const projected=resolveTrackCollision(circuit,car);car=projected.car;
  if(projected.wallHit&&now-lastHit>240&&Math.abs(car.speed)>1){
    lastHit=now;audio.playWallThud(projected.wallHitIntensity);send({type:'haptic',kind:'wall_hit',intensity:projected.wallHitIntensity});
    sparks.forEach(p=>{p.x=car.x;p.y=.5;p.z=car.z;p.vx=(Math.random()-.5)*10;p.vy=2+Math.random()*5;p.vz=(Math.random()-.5)*10;p.life=.2+Math.random()*.35;});
  }
  lap=updateLapProgress(lap,projected.progressT,dt,race.mode==='racing'&&!safety);
  if(lap.justFinishedLap){audio.playLapChime(lap.isNewBest);send({type:'haptic',kind:'lap_complete',intensity:.6});notify(`${lap.isNewBest?'最佳圈速':'完成一圈'} ${fmtTime(lap.lastLapSec)}`);}
  const countdown=race.mode==='countdown'?String(Math.max(1,Math.ceil((race.startAt-now)/1000))):'';
  if(countdown&&countdown!==lastCountdown){$('countdown').textContent=countdown;$('countdown').classList.remove('pop');void $('countdown').offsetWidth;$('countdown').classList.add('pop');audio.playCountdownBeep(false);lastCountdown=countdown;}
  if(race.mode==='racing'&&lastCountdown){lastCountdown='';goUntil=now+850;$('countdown').textContent='GO!';audio.playCountdownBeep(true);}
  if(!countdown&&now>goUntil)$('countdown').textContent='';
  updateRaceCar(carMesh,car,safety ? {...input,brake:1} : input,dt,{snap:chase.snap,reduced});
  if(race.mode==='pairing'){
    orbit+=reduced?0:dt*.035;
    const angle=car.heading+2.42+Math.sin(orbit)*.22;
    const distance=Math.max(9.2,16/camera.aspect);
    camera.position.set(car.x-Math.sin(angle)*distance,3.65,car.z+Math.cos(angle)*distance);
    camera.lookAt(car.x,.93,car.z);
    camera.fov=53;
    camera.updateProjectionMatrix();
    chase.snap=false;
  }else{
    chaseCamera(chase,car,camera.aspect,dt,reduced);
  }
  const sun=scene.userData.sun;sun.position.set(car.x-100,180,car.z-120);sun.target.position.set(car.x,0,car.z);sun.target.updateMatrixWorld();
  const positions=sparkGeometry.attributes.position;
  sparks.forEach((p,i)=>{p.life-=dt;if(p.life>0){p.x+=p.vx*dt;p.y+=p.vy*dt;p.z+=p.vz*dt;p.vy-=14*dt;}positions.setXYZ(i,p.x,p.life>0?p.y:-10,p.z);});positions.needsUpdate=true;
  const drive=getDriveReadout(car.speed);
  audio.updateEngine(drive,input.throttle,race.mode==='racing'&&!document.hidden);
  if(now-uiTime>50){updateHud(input,now,drive);uiTime=now;}
  if(now-lastTelemetry>100&&connected){send({type:'telemetry',speedKmh:Math.round(car.speed*3.6),lap:lap.currentLap});lastTelemetry=now;}
  fpsFrames++;if(now-fpsTime>1000){fps=Math.round(fpsFrames*1000/(now-fpsTime));fpsTime=now;fpsFrames=0;}
  renderer.render(scene,camera);requestAnimationFrame(frame);
}
// Read-only state makes integration checks inspect actual gameplay rather than UI text alone.
Object.defineProperty(window,'apexDebug',{get:()=>duel?.race ? {
  mode:duel.race.phase,source:'duel',room,hostOnline,quality:duel.view.quality,elapsed:duel.race.elapsed,
  players:duel.race.players.map((p,i)=>({...duel.race.telemetry(i),model:duel.view.drivers[i].mesh.root.name,car:{...p.car},online:p.online})),
}:({model:carMesh?.root.name,mode:race.mode,source:race.source,connected,hostOnline,room,car:{...car},lap:{...lap},fps,controls:{...race.controls}})});
try{initScene();
  duel=new DuelScreen({renderer,scene,circuit,carMesh,createCar,audio,reduced,notify,send,setConnection,fmtTime,
    trackLabel:$('track-length').textContent,exit:()=>switchMode(false)});
  if(new URLSearchParams(location.search).get('mode')==='duel') switchMode(true);
  else {updateMode();connectHost();refreshNetworks();}
  requestAnimationFrame(frame);}catch(error){console.error(error);showFatal('无法启动 3D 画面。请使用支持 WebGL 的浏览器，并开启图形加速后重试。');}
setInterval(()=>{if(ws?.readyState===WebSocket.OPEN){if(performance.now()-lastBeat>4500){ws.close();return;}send({type:'ping',clientTs:Date.now()});}},1000);
