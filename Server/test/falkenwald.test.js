import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PerspectiveCamera,Vector3} from 'three';
import {createCircuitData,createLapTracker,updateLapProgress} from '../public/js/track.js';
import {Timing} from '../public/js/timing.js';
import {mapPoint,showCircuit} from '../public/js/lobby.js';

const circuit=createCircuitData();

test('both lobby maps fit every station and all seven dolly shots have finite independent lenses',()=>{
  for(const s of circuit.samples){
    const [x,y]=mapPoint(circuit,s.x,s.z);
    assert.ok(x>=17 && x<=203 && y>=22 && y<=208);
  }
  for(const duel of [false,true]){
    const camera=new PerspectiveCamera(50,16/9,.12,5200);
    const shots=new Set();
    for(let view=0;view<7;view++){
      showCircuit(camera,circuit,13*view,duel);
      assert.ok(camera.position.toArray().every(Number.isFinite));
      assert.ok(camera.getWorldDirection(new Vector3()).length()>.999);
      assert.ok(camera.fov>=30&&camera.fov<=65);
      shots.add(camera.position.toArray().join(','));
    }
    assert.equal(shots.size,7);
  }
});

test('sector records survive reload, invalid runs do not overwrite a clean lap or its trace',t=>{
  const storage=new Map();
  const previous=Object.getOwnPropertyDescriptor(globalThis,'localStorage');
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{
    getItem:key=>storage.get(key),setItem:(key,value)=>storage.set(key,value)
  }});
  t.after(()=>{
    if(previous) Object.defineProperty(globalThis,'localStorage',previous);
    else delete globalThis.localStorage;
  });
  const session=new Timing();
  let lap=session.restart(createLapTracker());
  function run(seconds,dirty=false){
    for(let i=1;i<=1024;i++){
      lap=updateLapProgress(lap,(i%1024)/1024,seconds/1024,true,dirty&&i===160);
      session.record(lap);
    }
    assert.ok(lap.justFinishedLap);
  }
  run(120);
  assert.ok(session.keep);
  const clean=session.recorded;
  assert.deepEqual(clean.sectors,[40,40,40]);
  assert.equal(clean.trace[256],60);
  run(96,true);
  assert.equal(session.keep,false);
  assert.equal(session.history[1].invalid,true);
  assert.deepEqual(session.recorded,clean);
  run(128);
  assert.equal(session.keep,false);
  assert.deepEqual(session.recorded,clean);
  const next=new Timing().restart(createLapTracker());
  assert.equal(next.bestLapSec,120);
  assert.deepEqual(next.bestSectors,[40,40,40]);
  storage.set(storage.keys().next().value,'{"time":18}');
  assert.equal(new Timing().recorded,null);
});
