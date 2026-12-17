// Deterministic assisted GT car physics module (shared by Web 3D game & Node unit tests)

export const CAR_SPECS = {
  maxForwardSpeed: 70.0, // 252 km/h
  forwardGears: 6,
  maxReverseSpeed: -12.5, // -45 km/h
  accelForce: 10.6, // m/s^2
  brakeForce: 17.8, // m/s^2
  reverseAccel: 7.4, // m/s^2
  coastDragLinear: 1.15, // m/s^2 base rolling resistance
  aeroDragQuad: 0.0015, // v^2 air resistance
  reverseDelaySec: 0.30, // hold brake at 0 speed for 0.3s before reversing
  maxSteerRad: 0.56, // ~32 deg visual wheel turn
  turnRateBase: 2.8, // rad/s peak yaw responsiveness
  steerLerpRate: 22.0, // steering smoothing
  steerSpeedDamping: 0.016, // steering attenuation per m/s
};

// Simulated shifts for the dashboard and engine sound. Acceleration stays continuous.
export function getDriveReadout(speed) {
  const absSpeed = Math.abs(speed);
  const speedKmh = Math.round(absSpeed * 3.6);
  const speedRatio = Math.min(1, absSpeed / CAR_SPECS.maxForwardSpeed);
  if (speed < -0.1) {
    return { speedKmh, speedRatio, gear: 'R', rpmRatio: speed / CAR_SPECS.maxReverseSpeed };
  }
  if (!speedKmh) return { speedKmh, speedRatio, gear: 'N', rpmRatio: 0 };

  const gearPosition = speedRatio * CAR_SPECS.forwardGears;
  // At the speed limit the last gear stays at full revs.
  const index = Math.min(Math.floor(gearPosition), CAR_SPECS.forwardGears - 1);
  return { speedKmh, speedRatio, gear: String(index + 1), rpmRatio: gearPosition - index };
}

export function createCarState(overrides = {}) {
  return {
    x: 0,
    y: 0,
    grade: 0,
    bank: 0,
    offset: 0,
    line: 0,
    trackHeading: 0,
    progressT: 0,
    surface: 'asphalt',
    grip: 1,
    slip: 0,
    lateralG: 0,
    accel: 0,
    z: 0,
    heading: 0, // radians; 0 = -Z forward, positive = turn right (+X / clockwise in top view)
    speed: 0,
    lateralSpeed: 0, // m/s
    steerCurrent: 0, // smoothed [-1, 1]
    bodyRoll: 0, // radians visual roll
    wheelSpin: 0, // radians wheel rotation
    brakeHoldZeroTimer: 0, // seconds held at speed == 0
    inReverse: false,
    ...overrides,
  };
}

