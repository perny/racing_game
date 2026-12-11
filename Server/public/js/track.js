import * as THREE from 'three';

const CONTROL_POINTS = [
  new THREE.Vector3(0, 0, 125),
  new THREE.Vector3(0, 0, 25),
  new THREE.Vector3(0, 0, -120),
  new THREE.Vector3(55, 0, -220),
  new THREE.Vector3(165, 0, -235),
  new THREE.Vector3(255, 0, -160),
  new THREE.Vector3(228, 0, -65),
  new THREE.Vector3(282, 0, 25),
  new THREE.Vector3(245, 0, 130),
  new THREE.Vector3(165, 0, 215),
  new THREE.Vector3(65, 0, 220),
  new THREE.Vector3(8, 0, 175),
];

export function createCircuitData(sampleCount = 640) {
  const curve = new THREE.CatmullRomCurve3(CONTROL_POINTS, true, 'centripetal', 0.5);
  const totalLength = curve.getLength();
  const roadHalfWidth = 8.0;
  const curbWidth = 1.25;
  const drivableHalfWidth = 8.15; // guardrail inner face minus car half-width

  const samples = [];
  for (let i = 0; i < sampleCount; i++) {
    const t = i / sampleCount;
    const pos = curve.getPointAt(t);
    const tan = curve.getTangentAt(t).setY(0).normalize();
    // Forward = (tx, 0, tz), Right normal = (-tz, 0, tx)
    const rightX = -tan.z;
    const rightZ = tan.x;
    const heading = Math.atan2(tan.x, -tan.z);

    samples.push({
      index: i,
      t,
      x: pos.x,
      z: pos.z,
      tx: tan.x,
      tz: tan.z,
      rightX,
      rightZ,
      heading,
    });
  }

  // Sample 0 is near (0, 125); let's pick start line on the straight near t = 0.08
  const startSampleIndex = Math.floor(sampleCount * 0.08);
  const startSample = samples[startSampleIndex];

  return {
    curve,
    totalLength,
    sampleCount,
    samples,
    roadHalfWidth,
    curbWidth,
    drivableHalfWidth,
    startSampleIndex,
    startT: startSample.t,
    startPose: {
      x: startSample.x,
      z: startSample.z,
      heading: startSample.heading,
    },
  };
}

function normalizeProgress(rawT, startT) {
  let rel = rawT - startT;
  while (rel < 0) rel += 1;
  while (rel >= 1) rel -= 1;
  return rel;
}

