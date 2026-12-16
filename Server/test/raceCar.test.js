import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import * as THREE from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {createCarState} from '../public/js/carPhysics.js';
import {raceCarFactory, updateRaceCar, chaseCamera} from '../public/js/raceCar.js';

const file = await readFile(new URL('../public/models/apex-gt3.glb',import.meta.url));
const {scene} = await new GLTFLoader().parseAsync(file.buffer.slice(file.byteOffset,file.byteOffset+file.byteLength),'');
const make = raceCarFactory(scene);

test('GT3 instances share geometry but have independent paint, liveries, lamps and steering', () => {
  const red = make(1), blue = make(2);
  const paint = car => car.root.getObjectByName('Paint');
  assert.equal(paint(red).geometry,paint(blue).geometry);
  assert.notEqual(paint(red).material.color.getHex(),paint(blue).material.color.getHex());
  for (const [car,id] of [[red,1],[blue,2]]) {
    assert.equal(car.wheelMeshes.length,4);
    assert.equal(car.frontPivots.length,2);
    assert.ok(car.root.getObjectByName('Livery'+id).geometry.attributes.color);
    assert.equal(car.root.getObjectByName('Livery'+(3-id)),undefined);
  }
  const state = Object.freeze(createCarState({steerCurrent:.7,speed:32,wheelSpin:2}));
  updateRaceCar(red,state,{throttle:0,brake:1},.03,{});
  assert.ok(red.brakeLightMat.emissiveIntensity>blue.brakeLightMat.emissiveIntensity);
  assert.ok(red.frontPivots.every(h=>h.rotation.y<0));
  assert.equal(blue.frontPivots[0].rotation.y,0);
  assert.ok(red.wheelMeshes.every(h=>h.rotation.x===-2));
  assert.ok(red.bodyTiltGroup.rotation.x<0);
  assert.ok(red.puffs.some(p=>p.sprite.visible));
});

test('GT3 lift-off flash expires, reset and reduced motion leave no residual effects', () => {
  const car = make(1), state = createCarState({speed:39});
  const drive = (throttle, options={}) => updateRaceCar(car,state,{throttle,brake:0},.04,options);
  drive(1);
  assert.ok(car.bodyTiltGroup.rotation.x>0);
  drive(0);
  assert.ok(car.flames.visible);
  for (let i=0; i<3; i++) drive(0);
  assert.equal(car.flames.visible,false);
  drive(1,{snap:true});
  assert.equal(car.bodyTiltGroup.rotation.x,0);
  drive(1,{reduced:true});
  drive(0,{reduced:true});
  assert.equal(car.flames.visible,false);
  assert.equal(car.blur.visible,false);
  assert.ok(car.puffs.every(p=>!p.sprite.visible));
});

test('chase camera keeps the wing in frame at speed and takes the short arc through ±π', () => {
  for (const split of [false,true]) {
    const d = {camera:new THREE.PerspectiveCamera(),target:new THREE.Vector3(),snap:true,offset:0,shake:0,yaw:0};
    const aspect = split ? 683/768 : 1440/900;
    const car = createCarState();
    const follow = () => chaseCamera(d,car,aspect,1/60,false,split ? {x:100,z:100} : null);
    for (const speed of [0,70]) {
      car.speed=speed;
      for (let i=0; i<60; i++) { car.z-=speed/60; follow(); }
      d.camera.updateMatrixWorld();
      const edge = new THREE.Vector3(1.05,1.12,car.z+2.33).project(d.camera);
      assert.ok(edge.x >= (split ? .24 : .18) && edge.x <= (split ? .30 : .22),String(edge.x));
      assert.ok(edge.y<0 && edge.y>-.7);
    }
    d.yaw=Math.PI-.02;
    car.heading=-Math.PI+.02;
    follow();
    assert.ok(d.yaw>Math.PI-.02 && d.yaw<Math.PI+.02);
  }
});
