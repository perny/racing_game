// Visual QA. Stage stationary cars on the same road mesh and use production cameras.
// Script injection is confined to this Playwright run. The game exposes no warp command.
import {join} from 'node:path';
import QRCode from 'qrcode';
import {mkdir} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {createRacingServer} from '../src/server.js';

const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const folder=process.env.CAPTURE_DIR||'test-results';
await mkdir(folder,{recursive:true});
const app=await createRacingServer({host:'127.0.0.1',port:0});
const issues=[];
let browser;
try {
  browser=await chromium.launch({executablePath:process.env.CHROME_PATH,
    args:process.platform==='darwin'?['--use-angle=metal','--no-proxy-server']:[]});
  const page=await browser.newPage({viewport:{width:2560,height:1440}});
  page.on('pageerror',e=>issues.push(e.message));
  page.on('console',msg=>{if(msg.type()==='error')issues.push(msg.text().slice(0,900));});
  await page.addInitScript(()=>localStorage.setItem('apex-detail','3'));
  // Do not include a developer's LAN address or session in public documentation.
  const address='192.0.2.10';
  const qrDataUrl=await QRCode.toDataURL('ws://'+address+':3000/ws?role=controller&room=sample',{margin:1,width:320});
  await page.route('**/api/network-info*',route=>route.fulfill({json:{endpoints:[{address,qrDataUrl}]}}));
  await page.route('**/js/main.js',async route=>{
    const response=await route.fetch();
    const body=(await response.text()).replace('function frame(now){',`function frame(now){
      if(window.staging){
        requestAnimationFrame(frame);
        const [station,mode]=window.staging;
        const s=circuit.samples[Math.round(station*circuit.sampleCount/circuit.totalLength)];
        car=createCarState(s);
        Object.assign(car,{x:s.x,z:s.z,heading:s.heading});
        chase.snap=true;
        scene.userData.weather(18,quality);
        updateRaceCar(carMesh,car,{},0,{snap:true,circuit});
        if(Array.isArray(mode)){
          camera.position.set(...mode.slice(0,3));
          camera.lookAt(...mode.slice(3,6));
          camera.fov=mode[6];camera.updateProjectionMatrix();
        }else if(typeof mode==='number')showCircuit(camera,circuit,5,false,mode);
        else {chase.mode=mode;chaseCamera(chase,car,camera.aspect,0,true);}
        valley.before(camera,carMesh.root.position);
        if(typeof mode!=='string')renderer.render(scene,camera);
        else renderDriver(renderer,scene,chase);
        return;
      }`);
    await route.fulfill({response,body});
  });
  await page.goto('http://127.0.0.1:'+app.port+'/');
  await page.waitForFunction(()=>window.apexDebug?.hostOnline);
  await page.waitForTimeout(2400);
  await page.setViewportSize({width:1600,height:900});
  await page.screenshot({path:join(folder,'ring-lobby.jpg'),quality:95});
  await page.setViewportSize({width:2560,height:1440});
  await page.addStyleTag({content:'body>*:not(#game){display:none!important}'});
  for(const [name,m,mode] of [
    ['pit',0,0],['garage',0,1],['aerial',0,2],['valley',0,3],['grid',0,4],['front',0,5],['pavilion',0,6],
    ['cockpit',30,'cockpit'],['turn-one',390,'close'],['ridgeline',1450,'far'],['descent',1910,'hood'],
    ['forest',3120,'tv'],['final',3960,'close'],
    ['glazing',0,[-7,7.4,45,-28,8.5,23,32]],
    ['crew',0,[-19,1.47,-2,-23.4,1,-.1,28]],
    ['marshal',0,[-12,1.61,-16.25,-15.67,1.06,-18,31]],
    ['stands',0,[17,5.5,0,26,5,1,36]]
  ]){
    await page.evaluate(v=>{window.staging=v;},[m,mode]);
    await page.waitForTimeout(450);
    const fps=await page.evaluate(async()=>{
      const t=performance.now();
      for(let i=0;i<60;i++)await new Promise(requestAnimationFrame);
      return (60000/(performance.now()-t)).toFixed(1);
    });
    console.log(name,mode,fps);
    await page.screenshot({path:join(folder,'ring-'+name+'.jpg'),quality:94});
  }
  // Keep the same glass in frame when switching from the stand atlas to
  // the planar reflection and transmission, then back to the fallback.
  await page.evaluate(()=>{window.staging=[0,[-7,7.4,45,-28,8.5,23,32]];});
  for(const [q,label] of [[0,'low'],[1,'medium'],[2,'high'],[3,'ultra'],[0,'low']]){
    await page.evaluate(q=>{
      const select=document.querySelector('#quality');
      select.value=String(q);
      select.dispatchEvent(new Event('change'));
    },q);
    await page.waitForTimeout(300);
    assert.equal(await page.evaluate(()=>window.apexDebug.quality),label);
    await page.screenshot({path:join(folder,'glass-'+label+'.jpg'),quality:92});
  }
  assert.deepEqual(issues,[]);
}finally{
  await browser?.close();
  await app.close();
}
