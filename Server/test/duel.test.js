import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Duel,separateCars} from '../public/js/duel.js';
import {createCircuitData,resolveTrackCollision} from '../public/js/track.js';

const track=createCircuitData();
const gas={steer:0,throttle:1,brake:0,rttMs:12};
function drive(race,now,inputs=[gas,gas]) {
  inputs.forEach((msg,i)=>{ if (msg) race.control(i,msg,now); });
  race.update(now);
}
function start(laps=1) {
  const race=new Duel(track,laps);
  race.connected(0,0);
  drive(race,0);
  assert.equal(race.phase,'waiting');
  race.connected(1,0);
  for (let t=0;t<=3000;t+=100) drive(race,t);
  assert.equal(race.phase,'racing');
  assert.equal(race.players[0].car.speed,0);
  return race;
}

test('poor network holds grid, countdown cancels on disconnect',()=>{
  const r=new Duel(track);
  r.connected(0,0);r.connected(1,0);
  drive(r,0,[gas,{...gas,rttMs:130}]);
  assert.equal(r.phase,'waiting');
  drive(r,20);
  assert.equal(r.phase,'countdown');
  r.disconnected(1,100);
  assert.equal(r.phase,'waiting');
  r.update(30100);
  assert.deepEqual(r.events,[{type:'release',i:1}]);
});

test('350ms watchdog freezes both, rejoin preserves state, requires full countdown',()=>{
  const r=start();
  drive(r,3200);drive(r,3400);
  r.update(3751);
  assert.equal(r.phase,'reconnecting');
  const snapshot=r.players.map(p=>p.car);
  r.disconnected(0,3752);
  drive(r,3950,[null,gas]);
  r.connected(0,4000);
  for(let t=4000;t<=7000;t+=100) drive(r,t);
  assert.deepEqual(r.players.map(p=>p.car),snapshot);
  assert.equal(r.phase,'racing');
  drive(r,7100);
  assert.ok(r.players[0].car.speed>snapshot[0].speed);
});

test('disconnection, quit and double timeout award at most one point',()=>{
  const r=start();
  r.disconnected(0,3000);
  for (let t=3100;t<=33200;t+=100) drive(r,t,[null,gas]);
  assert.equal(r.winner,1);
  assert.deepEqual(r.score,[0,1]);
  const both=start();
  both.disconnected(0,3010);both.disconnected(1,3050);
  both.update(33050);
  assert.equal(both.telemetry(0).result,'void');
  const quit=start();
  quit.disconnected(1,3020,true);
  assert.equal(quit.telemetry(0).result,'win');
  assert.equal(quit.telemetry(1).result,'lose');
  const lane=quit.players[0].lane;
  quit.restart(true);
  assert.equal(quit.players[0].lane,-lane);
  assert.deepEqual(quit.score,[1,0]);
});

test('manual pause, checkpoint reset penalty, opponent keeps moving',()=>{
  const r=start(3);
  r.pause(true,3000);
  for (let t=3100;t<=4000;t+=100) drive(r,t);
  assert.equal(r.elapsed,0);
  r.pause(false,4000);
  for(let t=4100;t<=7000;t+=100) drive(r,t);
  const p=r.players[0];
  p.lap.passedCheckpoints[0]=true;
  p.lap.completedLaps=1;
  r.reset(0);
  assert.ok(Math.abs(resolveTrackCollision(track,p.car).progressT-.2)<.003);
  for(let t=7100;t<=9000;t+=100) drive(r,t);
  assert.equal(p.car.speed,0);
  assert.equal(p.lap.completedLaps,1);
  assert.ok(p.lap.invalid);
  assert.ok(Math.abs(p.lap.currentLapSec-2)<1e-6);
  assert.ok(r.players[1].car.speed>0);
  drive(r,9010);
  assert.ok(p.car.speed>0);
});

test('car contacts are symmetric under slot exchange',()=>{
  const a={x:0,z:0,heading:0,speed:40}, b={x:0,z:-3.9,heading:0,speed:20};
  const c={...a},d={...b};
  assert.ok(separateCars(a,b)>0);
  separateCars(d,c);
  assert.deepEqual([a,b],[c,d]);
  assert.ok(a.speed<40 && a.z>0);
});

function cross(offsets) {
  const r=start();
  const s=track.samples[track.startSampleIndex];
  r.players.forEach((p,i)=>{
    p.lap.lastProgressT=1-offsets[i]/track.totalLength;
    p.lap.passedCheckpoints.fill(true);
    p.car.x-=offsets[i]*s.tx;
    p.car.z-=offsets[i]*s.tz;
    p.car.speed=30;
  });
  drive(r,3010);
  return r;
}
test('sub-step timing, true tie, DNF after 30s and champion survives disconnect',()=>{
  assert.equal(cross([.15,.15]).telemetry(0).result,'tie');
  assert.equal(cross([.1,.2]).winner,0);
  assert.equal(cross([.2,.1]).winner,1);
  const r=cross([.2,3]);
  r.disconnected(0,3010);
  r.players[1].car.speed=0;
  for(let t=3020;t<=33020;t+=100) drive(r,t,[null,{...gas,throttle:0}]);
  assert.equal(r.reason,'未完赛');
  assert.equal(r.winner,0);
  const other=cross([3,.2]);
  other.disconnected(0,3010);
  assert.equal(other.winner,1);
});

test('replay deterministic fixed-step trajectory across frame rates and seats',()=>{
  const replay=new Map();
  function run(extraFrame,swap) {
    const r=start();
    if(swap) r.players.reverse();
    for(let t=3020;t<=150000 && r.phase==='racing';t+=20) {
      if(extraFrame) r.update(t-10);
      const p=r.players[swap?1:0];
      const s=resolveTrackCollision(track,p.car).nearestSample;
      const target=track.samples[(s.index+9)%track.sampleCount];
      const angle=Math.atan2(target.x-p.car.x,-(target.z-p.car.z))-p.car.heading;
      const steer=Math.max(-1,Math.min(1,Math.atan2(Math.sin(angle),Math.cos(angle))*1.8));
      if (!replay.has(t)) replay.set(t,{...gas,steer,throttle:p.car.speed<32?1:0});
      const commands=[replay.get(t),{...gas,throttle:0}];
      drive(r,t,swap?commands.reverse():commands);
      if(p.finishMs!==null) return [p.finishMs,p.car];
    }
    assert.fail('No valid lap');
  }
  const base=run(false,false);
  assert.ok(base[0]>130000 && base[0]<145000);
  assert.deepEqual(run(true,true),base);
});

test('pausing the initial countdown can resume before the first GO',()=>{
  const r=new Duel(track);
  r.connected(0,0);r.connected(1,0);
  drive(r,10);
  r.pause(true,20);
  assert.equal(r.phase,'paused');
  r.pause(false,30);
  assert.equal(r.phase,'countdown');
  assert.equal(r.startAt,3030);
});
