import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createCircuitData} from '../public/js/track.js';
import {createCarState} from '../public/js/carPhysics.js';
import {Duel,separateCars} from '../public/js/duel.js';

const track=createCircuitData();
const car=(x,z,speed,heading=0)=>createCarState({x,z,speed,heading});
const energy=c=>c.speed**2+(c.lateralSpeed||0)**2;
const sym=(a,b)=>{
  const c={...a},d={...b},before=energy(a)+energy(b);
  const intensity=separateCars(a,b);
  assert.equal(separateCars(d,c),intensity);
  assert.deepEqual([a,b],[c,d]);
  assert.ok(energy(a)+energy(b)<=before+1e-8);
  return intensity;
};

test('rear impact separates the full GT3 body and transfers speed to the leading car',()=>{
  const a=car(0,0,40),b=car(0,-4.6,20);
  assert.ok(sym(a,b)>0);
  assert.ok(a.z-b.z>=4.75);
  assert.ok(a.speed<b.speed && b.speed>20);
  assert.ok(Math.abs(a.speed+b.speed-60)<1e-6);
  assert.equal(separateCars(a,b),0);
});
test('oblique contact uses both vehicle orientations, mirrored results and bounded energy',()=>{
  for(const deg of [0,12,45,72,90,140,175,180]){
    const a=car(0,0,41),b=car(.18,-3.35,22,deg*Math.PI/180);
    assert.ok(sym(a,b)>0);
    const before=[a.x,a.z,b.x,b.z];
    assert.equal(separateCars(a,b),0);
    assert.deepEqual([a.x,a.z,b.x,b.z],before);
  }
});
test('overlap while separating corrects position without another impact',()=>{
  const a=car(0,0,20),b=car(0,-4.1,40);
  assert.equal(sym(a,b),0);
  assert.ok(a.z-b.z>=4.75);
  assert.deepEqual([a.speed,b.speed],[20,40]);
});
test('a glancing collision retains forward travel without repeated feedback',()=>{
  const r=new Duel(track);
  r.players[0].car=car(-1.7,-32,30,.11);
  r.players[1].car=car(1.7,-32,30,-.11);
  for(let i=0;i<100;i++)r.step();
  assert.deepEqual(r.events.filter(e=>e.type==='hit').map(e=>e.i),[0,1]);
  for(const p of r.players)assert.ok(p.car.speed>26);
  assert.ok(r.players[1].car.x-r.players[0].car.x>=2.16);
});
test('opposing top speeds cannot cross through each other in one step',()=>{
  const r=new Duel(track);
  r.players[0].car=car(0,-30,70);
  r.players[1].car=car(0,-35,70,Math.PI);
  r.step();
  assert.ok(r.players[0].car.z-r.players[1].car.z>=4.79);
  assert.equal(r.events.filter(e=>e.type==='hit').length,2);
  for(const p of r.players)assert.ok(p.car.speed<=0 && p.car.speed>=-12.5);
});
