import test from 'node:test';
import {createCarState,stepCarPhysics} from '../public/js/carPhysics.js';
import assert from 'node:assert/strict';
import {
  createCircuitData,
  surfaceAt,
  resolveTrackCollision,
  createLapTracker,
  updateLapProgress,
} from '../public/js/track.js';

test('createCircuitData builds a closed circuit and places start pose aligned with opening straight', () => {
  const circuit = createCircuitData();
  assert.ok(circuit.samples.length >= 400);
  assert.ok(circuit.totalLength > 3800 && circuit.totalLength < 4500);
  assert.equal(circuit.corners.length,16);
  assert.deepEqual(circuit.startPose,{x:0,y:0,z:0,heading:0});
  const altitudes=circuit.samples.map(s=>s.y);
  assert.ok(Math.abs(Math.max(...altitudes)-Math.min(...altitudes)-65)<.1);
  for (const z of [-360,-200,0,240]) {
    const at=surfaceAt(circuit,3,z);
    assert.ok(Math.abs(at.y)+Math.abs(at.grade)+Math.abs(at.bank)+Math.abs(at.heading)<1e-8);
    assert.equal(at.offset,3);
  }

  const start = circuit.startPose;
  // Move 10 meters forward from startPose along carPhysics forward convention (sin(h), -cos(h))
  const probe = {
    x: start.x + Math.sin(start.heading) * 10,
    z: start.z - Math.cos(start.heading) * 10,
    heading: start.heading,
    speed: 20,
  };
  const check = resolveTrackCollision(circuit, probe);
  assert.equal(check.wallHit, false);
  assert.ok(Math.abs(check.lateralOffset) < 2.5, `expected near centerline, got ${check.lateralOffset}`);
});

test('resolveTrackCollision clamps car inside guardrails and emits wallHit intensity', () => {
  const circuit = createCircuitData();
  const start = circuit.startPose;
  // Push car 18m sideways perpendicular to heading (well beyond 14m pit wall)
  const rightNormalX = Math.cos(start.heading);
  const rightNormalZ = Math.sin(start.heading);

  const offTrackCar = {
    x: start.x + rightNormalX * 18,
    z: start.z + rightNormalZ * 18,
    heading: start.heading + 0.4,
    speed: 35,
  };

  const resolved = resolveTrackCollision(circuit, offTrackCar);
  assert.equal(resolved.wallHit, true);
  assert.ok(resolved.wallHitIntensity > 0.15);
  assert.ok(Math.abs(resolved.lateralOffset) <= circuit.drivableHalfWidth + 0.05);
  assert.ok(resolved.car.speed < 35);
});

test('updateLapProgress requires sequential checkpoints before counting a valid lap', () => {
  let tracker = createLapTracker();

  // Reverse across finish line without checkpoints -> must NOT count lap
  tracker = updateLapProgress(tracker, 0.98, 0.5, true);
  tracker = updateLapProgress(tracker, 0.02, 0.5, true);
  assert.equal(tracker.completedLaps, 0);

  // Full forward lap hitting all sectors
  tracker = createLapTracker();
  const steps = [0.02, 0.15, 0.28, 0.52, 0.76, 0.93, 0.02];
  let lapCompletedEvent = false;
  for (const t of steps) {
    const res = updateLapProgress(tracker, t, 5.0, true);
    tracker = res;
    if (res.justFinishedLap) lapCompletedEvent = true;
  }
  assert.equal(lapCompletedEvent, true);
  assert.equal(tracker.completedLaps, 1);
  assert.ok(tracker.bestLapSec > 20);
});

test('entering checkpoint bands in reverse does not unlock checkpoints', () => {
  let tracker = createLapTracker();
  for (const t of [0.35,0.25,0.18,0.60,0.50,0.42,0.85,0.75,0.68,0.99,0.94,0.88,0.02]) {
    tracker = updateLapProgress(tracker,t,1,true);
  }
  assert.equal(tracker.completedLaps,0);
});


test('the car can drive the full circuit and record a valid lap without wall contacts',()=>{
  const circuit=createCircuitData();
  let car=createCarState(circuit.startPose),lap=createLapTracker(),hits=0;
  for(let i=0;i<60*120;i++){
    const nearest=resolveTrackCollision(circuit,car).nearestSample;
    const target=circuit.samples[(nearest.index+11)%circuit.sampleCount];
    const angle=Math.atan2(target.x-car.x,-(target.z-car.z))-car.heading;
    const error=Math.atan2(Math.sin(angle),Math.cos(angle));
    // Plan speed from apex radius, allowing 11 m/s² on wet braking approaches.
    let speed=70;
    for(const {start,end,radius} of circuit.corners){
      if(nearest.m>end)continue;
      speed=Math.min(speed,Math.sqrt(16*radius+22*Math.max(0,start-nearest.m-15)));
    }
    car=stepCarPhysics(car,{steer:Math.max(-1,Math.min(1,error*1.8)),
      throttle:car.speed<speed?1:0,brake:car.speed>speed+.5?1:0},1/60);
    const projection=resolveTrackCollision(circuit,car);car=projection.car;
    if(projection.wallHit)hits++;
    lap=updateLapProgress(lap,projection.progressT,1/60,true,projection.invalid);
    if(lap.justFinishedLap)break;
  }
  assert.equal(lap.completedLaps,1);
  assert.equal(hits,0);
  assert.ok(lap.lastLapSec>90 && lap.lastLapSec<120);
  assert.equal(lap.lastLapInvalid,false);
  assert.ok(lap.lastSectors.every(t=>t>20));
  assert.ok(Math.abs(lap.lastSectors.reduce((a,b)=>a+b)-lap.lastLapSec)<1e-6);
});

test('bank and road material follow the mesh inside and beyond the rails',()=>{
  const circuit=createCircuitData();
  for (const corner of circuit.corners) {
    const s=circuit.samples[Math.round(corner.t*circuit.sampleCount)];
    assert.ok(corner.sign*s.bank<0);
    for(const d of [0,8.6,14,-14,25]){
      const offset=d*corner.sign;
      const at=surfaceAt(circuit,s.x+s.rightX*offset,s.z+s.rightZ*offset);
      assert.ok(Math.abs(at.offset-offset)<1e-5);
      assert.ok(Math.abs(at.y-s.y-s.bank*offset)<1e-5);
      assert.equal(at.surface,d===0?'asphalt':d<0?'gravel':d<9?'kerb':'grass');
    }
  }
});

test('an off-track excursion invalidates a record but preserves race laps and splits',()=>{
  let lap=createLapTracker();
  for(const t of [.25,.5,.75,.95,.01]) lap=updateLapProgress(lap,t,25,true,t===.5);
  assert.equal(lap.completedLaps,1);
  assert.equal(lap.lastLapInvalid,true);
  assert.equal(lap.bestLapSec,null);
  assert.deepEqual(lap.bestSectors,[null,null,null]);
  assert.ok(lap.lastSectors.every(t=>t>0));
  assert.equal(lap.invalid,false);
  assert.equal(lap.sector,1);
});
