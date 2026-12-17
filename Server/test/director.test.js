import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import * as THREE from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {createCarState} from '../public/js/carPhysics.js';
import {createCircuitData} from '../public/js/track.js';
import {raceCarFactory,updateRaceCar,chaseCamera,cycleCamera} from '../public/js/raceCar.js';
import {Director,sampleTape} from '../public/js/director.js';
import {offsetLens} from '../public/js/photo.js';

const circuit = createCircuitData();
const kit = async name=>{
  const bytes = await readFile(new URL('../public/models/apex-'+name+'.glb',import.meta.url));
  return (await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.length),'')).scene;
};
const make = raceCarFactory(await kit('gt3'),await kit('cockpit'));
const driver = i=>({mesh:make(i),circuit,mode:'close',yaw:0,shake:0,offset:0,
  camera:new THREE.PerspectiveCamera(),target:new THREE.Vector3(),snap:true});

test('v4 cockpit pivots are local to each driver, road slopes project into the car frame',()=>{
  const a = driver(1), b = driver(2);
  const hill = circuit.samples.find(s=>Math.abs(s.bank)>.02 && Math.abs(s.grade)>.01);
  const car = createCarState({...hill,steerCurrent:.3});
  updateRaceCar(a.mesh,car,{throttle:1},.02,{circuit});
  assert.ok(a.mesh.root.getObjectByName('GT3Interior'));
  assert.ok(a.mesh.root.getObjectByName('GT3Steering').rotation.z<0);
  assert.equal(b.mesh.cabin.wheel.rotation.z,0);
  assert.equal(a.mesh.root.getObjectByName('Paint').material.envMap,null);
  assert.ok(Math.abs(a.mesh.root.position.y-hill.y)<.03);
  assert.ok(Math.abs(Math.tan(a.mesh.root.rotation.x)-hill.grade)<.002);
  assert.ok(Math.abs(Math.tan(a.mesh.root.rotation.z)-hill.bank)<.002);
  car.heading += Math.PI;
  updateRaceCar(a.mesh,car,{},.02,{circuit});
  assert.ok(Math.abs(Math.tan(a.mesh.root.rotation.x)+hill.grade)<.002);
  assert.ok(Math.abs(Math.tan(a.mesh.root.rotation.z)+hill.bank)<.002);
});

test('live cycle excludes TV and rear override restores cockpit and seat settings',()=>{
  const d = driver(1), car = createCarState();
  updateRaceCar(d.mesh,car,{},.02,{circuit});
  for (const mode of ['far','hood','cockpit']) {
    assert.equal(cycleCamera(d),mode);
    chaseCamera(d,car,.87,.02,false);
    assert.ok(d.camera.getWorldDirection(new THREE.Vector3()).z<-.9);
  }
  d.seat = {height:.03,depth:.02,fov:72};
  d.rear = true;
  chaseCamera(d,car,1.7,.02,false);
  assert.ok(d.camera.getWorldDirection(new THREE.Vector3()).z>.9);
  d.rear = false;
  chaseCamera(d,car,1.7,.02,false);
  assert.equal(d.camera.fov,72);
  assert.ok(d.camera.position.y>1.04);
  assert.equal(cycleCamera(d),'close');
  d.mode = 'tv';
  const spectator = {...circuit.samples[360],speed:48};
  chaseCamera(d,spectator,1.7,.02,false);
  assert.ok(Math.hypot(spectator.x-d.target.x,spectator.z-d.target.z)<5);
  assert.ok(Math.hypot(spectator.x-d.camera.position.x,spectator.z-d.camera.position.z)<90);
});

test('recordings freeze input, blend across heading seam, cut resets, and keep separate best and duel tapes',()=>{
  const recorder = Object.create(Director.prototype);
  recorder.reset();
  const a = {car:createCarState({heading:Math.PI-.02}),input:{throttle:1}};
  recorder.record([a],.04,58);
  a.car.x = 2;
  a.car.heading = -Math.PI+.02;
  a.input.throttle = 0;
  recorder.record([a],.04,58.04);
  recorder.finish();
  const [sample] = sampleTape(recorder.best,recorder.best[1].time/2);
  assert.equal(sample.input.throttle,1);
  assert.equal(sample.car.x,1);
  assert.ok(Math.abs(sample.car.heading-Math.PI)<1e-6);
  assert.equal(recorder.best[0].weatherStart,58);
  const b = {car:createCarState(),input:{}};
  recorder.record([a,b],.04);
  b.car.x = 58;
  recorder.record([a,b],.04);
  recorder.finish();
  assert.equal(sampleTape(recorder.duel,.03)[1].car.x,0);
  assert.equal(sampleTape(recorder.duel,1)[1].car.x,58);
  assert.equal(recorder.best[0].players.length,1);
});

test('lens sampling keeps the focal plane fixed within half a pixel and defocuses foreground',()=>{
  const cam = new THREE.PerspectiveCamera(40,16/9,.04,5200);
  const params = {focus:6,focal:85,aperture:1.8};
  cam.setFocalLength(params.focal);
  offsetLens(cam,17,24,params,3840,2160);
  cam.updateMatrixWorld();
  const sharp = new THREE.Vector3(0,0,-6).project(cam);
  const near = new THREE.Vector3(0,0,-2).project(cam);
  assert.ok(Math.abs(sharp.x)*3840<1 && Math.abs(sharp.y)*2160<1);
  assert.ok(near.length() && Math.hypot(near.x,near.y)>.005);
});
