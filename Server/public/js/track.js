import * as THREE from 'three';
export { populateTrackScene } from './roadScene.js';

// Falkenwald Ring. Tangent intersections (x,z) and fillet radii, metres.
const LAYOUT = [
  [0, -510, 65], [220, -405, 90], [363, -571, 125], [643, -571, 140],
  [692, -328, 73], [434, -208, 84], [386, -52, 96], [563, 46, 87],
  [950, -173, 58], [901, 129, 138], [655, 350, 138], [440, 332, 115],
  [336, 104, 69], [186, 155, 68], [242, 426, 60], [0, 418, 112],
];
const PROFILE = [
  [370, 0], [810, 18], [1480, 61], [1940, 32],
  [2470, -4], [3150, 24], [3610, 17], [4020, 0],
];

const clamp = THREE.MathUtils.clamp;
const mix = THREE.MathUtils.lerp;
const angle = a => Math.atan2(Math.sin(a), Math.cos(a));
const smooth = (a,b,x) => THREE.MathUtils.smoothstep(x,a,b);

function route() {
  let distance = 0, x = 0, z = 0;
  const segments = [], corners = [];
  for (let i = 0; i < LAYOUT.length; i++) {
    const [vx,vz,radius] = LAYOUT[i];
    const [ex,ez] = LAYOUT[(i + 1) % LAYOUT.length];
    const heading = Math.atan2(vx-x, z-vz);
    const turn = angle(Math.atan2(ex-vx, vz-ez) - heading);
    const sign = Math.sign(turn);
    const tangent = radius * Math.tan(Math.abs(turn) * 0.5);
    const length = Math.hypot(vx-x, vz-z) - tangent;
    segments.push({x,z,heading,start:distance});
    x += Math.sin(heading)*length;
    z -= Math.cos(heading)*length;
    distance += length;
    const arc = radius * Math.abs(turn);
    segments.push({x,z,heading,start:distance,r:sign*radius});
    corners.push({radius,sign,start:distance,end:distance+arc,apex:distance+arc/2});
    distance += arc;
    x = vx + Math.sin(heading+turn)*tangent;
    z = vz - Math.cos(heading+turn)*tangent;
  }
  segments.push({x:0,z,heading:0,start:distance});
  const length = distance+z;
  function point(m) {
    const s = segments.findLast(part => part.start <= m);
    const d = m-s.start, h = s.heading;
    if (!s.r) return new THREE.Vector3(s.x + d*Math.sin(h),0,s.z - d*Math.cos(h));
    return new THREE.Vector3(s.x+s.r*(Math.cos(h)-Math.cos(h+d/s.r)),0,
      s.z+s.r*(Math.sin(h)-Math.sin(h+d/s.r)));
  }
  // Ease the straight-to-arc transitions over 36m, preserving tangent alignment.
  const points = Array.from({length:1536}, (_,i) => {
    const p = new THREE.Vector3(), m = i*length/1536;
    for (let k=-9;k<=9;k++) p.add(point((m+k*2+length)%length));
    p.multiplyScalar(1/19);
    for (let j=1; j<PROFILE.length; j++) {
      const [a,ya] = PROFILE[j-1], [b,yb] = PROFILE[j];
      if (m>=a && m<=b) p.y=mix(ya,yb,smooth(a,b,m));
    }
    return p;
  });
  points[0].set(0,0,0);
  const curve = new THREE.CatmullRomCurve3(points,true);
  curve.arcLengthDivisions=6144;
  const lengths=curve.getLengths();
  const totalLength=curve.getLength();
  const along=m=>lengths[Math.round(m/length*curve.arcLengthDivisions)];
  for(const c of corners) {
    c.start=along(c.start);
    c.end=along(c.end);
    c.apex=along(c.apex);
    c.t=c.apex/totalLength;
  }
  return {curve,totalLength,corners};
}

export function createCircuitData(sampleCount = 2048) {
  const {curve,totalLength,corners}=route();
  const samples=Array.from({length:sampleCount},(_,index)=>{
    const t=index/sampleCount, m=t*totalLength;
    const {x,y,z}=curve.getPointAt(t);
    const tangent=curve.getTangentAt(t), horizontal=Math.hypot(tangent.x,tangent.z);
    const tx=tangent.x/horizontal, tz=tangent.z/horizontal;
    const grade=tangent.y/horizontal;
    let bank=0, line=0, turn=0;
    for(const c of corners) {
      const bend=smooth(c.start-38,c.start+26,m)*(1-smooth(c.end-26,c.end+38,m));
      bank-=c.sign*bend*(.028+1.4/c.radius);
      const d=Math.abs(m-c.apex);
      line+=c.sign*(6.7*Math.exp(-(d*d)/2400)-2.6*Math.exp(-(d*d)/11500));
      if(m>c.start-8 && m<c.end+18) turn=c.sign;
    }
    const open=smooth(235,357,Math.min(m,totalLength-m));
    const wall=mix(14,19.5,open);
    return {index,t,m,x,y,z,tx,tz,rightX:-tz,rightZ:tx,heading:Math.atan2(tx,-tz),
      grade,bank,line,wall,turn,open};
  });
  return {curve,totalLength,corners,sampleCount,samples,roadHalfWidth:8,curbWidth:1.25,
    drivableHalfWidth:12.95,startSampleIndex:0,startT:0,startPose:{x:0,y:0,z:0,heading:0}};
}