export function stepCarPhysics(prevState, input, dt, wetness = 1) {
  const clampedDt = Math.min(Math.max(dt, 0), 0.05);
  const targetSteer = Math.max(-1, Math.min(1, Number(input.steer) || 0));
  const rawThrottle = Number(input.throttle) > 0 ? 1 : 0;
  const brake = Number(input.brake) > 0 ? 1 : 0;
  // Rule: simultaneous left+right thumb press -> brake overrides throttle
  const throttle = brake > 0 ? 0 : rawThrottle;

  const state = { ...prevState };

  // Smooth steering response
  const steerBlend = 1 - Math.exp(-CAR_SPECS.steerLerpRate * clampedDt);
  state.steerCurrent += (targetSteer - state.steerCurrent) * steerBlend;

  let speed = state.speed;

  // A line swept by tyres dries first. On loose surfaces rolling resistance
  // increases with speed, while steering and brakes share the same grip budget.
  const loose = state.surface === 'grass' || state.surface === 'gravel';
  const kerb = state.surface === 'kerb';
  const onLine = Math.max(0, 1 - Math.abs(state.offset - state.line) / 3);
  const water = Math.max(0, Math.min(1, wetness));
  const grip = loose ? (state.surface === 'grass' ? .55 - .19 * water : .54)
    : kerb ? .88 - .24 * water : 1 - water * (.21 - .06 * onLine);
  state.grip = grip;
  const error = state.heading - state.trackHeading;
  const slope = state.grade * Math.cos(error) + state.bank * Math.sin(error);
  const brakeForce = CAR_SPECS.brakeForce * grip;
  if (brake > 0) {
    if (rawThrottle) {
      state.inReverse = false;
      state.brakeHoldZeroTimer = 0;
      speed = Math.sign(speed) * Math.max(0, Math.abs(speed) - brakeForce * clampedDt);
    } else if (speed > 0.05) {
      // Braking while moving forward
      state.inReverse = false;
      state.brakeHoldZeroTimer = 0;
      speed = Math.max(0, speed - brakeForce * clampedDt);
    } else if (speed < -0.05 && !state.inReverse) {
      speed = Math.min(0, speed + brakeForce * clampedDt);
      state.brakeHoldZeroTimer = 0;
    } else if (!state.inReverse && speed >= -0.05) {
      // Stopped: count 0.3s hold timer before engaging reverse
      speed = 0;
      state.brakeHoldZeroTimer += clampedDt;
      if (state.brakeHoldZeroTimer >= CAR_SPECS.reverseDelaySec) {
        state.inReverse = true;
      }
    }

    if (state.inReverse) {
      speed = Math.max(
        CAR_SPECS.maxReverseSpeed,
        speed - CAR_SPECS.reverseAccel * grip * clampedDt
      );
    }
  } else if (throttle > 0) {
    state.brakeHoldZeroTimer = 0;
    state.inReverse = false;
    if (speed < 0) {
      // Braking out of reverse quickly into forward drive
      speed = Math.min(CAR_SPECS.maxForwardSpeed, speed + brakeForce * clampedDt);
    } else {
      // Progressive power curve (snappy launch, realistic top-end taper)
      const speedRatio = Math.min(1, speed / CAR_SPECS.maxForwardSpeed);
      const effectiveAccel = CAR_SPECS.accelForce * grip * (1 - 0.84 * speedRatio * speedRatio);
      speed = Math.min(CAR_SPECS.maxForwardSpeed, speed + effectiveAccel * clampedDt);
    }
  } else {
    // Neither pedal pressed: natural coasting deceleration
    state.inReverse = false;
    state.brakeHoldZeroTimer = 0;
    if (Math.abs(speed) < 0.08) {
      speed = 0;
      state.inReverse = false;
    } else {
      const sign = Math.sign(speed);
      const drag = CAR_SPECS.coastDragLinear + CAR_SPECS.aeroDragQuad * speed * speed;
      const nextMag = Math.max(0, Math.abs(speed) - drag * clampedDt);
      speed = sign * nextMag;
      if (speed === 0) state.inReverse = false;
    }
  }

  if (speed !== 0) {
    const drag = loose ? Math.min(19, Math.abs(speed) * (state.surface === 'gravel' ? .54 : .36)) : kerb ? 1.8 : 0;
    const sign = Math.sign(speed);
    speed = sign * Math.max(0, Math.abs(speed) - (drag + sign * 9.81 * slope) * clampedDt);
    speed = Math.max(CAR_SPECS.maxReverseSpeed, Math.min(CAR_SPECS.maxForwardSpeed, speed));
  }
  state.speed = speed;
  state.accel = clampedDt ? (speed - prevState.speed) / clampedDt : 0;

  // Steering assist reduces lock with speed. Lateral acceleration saturates as
  // the tyres run out of grip. Braking at full lock pushes the nose wide.
  const v = Math.abs(speed);
  const damping = 1 / (1 + v * CAR_SPECS.steerSpeedDamping);
  const request = state.steerCurrent * CAR_SPECS.turnRateBase * Math.min(1, v / 13) * damping;
  const crossSlope = state.bank * Math.cos(error) - state.grade * Math.sin(error);
  const load = grip * (21 + .0028 * v * v) * (brake ? .83 : 1);
  const maxYaw = Math.max(0, load - Math.sign(request) * 9.81 * crossSlope) / Math.max(v, 1);
  const yawRate = Math.sign(speed * request) * Math.min(maxYaw, Math.abs(request));
  const slip = Math.min(1, Math.max(0, Math.abs(request) * v / load - .85));
  state.slip += (slip - state.slip) * Math.min(1, 10 * clampedDt);
  const travel = speed * clampedDt / Math.sqrt(1 + slope * slope);
  const midHeading = state.heading + yawRate * clampedDt * .5;
  state.heading += yawRate * clampedDt;
  state.x += Math.sin(midHeading) * travel;
  state.z -= Math.cos(midHeading) * travel;

  // Sideways momentum from a strike decays under tyre grip, independently of the throttle.
  if (state.lateralSpeed) {
    const lateral=state.lateralSpeed;
    state.lateralSpeed=Math.sign(lateral)*Math.max(0,Math.abs(lateral)-grip*17*clampedDt);
    const slide=(state.lateralSpeed+lateral)*.5*clampedDt;
    state.x+=Math.cos(midHeading)*slide;
    state.z+=Math.sin(midHeading)*slide;
  }
  state.lateralG = yawRate * speed / 9.81;
  const targetRoll = Math.max(-.09, Math.min(.09, state.lateralG * .032));
  state.bodyRoll += (targetRoll - state.bodyRoll) * Math.min(1, 10 * clampedDt);
  state.wheelSpin += (speed / 0.34) * clampedDt;
  return state;
}