function normalizeAngleDiff(angle) {
  let a = angle;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export function resolveTrackCollision(circuit, carState) {
  const { samples, sampleCount, drivableHalfWidth, startT } = circuit;

  let bestIdx = 0;
  let bestDistSq = Infinity;

  // Coarse search every 8 samples, then fine neighborhood search (+-10)
  for (let i = 0; i < sampleCount; i += 8) {
    const s = samples[i];
    const dx = carState.x - s.x;
    const dz = carState.z - s.z;
    const d2 = dx * dx + dz * dz;
    if (d2 < bestDistSq) {
      bestDistSq = d2;
      bestIdx = i;
    }
  }

  const centerIdx = bestIdx;
  for (let offset = -10; offset <= 10; offset++) {
    const idx = (centerIdx + offset + sampleCount) % sampleCount;
    const s = samples[idx];
    const dx = carState.x - s.x;
    const dz = carState.z - s.z;
    const d2 = dx * dx + dz * dz;
    if (d2 < bestDistSq) {
      bestDistSq = d2;
      bestIdx = idx;
    }
  }

  const nearest = samples[bestIdx];
  const dx = carState.x - nearest.x;
  const dz = carState.z - nearest.z;

  // Positive = right side of track, negative = left side of track
  let lateralOffset = dx * nearest.rightX + dz * nearest.rightZ;
  const progressT = normalizeProgress(nearest.t, startT);

  let wallHit = false;
  let wallHitIntensity = 0;
  const updatedCar = { ...carState };

  if (Math.abs(lateralOffset) > drivableHalfWidth) {
    wallHit = true;
    const penetration = Math.abs(lateralOffset) - drivableHalfWidth;
    const side = Math.sign(lateralOffset);

    // Clamp position against guardrail inner face
    lateralOffset = side * drivableHalfWidth;
    const along = dx * nearest.tx + dz * nearest.tz;
    updatedCar.x = nearest.x + nearest.tx * along + nearest.rightX * lateralOffset;
    updatedCar.z = nearest.z + nearest.tz * along + nearest.rightZ * lateralOffset;

    // Calculate impact angle between car heading and track tangent
    const headingError = normalizeAngleDiff(updatedCar.heading - nearest.heading);
    const impactSeverity = Math.min(1, (Math.abs(Math.sin(headingError)) * Math.abs(updatedCar.speed)) / 24 + penetration * 0.08);
    wallHitIntensity = Math.max(0.2, Math.min(1, impactSeverity));

    // Gently deflect heading back parallel to guardrail so car slides instead of snagging
    if ((side > 0 && headingError > 0) || (side < 0 && headingError < 0)) {
      updatedCar.heading -= headingError * 0.55;
    }

    // Scrub speed proportional to impact angle
    const scrub = 0.88 - 0.25 * Math.min(1, Math.abs(Math.sin(headingError)));
    updatedCar.speed *= scrub;
  }

  return {
    car: updatedCar,
    nearestSample: nearest,
    lateralOffset,
    progressT,
    wallHit,
    wallHitIntensity,
  };
}

export function createLapTracker() {
  return {
    currentLap: 1,
    completedLaps: 0,
    currentLapSec: 0,
    lastLapSec: null,
    bestLapSec: null,
    passedCheckpoints: [false, false, false, false],
    lastProgressT: 0,
    justFinishedLap: false,
    isNewBest: false,
  };
}

const CHECKPOINT_GATES = [0.2, 0.45, 0.7, 0.9];

export function updateLapProgress(prevTracker, progressT, dt, timerActive) {
  const tracker = {
    ...prevTracker,
    passedCheckpoints: [...prevTracker.passedCheckpoints],
    justFinishedLap: false,
    isNewBest: false,
  };

  if (timerActive) {
    tracker.currentLapSec += dt;
  }

  const delta = progressT - prevTracker.lastProgressT;
  const forward = timerActive && delta > 0 && delta <= 0.3;
  // Sequential checkpoint unlocking: gate k unlocks only if gate k-1 is already passed
  for (let k = 0; k < CHECKPOINT_GATES.length; k++) {
    const prevUnlocked = k === 0 || tracker.passedCheckpoints[k - 1];
    if (prevUnlocked && !tracker.passedCheckpoints[k]) {
      const gate = CHECKPOINT_GATES[k];
      if (forward && prevTracker.lastProgressT < gate && progressT >= gate) {
        tracker.passedCheckpoints[k] = true;
      }
    }
  }

  // Detect forward wrap across finish line (0.85..1.0 -> 0.0..0.15) with all 4 checkpoints hit
  const allPassed = tracker.passedCheckpoints.every(Boolean);
  if (timerActive && allPassed && prevTracker.lastProgressT > 0.85 && progressT < 0.18) {
    const finishedTime = tracker.currentLapSec;
    tracker.completedLaps += 1;
    tracker.currentLap = tracker.completedLaps + 1;
    tracker.lastLapSec = finishedTime;
    if (tracker.bestLapSec === null || finishedTime < tracker.bestLapSec) {
      tracker.bestLapSec = finishedTime;
      tracker.isNewBest = true;
    }
    tracker.currentLapSec = 0;
    tracker.passedCheckpoints = [false, false, false, false];
    tracker.justFinishedLap = true;
  }

  tracker.lastProgressT = progressT;
  return tracker;
}

function buildRibbonGeometry(samples, innerOffset, outerOffset, yHeight, colorFn) {
  const positions = [];
  const colors = [];
  const indices = [];
  const n = samples.length;

  for (let i = 0; i <= n; i++) {
    const s = samples[i % n];
    const xIn = s.x + s.rightX * innerOffset;
    const zIn = s.z + s.rightZ * innerOffset;
    const xOut = s.x + s.rightX * outerOffset;
    const zOut = s.z + s.rightZ * outerOffset;

    positions.push(xIn, yHeight, zIn, xOut, yHeight, zOut);

    const c = colorFn(i % n);
    colors.push(c[0], c[1], c[2], c[0], c[1], c[2]);

    if (i < n) {
      const base = i * 2;
      indices.push(base, base + 1, base + 2);
      indices.push(base + 1, base + 3, base + 2);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function buildWallGeometry(samples, lateralOffset, bottomY, topY) {
  const positions = [];
  const indices = [];
  const n = samples.length;
  const inward = lateralOffset > 0 ? -1 : 1;

  for (let i = 0; i <= n; i++) {
    const s = samples[i % n];
    const x = s.x + s.rightX * lateralOffset;
    const z = s.z + s.rightZ * lateralOffset;
    positions.push(x, bottomY, z, x, topY, z);

    if (i < n) {
      const base = i * 2;
      if (inward < 0) {
        indices.push(base, base + 2, base + 1);
        indices.push(base + 1, base + 2, base + 3);
      } else {
        indices.push(base, base + 1, base + 2);
        indices.push(base + 1, base + 3, base + 2);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

export function populateTrackScene(scene, circuit) {
  const group = new THREE.Group();
  const { samples, roadHalfWidth, curbWidth, startSampleIndex } = circuit;

  // Vast surrounding turf ground
  const groundGeo = new THREE.PlaneGeometry(1800, 1800);
  const groundMat = new THREE.MeshStandardMaterial({
    color: 0x16241c,
    roughness: 0.95,
    metalness: 0.02,
  });
  const ground = new THREE.Mesh(groundGeo, groundMat);
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.05;
  ground.receiveShadow = true;
  group.add(ground);

  // Asphalt surface
  const roadGeo = buildRibbonGeometry(samples, -roadHalfWidth, roadHalfWidth, 0.01, (idx) =>
    idx % 8 < 4 ? [0.14, 0.16, 0.20] : [0.13, 0.15, 0.19]
  );
  const roadMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.82,
    metalness: 0.08,
    side: THREE.DoubleSide,
  });
  const roadMesh = new THREE.Mesh(roadGeo, roadMat);
  roadMesh.receiveShadow = true;
  group.add(roadMesh);

  // White dashed center stripe
  const dashMat = new THREE.MeshBasicMaterial({
    vertexColors: true,
    side: THREE.DoubleSide,
  });
  const centerDashGeo = buildRibbonGeometry(samples, -0.14, 0.14, 0.025, (idx) =>
    idx % 6 < 3 ? [0.88, 0.9, 0.94] : [0.14, 0.16, 0.2]
  );
  group.add(new THREE.Mesh(centerDashGeo, dashMat));

  // Red & white rumble curbs on both edges
  const curbColor = (idx) => (idx % 6 < 3 ? [0.86, 0.18, 0.18] : [0.94, 0.95, 0.97]);
  const leftCurbGeo = buildRibbonGeometry(
    samples,
    -(roadHalfWidth + curbWidth),
    -roadHalfWidth,
    0.035,
    curbColor
  );
  const rightCurbGeo = buildRibbonGeometry(
    samples,
    roadHalfWidth,
    roadHalfWidth + curbWidth,
    0.035,
    curbColor
  );
  const curbMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.6,
    side: THREE.DoubleSide,
  });
  group.add(new THREE.Mesh(leftCurbGeo, curbMat));
  group.add(new THREE.Mesh(rightCurbGeo, curbMat));

  // Metallic guardrails on left & right
  const wallOffset = roadHalfWidth + curbWidth + 0.25;
  const wallMat = new THREE.MeshStandardMaterial({
    color: 0x9aa6b8,
    roughness: 0.42,
    metalness: 0.65,
    side: THREE.DoubleSide,
  });
  group.add(new THREE.Mesh(buildWallGeometry(samples, -wallOffset, 0, 0.95), wallMat));
  group.add(new THREE.Mesh(buildWallGeometry(samples, wallOffset, 0, 0.95), wallMat));

  // Start / Finish gantry & checkered grid line
  const startS = samples[startSampleIndex];
  const gantryGroup = new THREE.Group();
  gantryGroup.position.set(startS.x, 0, startS.z);
  gantryGroup.rotation.y = -startS.heading;

  const pillarGeo = new THREE.BoxGeometry(0.7, 7.2, 0.7);
  const pillarMat = new THREE.MeshStandardMaterial({ color: 0x1d2533, metalness: 0.5, roughness: 0.4 });
  const leftPillar = new THREE.Mesh(pillarGeo, pillarMat);
  leftPillar.position.set(-wallOffset - 0.3, 3.6, 0);
  const rightPillar = new THREE.Mesh(pillarGeo, pillarMat);
  rightPillar.position.set(wallOffset + 0.3, 3.6, 0);

  const bannerGeo = new THREE.BoxGeometry(wallOffset * 2 + 1.4, 1.45, 0.9);
  const bannerMat = new THREE.MeshStandardMaterial({ color: 0xe53935, roughness: 0.35 });
  const banner = new THREE.Mesh(bannerGeo, bannerMat);
  banner.position.set(0, 6.7, 0);

  // Checkered finish strip across tarmac
  const tileGeo = new THREE.PlaneGeometry(1.0, 1.0);
  const whiteTile = new THREE.MeshBasicMaterial({ color: 0xf8fafc });
  const darkTile = new THREE.MeshBasicMaterial({ color: 0x0f172a });
  for (let row = 0; row < 2; row++) {
    for (let col = -8; col < 8; col++) {
      const tile = new THREE.Mesh(tileGeo, (row + col + 16) % 2 === 0 ? whiteTile : darkTile);
      tile.rotation.x = -Math.PI / 2;
      tile.position.set(col + 0.5, 0.03, row - 0.5);
      gantryGroup.add(tile);
    }
  }

  gantryGroup.add(leftPillar, rightPillar, banner);
  group.add(gantryGroup);

  // Stylized trackside trees & floodlight pylons for high-speed peripheral reference
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x4a3525, roughness: 0.9 });
  const crownMat = new THREE.MeshStandardMaterial({ color: 0x1e4d38, roughness: 0.85 });
  const trunkGeo = new THREE.CylinderGeometry(0.28, 0.4, 2.2, 6);
  const crownGeo = new THREE.ConeGeometry(2.3, 5.8, 7);

  for (let i = 0; i < samples.length; i += 14) {
    const s = samples[i];
    const side = (i / 14) % 2 === 0 ? 1 : -1;
    const dist = wallOffset + 7.5 + ((i * 17) % 11);
    const tx = s.x + s.rightX * side * dist;
    const tz = s.z + s.rightZ * side * dist;

    const tree = new THREE.Group();
    const trunk = new THREE.Mesh(trunkGeo, trunkMat);
    trunk.position.y = 1.1;
    const crown = new THREE.Mesh(crownGeo, crownMat);
    crown.position.y = 4.6;
    crown.castShadow = true;
    tree.add(trunk, crown);
    tree.position.set(tx, 0, tz);
    group.add(tree);
  }

  scene.add(group);
  return group;
}

export function buildRaceCarMesh() {
  const root = new THREE.Group();
  const bodyTiltGroup = new THREE.Group();
  root.add(bodyTiltGroup);

  const paintMat = new THREE.MeshStandardMaterial({
    color: 0xe53935,
    metalness: 0.45,
    roughness: 0.28,
  });
  const carbonMat = new THREE.MeshStandardMaterial({
    color: 0x161b24,
    metalness: 0.3,
    roughness: 0.55,
  });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x0b1320,
    metalness: 0.85,
    roughness: 0.12,
  });

  // Lower splitter & floor
  const floor = new THREE.Mesh(new THREE.BoxGeometry(2.05, 0.22, 4.55), carbonMat);
  floor.position.y = 0.28;
  floor.castShadow = true;
  bodyTiltGroup.add(floor);

  // Sculpted main body
  const chassis = new THREE.Mesh(new THREE.BoxGeometry(1.88, 0.52, 4.15), paintMat);
  chassis.position.set(0, 0.58, 0.05);
  chassis.castShadow = true;
  bodyTiltGroup.add(chassis);

  // Cabin canopy
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.38, 0.44, 1.85), glassMat);
  cabin.position.set(0, 0.98, 0.22);
  bodyTiltGroup.add(cabin);

  // Rear GT wing
  const wingBlade = new THREE.Mesh(new THREE.BoxGeometry(1.96, 0.09, 0.42), carbonMat);
  wingBlade.position.set(0, 1.18, 2.02);
  const strutGeo = new THREE.BoxGeometry(0.08, 0.38, 0.26);
  const leftStrut = new THREE.Mesh(strutGeo, carbonMat);
  leftStrut.position.set(-0.62, 0.98, 2.0);
  const rightStrut = new THREE.Mesh(strutGeo, carbonMat);
  rightStrut.position.set(0.62, 0.98, 2.0);
  bodyTiltGroup.add(wingBlade, leftStrut, rightStrut);

  // Dual brake / reverse tail lights (facing +Z rear toward chase camera)
  const brakeLightMat = new THREE.MeshStandardMaterial({
    color: 0x6b1114,
    emissive: 0x330505,
    emissiveIntensity: 0.6,
  });
  const tailGeo = new THREE.BoxGeometry(0.48, 0.14, 0.08);
  const leftTail = new THREE.Mesh(tailGeo, brakeLightMat);
  leftTail.position.set(-0.58, 0.64, 2.14);
  const rightTail = new THREE.Mesh(tailGeo, brakeLightMat);
  rightTail.position.set(0.58, 0.64, 2.14);
  bodyTiltGroup.add(leftTail, rightTail);

  // 4 wheels (front pivots steer around Y, wheel cylinders spin around X)
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x12151c, roughness: 0.85 });
  const rimMat = new THREE.MeshStandardMaterial({ color: 0xd8dee9, metalness: 0.75, roughness: 0.25 });
  const tireGeo = new THREE.CylinderGeometry(0.36, 0.36, 0.32, 18);
  tireGeo.rotateZ(Math.PI / 2);
  const rimGeo = new THREE.CylinderGeometry(0.21, 0.21, 0.33, 12);
  rimGeo.rotateZ(Math.PI / 2);

  const frontPivots = [];
  const wheelMeshes = [];
  const wheelCoords = [
    { x: -0.98, y: 0.36, z: -1.32, front: true },
    { x: 0.98, y: 0.36, z: -1.32, front: true },
    { x: -0.98, y: 0.36, z: 1.34, front: false },
    { x: 0.98, y: 0.36, z: 1.34, front: false },
  ];

  for (const wc of wheelCoords) {
    const pivot = new THREE.Group();
    pivot.position.set(wc.x, wc.y, wc.z);
    const spinGroup = new THREE.Group();
    spinGroup.add(new THREE.Mesh(tireGeo, tireMat), new THREE.Mesh(rimGeo, rimMat));
    pivot.add(spinGroup);
    root.add(pivot);
    wheelMeshes.push(spinGroup);
    if (wc.front) frontPivots.push(pivot);
  }

  return {
    root,
    bodyTiltGroup,
    frontPivots,
    wheelMeshes,
    brakeLightMat,
  };
}
