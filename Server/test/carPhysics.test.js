import test from 'node:test';
import assert from 'node:assert/strict';
import { createCarState, getDriveReadout, stepCarPhysics } from '../public/js/carPhysics.js';

test('carPhysics accelerates when throttle=1 and coasts down smoothly when released', () => {
  let state = createCarState();
  for (let i = 0; i < 60; i++) {
    state = stepCarPhysics(state, { steer: 0, throttle: 1, brake: 0 }, 1 / 60);
  }
  const speedAfterAccel = state.speed;
  assert.ok(speedAfterAccel > 8 && speedAfterAccel < 10, `expected wet launch 8-10 m/s, got ${speedAfterAccel}`);

  // Release both thumbs -> natural coasting deceleration
  for (let i = 0; i < 60; i++) {
    state = stepCarPhysics(state, { steer: 0, throttle: 0, brake: 0 }, 1 / 60);
  }
  assert.ok(state.speed < speedAfterAccel && state.speed > 0);
});

test('carPhysics prioritizes brake when both throttle=1 and brake=1 are pressed simultaneously', () => {
  let state = createCarState();
  state.speed = 30;
  for (let i = 0; i < 30; i++) {
    state = stepCarPhysics(state, { steer: 0, throttle: 1, brake: 1 }, 1 / 60);
  }
  assert.ok(state.speed < 23, `expected strong braking when both pressed, got ${state.speed}`);
});

test('carPhysics holds at 0 speed for 0.3s while braking, then engages reverse gear automatically', () => {
  let state = createCarState();
  state.speed = 18;

  // Brake to stop (18 m/s on wet asphalt at 15.13 m/s² takes ~1.19s = 72 frames)
  for (let i = 0; i < 72; i++) {
    state = stepCarPhysics(state, { steer: 0, throttle: 0, brake: 1 }, 1 / 60);
  }
  assert.equal(state.speed, 0);

  // Hold brake at 0 speed for 0.20s (< 0.30s threshold) -> still stationary
  for (let i = 0; i < 12; i++) {
    state = stepCarPhysics(state, { steer: 0, throttle: 0, brake: 1 }, 1 / 60);
  }
  assert.equal(state.speed, 0);

  // Hold brake for another 0.25s (total > 0.30s) -> reverses (negative speed)
  for (let i = 0; i < 15; i++) {
    state = stepCarPhysics(state, { steer: 0, throttle: 0, brake: 1 }, 1 / 60);
  }
  assert.ok(state.speed < -1.0, `expected reverse speed < -1.0, got ${state.speed}`);
});

test('reverse stays within 45 km/h and releasing brake disengages reverse gear', () => {
  let state = createCarState();
  for (let i = 0; i < 600; i++) state = stepCarPhysics(state, {brake:1}, 1/60);
  assert.ok(state.speed >= -12.5);
  state = stepCarPhysics(state, {}, 1/60);
  assert.equal(state.inReverse, false);
  assert.ok(state.speed < 0, 'release should coast, not snap speed to zero');
});

test('holding both pedals at rest keeps brakes engaged without reversing', () => {
  let state = createCarState();
  for (let i = 0; i < 120; i++) state = stepCarPhysics(state, {throttle:1,brake:1}, 1/60);
  assert.equal(state.speed, 0);
});

test('full throttle reaches and holds 252 km/h', () => {
  let state = createCarState();
  for (let i = 0; i < 900; i++) state = stepCarPhysics(state, { throttle: 1 }, 1 / 60);
  assert.equal(state.speed * 3.6, 252);
  assert.equal(stepCarPhysics(state, { throttle: 1 }, 0.05).speed, state.speed);
});

test('simulated shifts reset revs until sixth gear holds full revs at top speed', () => {
  assert.equal(getDriveReadout(0).gear, 'N');
  assert.equal(getDriveReadout(-12.5).gear, 'R');
  for (let gear = 1; gear < 6; gear++) {
    const shiftSpeed = gear * 42 / 3.6;
    const before = getDriveReadout(shiftSpeed - 0.1);
    const after = getDriveReadout(shiftSpeed);
    assert.equal(before.gear, String(gear));
    assert.equal(after.gear, String(gear + 1));
    assert.ok(before.rpmRatio > 0.99 && after.rpmRatio < 0.01);
  }
  assert.deepEqual(getDriveReadout(70), { speedKmh: 252, speedRatio: 1, gear: '6', rpmRatio: 1 });
});

test('at 252 km/h a steady 10 degree phone tilt turns the car about 20 degrees per second', () => {
  const steer = 9 / 34;
  let car = createCarState({ speed: 70, steerCurrent: steer });
  for (let i = 0; i < 60; i++) car = stepCarPhysics(car, { steer, throttle: 1 }, 1 / 60);
  const degrees = car.heading * 180 / Math.PI;
  assert.ok(Math.abs(degrees - 20) < 0.1, `turned ${degrees} degrees`);
});

test('steering reaches about 89% in 100 ms and eases back when released', () => {
  let car = createCarState({ speed: 70 });
  for (let i = 0; i < 6; i++) car = stepCarPhysics(car, { steer: 1, throttle: 1 }, 1 / 60);
  assert.ok(Math.abs(car.steerCurrent - 0.89) < 0.01);
  for (let i = 0; i < 6; i++) car = stepCarPhysics(car, { steer: 0, throttle: 1 }, 1 / 60);
  assert.ok(car.steerCurrent > 0 && car.steerCurrent < 0.1);
});

test('positive steering turns right and reverse turns oppositely', () => {
  const right = stepCarPhysics(createCarState({speed:15}), {steer:1,throttle:1}, 0.05);
  const reverse = stepCarPhysics(createCarState({speed:-5,inReverse:true}), {steer:1,brake:1}, 0.05);
  assert.ok(right.heading > 0 && right.x > 0);
  assert.ok(reverse.heading < 0);
});

test('brake stops a coasting reverse car before selecting reverse again', () => {
  const state=createCarState({speed:-8,inReverse:false});
  const braking=stepCarPhysics(state,{brake:1},.05);
  assert.ok(braking.speed > -8, 'brake must slow reverse coasting rather than leave its speed unchanged');
});

test('wetness, bank, gradient and run-off change forces consistently', () => {
  const drive = (overrides,wetness=1) => stepCarPhysics(
    createCarState({speed:40,steerCurrent:1,...overrides}),{throttle:1,steer:1},.01,wetness
  );
  const wet=drive({}), dry=drive({},.4), kerb=drive({surface:'kerb'});
  const gravel=drive({surface:'gravel'}), grass=drive({surface:'grass'});
  assert.ok(wet.accel < dry.accel && kerb.accel < wet.accel);
  assert.ok(gravel.accel < 0 && grass.accel < 0);
  assert.ok(wet.lateralG < dry.lateralG && gravel.lateralG < wet.lateralG);
  assert.ok(drive({grade:.1}).speed < wet.speed && wet.speed < drive({grade:-.1}).speed);
  assert.ok(drive({bank:-.04}).heading > drive({bank:.04}).heading);
  assert.ok(wet.slip > 0 && wet.slip <= 1);
});
