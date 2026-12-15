// Pure arcade racing car physics module (shared by Web 3D game & Node unit tests)

export const CAR_SPECS = {
  maxForwardSpeed: 70.0, // 252 km/h
  forwardGears: 6,
  maxReverseSpeed: -12.5, // -45 km/h
  accelForce: 26.0, // m/s^2
  brakeForce: 42.0, // m/s^2
  reverseAccel: 14.0, // m/s^2
  coastDragLinear: 3.4, // m/s^2 base rolling resistance
  aeroDragQuad: 0.0068, // v^2 air resistance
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
    z: 0,
    heading: 0, // radians; 0 = +Z forward, positive = turn right (+X / clockwise in top view)
    speed: 0, // m/s
    steerCurrent: 0, // smoothed [-1, 1]
    bodyRoll: 0, // radians visual roll
    wheelSpin: 0, // radians wheel rotation
    brakeHoldZeroTimer: 0, // seconds held at speed == 0
    inReverse: false,
    ...overrides,
  };
}

export function stepCarPhysics(prevState, input, dt) {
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

  if (brake > 0) {
    if (rawThrottle) {
      state.inReverse = false;
      state.brakeHoldZeroTimer = 0;
      speed = Math.sign(speed) * Math.max(0, Math.abs(speed) - CAR_SPECS.brakeForce * clampedDt);
    } else if (speed > 0.05) {
      // Braking while moving forward
      state.inReverse = false;
      state.brakeHoldZeroTimer = 0;
      speed = Math.max(0, speed - CAR_SPECS.brakeForce * clampedDt);
    } else if (speed < -0.05 && !state.inReverse) {
      speed = Math.min(0, speed + CAR_SPECS.brakeForce * clampedDt);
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
        speed - CAR_SPECS.reverseAccel * clampedDt
      );
    }
  } else if (throttle > 0) {
    state.brakeHoldZeroTimer = 0;
    state.inReverse = false;
    if (speed < 0) {
      // Braking out of reverse quickly into forward drive
      speed = Math.min(CAR_SPECS.maxForwardSpeed, speed + CAR_SPECS.brakeForce * clampedDt);
    } else {
      // Progressive power curve (snappy launch, realistic top-end taper)
      const speedRatio = Math.min(1, speed / CAR_SPECS.maxForwardSpeed);
      const effectiveAccel = CAR_SPECS.accelForce * (1 - 0.55 * speedRatio * speedRatio);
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

  state.speed = speed;

  // Ackermann-like arcade yaw rate: zero turn when parked, crisp at medium speed, stable at high speed
  const absSpeed = Math.abs(speed);
  const lowSpeedFactor = Math.min(1, absSpeed / 4.5);
  const highSpeedDamping = 1 / (1 + absSpeed * CAR_SPECS.steerSpeedDamping);
  const directionSign = speed >= 0 ? 1 : -1;
  const yawRate =
    state.steerCurrent *
    CAR_SPECS.turnRateBase *
    lowSpeedFactor *
    highSpeedDamping *
    directionSign;

  state.heading += yawRate * clampedDt;

  // Forward is -Z at heading=0; positive heading turns toward +X (right).
  const forwardX = Math.sin(state.heading);
  const forwardZ = -Math.cos(state.heading);

  state.x += forwardX * speed * clampedDt;
  state.z += forwardZ * speed * clampedDt;

  // Visual telemetry: body roll leans slightly outward on turns, wheels spin with distance
  const lateralG = yawRate * speed;
  const targetRoll = Math.max(-0.11, Math.min(0.11, lateralG * 0.0042));
  state.bodyRoll += (targetRoll - state.bodyRoll) * Math.min(1, 10 * clampedDt);
  state.wheelSpin += (speed / 0.34) * clampedDt;

  return state;
}