// Project onto the ruled surface between consecutive samples. The lateral
// coordinate uses the very same rotated cross sections as the mesh.
export function surfaceAt(circuit,x,z) {
  const {samples,sampleCount:n}=circuit;
  let index=0, best=Infinity;
  function visit(i) {
    const s=samples[i], dx=x-s.x,dz=z-s.z, d=dx*dx+dz*dz;
    if(d<best) {best=d;index=i;}
  }
  for(let i=0;i<n;i+=12) visit(i);
  const center=index;
  for(let k=-12;k<=12;k++) visit((center+k+n)%n);
  const nearest=samples[index];
  if ((x-nearest.x)*nearest.tx+(z-nearest.z)*nearest.tz<0) index=(index+n-1)%n;
  const a=samples[index], b=samples[(index+1)%n];
  const da=(x-a.x)*a.tx+(z-a.z)*a.tz, db=(x-b.x)*b.tx+(z-b.z)*b.tz;
  const f=da===db ? 0 : clamp(da/(da-db),0,1);
  const heading=a.heading+angle(b.heading-a.heading)*f;
  const rightX=Math.cos(heading),rightZ=Math.sin(heading);
  const offset=(x-mix(a.x,b.x,f))*rightX+(z-mix(a.z,b.z,f))*rightZ;
  const bank=mix(a.bank,b.bank,f), y=mix(a.y,b.y,f)+bank*clamp(offset,-25,25);
  const edge=Math.abs(offset)-circuit.roadHalfWidth;
  const surface=edge<=0 ? 'asphalt' : edge<=circuit.curbWidth && nearest.turn ? 'kerb'
    : nearest.turn*offset<0 ? 'gravel' : nearest.open>.25 ? 'grass' : 'asphalt';
  return {y,heading,bank,grade:mix(a.grade,b.grade,f),rightX,rightZ,offset,surface,
    progressT:((index+f)%n)/n,nearestSample:nearest,wall:mix(a.wall,b.wall,f),line:mix(a.line,b.line,f)};
}

export function resolveTrackCollision(circuit, carState) {
  const s=surfaceAt(circuit,carState.x,carState.z);
  const car={...carState};
  const error=angle(car.heading-s.heading);
  const limit=s.wall-1.05-1.18*Math.abs(Math.sin(error));
  const penetration=Math.abs(s.offset)-limit;
  const wallHit=penetration>0;
  let wallHitIntensity=0;
  if(wallHit) {
    const side=Math.sign(s.offset);
    car.x-=s.rightX*side*penetration;
    car.z-=s.rightZ*side*penetration;
    s.offset=side*limit;
    s.y-=side*penetration*s.bank;
    const outward=side*(Math.sin(error)*car.speed+Math.cos(error)*(car.lateralSpeed||0));
    if(side*Math.cos(error)*car.lateralSpeed>0)car.lateralSpeed=0;
    wallHitIntensity=clamp(outward/24+penetration*.08,.2,1);
    if(outward>0) {
      const parallel=Math.cos(error)<0 ? Math.PI : 0;
      car.heading-=angle(error-parallel)*.85;
      car.speed*=.89-.4*Math.abs(Math.sin(error));
    }
  }
  Object.assign(car,{y:s.y,grade:s.grade,bank:s.bank,offset:s.offset,trackHeading:s.heading,
    progressT:s.progressT,surface:s.surface,line:s.line});
  return {car,nearestSample:s.nearestSample,lateralOffset:s.offset,progressT:s.progressT,
    wallHit,wallHitIntensity,invalid:Math.abs(s.offset)>circuit.roadHalfWidth+1};
}

const emptySectors=()=>[null,null,null];
export function createLapTracker() {
  return {
    currentLap:1,completedLaps:0,currentLapSec:0,lastLapSec:null,bestLapSec:null,
    passedCheckpoints:CHECKPOINT_GATES.map(()=>false),lastProgressT:0,justFinishedLap:false,
    isNewBest:false,invalid:false,lastLapInvalid:false,sector:1,sectors:emptySectors(),
    lastSectors:emptySectors(),bestSectors:emptySectors(),
  };
}

export const CHECKPOINT_GATES = [0.2, 0.45, 0.7, 0.9];

export function updateLapProgress(prev,progressT,dt,timerActive,invalid=false) {
  const lap={...prev,lastProgressT:progressT,justFinishedLap:false,isNewBest:false};
  if(!timerActive) return lap;
  lap.invalid ||= invalid;
  lap.currentLapSec+=dt;
  const delta=progressT-prev.lastProgressT;
  if(delta>0 && delta<=.3) {
    const k=lap.passedCheckpoints.indexOf(false);
    if(k!==-1 && prev.lastProgressT<CHECKPOINT_GATES[k] && progressT>=CHECKPOINT_GATES[k]) {
      lap.passedCheckpoints=lap.passedCheckpoints.slice();
      lap.passedCheckpoints[k]=true;
    }
    const gate=lap.sector/3;
    if(lap.sector<3 && prev.lastProgressT<gate && progressT>=gate) {
      lap.sectors=lap.sectors.slice();
      lap.sectors[lap.sector-1]=lap.currentLapSec-dt*(progressT-gate)/delta-(lap.sectors[0]??0);
      lap.sector++;
    }
  }
  if(prev.lastProgressT>.85 && progressT<.15 && lap.passedCheckpoints.every(Boolean)) {
    const remainder=dt*progressT/(1+delta);
    lap.lastLapSec=lap.currentLapSec-remainder;
    lap.lastLapInvalid=lap.invalid;
    lap.lastSectors=lap.sectors.slice();
    if(lap.sector===3) lap.lastSectors[2]=lap.lastLapSec-lap.sectors[0]-lap.sectors[1];
    if(!lap.invalid) {
      if(lap.bestLapSec===null || lap.lastLapSec<lap.bestLapSec) {
        lap.bestLapSec=lap.lastLapSec;
        lap.isNewBest=true;
      }
      lap.bestSectors=lap.bestSectors.map((best,i)=>{
        const time=lap.lastSectors[i];
        return time===null ? best : best===null ? time : Math.min(best,time);
      });
    }
    lap.completedLaps++;
    lap.currentLap++;
    lap.justFinishedLap=true;
    lap.passedCheckpoints=CHECKPOINT_GATES.map(()=>false);
    lap.currentLapSec=remainder;
    lap.sector=1;
    lap.sectors=emptySectors();
    lap.invalid=invalid;
  }
  return lap;
}

function addRaceLivery(body, player, paintMat) {
  const white = new THREE.MeshBasicMaterial({color: 0xfffdf2});
  const stripes = new THREE.InstancedMesh(new THREE.PlaneGeometry(), white, 8);
  const part = new THREE.Object3D();
  let id = 0;
  for (const x of [-0.51, -0.31]) {
    for (const [y, z, length] of [[0.845, -1.365, 1.31], [1.21, 0.22, 1.85], [0.845, 1.635, 0.98], [1.23, 2.02, 0.42]]) {
      part.position.set(x, y, z);
      part.rotation.x = -Math.PI / 2;
      part.scale.set(x < -0.4 ? 0.22 : 0.075, length, 1);
      part.updateMatrix();
      stripes.setMatrixAt(id++, part.matrix);
    }
  }
  const roof = new THREE.Mesh(new THREE.BoxGeometry(1.39, 0.065, 1.86), paintMat);
  roof.position.set(0, 1.17, 0.22);
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 160;
  const ctx = canvas.getContext('2d');
  ctx.textAlign = 'center';
  ctx.font = 'italic 900 160px Arial, sans-serif';
  ctx.fillStyle = '#fffef2';
  ctx.fillText('0' + player, 124, 137);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const number = new THREE.Mesh(new THREE.PlaneGeometry(1, 0.92), new THREE.MeshBasicMaterial({map, alphaTest: 0.4}));
  number.position.set(0.18, 1.21, 0.22);
  number.rotation.x = -Math.PI / 2;
  const rear = number.clone();
  rear.position.set(0, 0.57, 2.13);
  rear.rotation.x = 0;
  rear.scale.set(0.5, 0.33, 1);
  body.add(roof, stripes, number, rear);
}

export function buildRaceCarMesh(player) {
  const root = new THREE.Group();
  const bodyTiltGroup = new THREE.Group();
  root.add(bodyTiltGroup);

  const paintMat = new THREE.MeshStandardMaterial({
    color: player === 2 ? 0x1975ff : player === 1 ? 0xff2828 : 0xe53935,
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
  if (player) {
    brakeLightMat.emissive.setHex(0xd31008);
    addRaceLivery(bodyTiltGroup, player, paintMat);
  }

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
