import * as THREE from 'three';
import {buildRaceCarMesh as fallback} from './track.js';
import {CAR_SPECS} from './carPhysics.js';

const parts = ['Paint','Carbon','Alloy','Windows','Graphics','Livery1','Livery2','Lights','Stops','Wheel','Caliper'];

// One local kit for the solo car and both split-screen cars. No remote decoders.
export async function loadRaceCars() {
  try {
    const {GLTFLoader} = await import('three/addons/loaders/GLTFLoader.js');
    const {scene} = await new GLTFLoader().loadAsync('/models/apex-gt3.glb');
    return raceCarFactory(scene);
  } catch (error) {
    console.warn('APEX GT3 unavailable, using procedural cars', error);
    return player => addShadow(fallback(player));
  }
}

// A sky gradient, bright horizon and broken tree line for clear-coat reflections.
// Only the car materials use this panorama, leaving the track lighting intact.
function reflectionMap() {
  const w = 256, h = 128, data = new Uint16Array(w*h*4);
  for (let x=0; x<w; x++) {
    const a = 2*Math.PI*x/w;
    const line = 64 + 3*Math.sin(7*a) + 2*Math.cos(15*a);
    for (let y=0; y<h; y++) {
      const sky = y > line;
      const value = sky ? 0.54 + 2.4*Math.exp(-(y-line)/7) + 3*Math.pow(Math.max(0,Math.sin(3*a)),12)
        : y > 55 ? 0.045 : 0.16;
      const i = (y*w+x)*4;
      data[i] = THREE.DataUtils.toHalfFloat(value * (sky ? .84 : 1));
      data[i+1] = THREE.DataUtils.toHalfFloat(value);
      data[i+2] = THREE.DataUtils.toHalfFloat(value * (sky ? 1.16 : .86));
      data[i+3] = THREE.DataUtils.toHalfFloat(1);
    }
  }
  const map = new THREE.DataTexture(data,w,h,THREE.RGBAFormat,THREE.HalfFloatType);
  map.mapping = THREE.EquirectangularReflectionMapping;
  map.needsUpdate = true;
  return map;
}

function softDisc(power) {
  const data = new Uint8Array(64*64*4).fill(255);
  for (let i=0; i<4096; i++) {
    const x = Math.abs(i%64-31.5)/32, y = Math.abs(Math.floor(i/64)-31.5)/32;
    const radius = (x**power + y**power)**(1/power);
    data[4*i+3] = 255*(1-THREE.MathUtils.smoothstep(radius, power===2 ? 0 : .46, 1));
  }
  const map = new THREE.DataTexture(data,64,64);
  map.magFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  return map;
}

const shadowMaterial = new THREE.MeshBasicMaterial({
  map:softDisc(4), transparent:true, depthWrite:false, color:0x070911, opacity:.85,
});
const shadowPlane = new THREE.PlaneGeometry(3.5,6.2);
function addShadow(mesh) {
  const shadow = new THREE.Mesh(shadowPlane,shadowMaterial);
  shadow.rotation.x = -Math.PI/2;
  shadow.position.y = .013;
  mesh.root.add(shadow);
  return mesh;
}

export function raceCarFactory(scene) {
  const geo = {};
  for (const name of parts) {
    const g = scene.getObjectByName(name)?.geometry;
    if (!g?.attributes.position) throw new Error('Missing GT3 geometry '+name);
    geo[name] = g;
  }
  const surface = {side:THREE.DoubleSide, envMap:reflectionMap(), envMapIntensity:.38};
  const metal = (metalness,roughness) => new THREE.MeshStandardMaterial({
    ...surface, vertexColors:true, metalness, roughness,
  });
  const decal = {side:THREE.DoubleSide, polygonOffset:true, polygonOffsetFactor:-1, polygonOffsetUnits:-1, toneMapped:false};
  const common = {
    Carbon:metal(.22,.45), Alloy:metal(.75,.28), Wheel:metal(.36,.48), Caliper:metal(.3,.36),
    Windows:new THREE.MeshStandardMaterial({...surface,color:0x0d2030,metalness:.45,roughness:.14}),
    Graphics:new THREE.MeshBasicMaterial({...decal,vertexColors:true}),
    Lights:new THREE.MeshBasicMaterial({color:0xe9fbff,side:THREE.DoubleSide,toneMapped:false}),
  };
  const livery = new THREE.MeshBasicMaterial({...decal,vertexColors:true,polygonOffsetUnits:-3});
  const rim = new THREE.RingGeometry(.08,.254,32);
  rim.rotateY(Math.PI/2);
  const exhaust = new THREE.ConeGeometry(.061,.38,10);
  exhaust.rotateX(Math.PI/2);
  const flame = new THREE.MeshBasicMaterial({color:0xff8628, transparent:true, opacity:.85,
    blending:THREE.AdditiveBlending, depthWrite:false, toneMapped:false});
  const smoke = softDisc(2);

  return function createCar(player=1) {
    const root = new THREE.Group(), bodyTiltGroup = new THREE.Group();
    root.name = 'APEX GT3 0'+player;
    root.add(bodyTiltGroup);
    const brakeLightMat = new THREE.MeshStandardMaterial({side:THREE.DoubleSide,
      color:0x500005, emissive:0xff0b04, toneMapped:false, emissiveIntensity:.45});
    const paint = new THREE.MeshPhysicalMaterial({...surface, color:player===1 ? 0xf8121b : 0x0862ff,
      roughness:.26, metalness:.3, clearcoat:.7, clearcoatRoughness:.16});
    function mount(parent, name, material=common[name]) {
      const part = new THREE.Mesh(geo[name],material);
      part.name = name;
      part.castShadow = ['Paint','Carbon','Wheel'].includes(name);
      parent.add(part);
    }
    mount(bodyTiltGroup,'Paint',paint);
    for (const name of ['Carbon','Alloy','Windows','Lights','Graphics']) mount(bodyTiltGroup,name);
    mount(bodyTiltGroup,'Stops',brakeLightMat);
    mount(bodyTiltGroup,'Livery'+player,livery);

    const wheelMeshes = [], frontPivots = [];
    const blur = new THREE.MeshBasicMaterial({color:0x454850, side:THREE.DoubleSide,
      transparent:true, opacity:0, depthWrite:false});
    const flames = new THREE.Group();
    bodyTiltGroup.add(flames);
    flames.visible = false;
    for (const side of [-1,1]) {
      for (const axle of [-1,1]) {
        const hub = new THREE.Group(), spin = new THREE.Group();
        hub.position.set(side*.868,.356,axle*1.37);
        hub.scale.x = side;
        root.add(hub);
        hub.add(spin);
        mount(spin,'Wheel');
        mount(hub,'Caliper');
        const disc = new THREE.Mesh(rim,blur);
        disc.position.x = .163;
        hub.add(disc);
        if (axle===-1) frontPivots.push(hub);
        wheelMeshes.push(spin);
      }
      const jet = new THREE.Mesh(exhaust,flame);
      jet.position.set(side*.208,.337,2.49);
      flames.add(jet);
    }
    const puffs = Array.from({length:10}, () => {
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({map:smoke,depthWrite:false,color:0xeeeae0}));
      sprite.visible = false;
      root.add(sprite);
      return {sprite, life:0, world:new THREE.Vector3()};
    });
    return addShadow({root, bodyTiltGroup, frontPivots, wheelMeshes, brakeLightMat,
      blur, flames, puffs, cooldown:0, flash:0, throttle:0, nextPuff:0});
  };
}

export function updateRaceCar(mesh, car, input, dt, {snap, reduced, finished=false, low=false}) {
  const {root, bodyTiltGroup, brakeLightMat, flames} = mesh;
  root.position.set(car.x,.035,car.z);
  root.rotation.y = -car.heading;
  bodyTiltGroup.rotation.z = car.bodyRoll*.42;
  mesh.frontPivots.forEach(p => p.rotation.y = -car.steerCurrent*CAR_SPECS.maxSteerRad);
  mesh.wheelMeshes.forEach(w => w.rotation.x = -car.wheelSpin);
  const braking = input.brake || finished;
  brakeLightMat.emissiveIntensity = braking ? 3 : .42;
  if (!flames) return;
  const speed = Math.abs(car.speed);
  const throttle = braking ? 0 : input.throttle;
  const pitch = reduced || speed<1 ? 0 : braking ? -.014 : throttle*.009;
  bodyTiltGroup.rotation.x = snap ? 0 : THREE.MathUtils.damp(bodyTiltGroup.rotation.x,pitch,10,dt);
  mesh.blur.opacity = reduced || low ? 0 : .55*THREE.MathUtils.smoothstep(speed,14,42);
  mesh.blur.visible = mesh.blur.opacity > 0;
  if (snap || reduced || low) {
    mesh.cooldown = mesh.flash = mesh.throttle = mesh.nextPuff = 0;
    flames.visible = false;
    for (const p of mesh.puffs) { p.life=0; p.sprite.visible=false; }
    return;
  }
  if (!dt) return;
  mesh.cooldown -= dt;
  mesh.flash -= dt;
  if (!finished && mesh.throttle && !throttle && car.speed>24 && mesh.cooldown<=0) {
    mesh.flash = .105;
    mesh.cooldown = 2.4;
  }
  mesh.throttle = throttle;
  flames.visible = mesh.flash > 0;

  // Store smoke in world space so a turn doesn't drag the plume with the car.
  mesh.nextPuff -= dt;
  const emit = !finished && speed>18 && (braking || Math.abs(car.steerCurrent)*speed>22) && mesh.nextPuff<=0;
  if (emit) mesh.nextPuff = .095;
  const sin = Math.sin(car.heading), cos = Math.cos(car.heading);
  let side = -1;
  for (const p of mesh.puffs) {
    p.life -= dt;
    if (emit && side<=1 && p.life<=0) {
      p.world.set(car.x+side*.87*cos-1.56*sin,.13,car.z+side*.87*sin+1.56*cos);
      p.life = .44;
      side += 2;
    }
    p.sprite.visible = p.life>0;
    if (!p.sprite.visible) continue;
    p.world.y += .68*dt;
    p.sprite.position.copy(p.world).sub(root.position).applyAxisAngle(THREE.Object3D.DEFAULT_UP,car.heading);
    p.sprite.scale.setScalar(1.45-2.6*p.life);
    p.sprite.material.opacity = p.life*.62;
  }
}

// Follow the current position exactly. Smooth yaw across the ±π seam independently.
export function chaseCamera(d, car, aspect, dt, reduced, rival) {
  const {camera, target} = d;
  const blend = d.snap ? 1 : 1-Math.exp(-dt*7);
  const delta = car.heading-d.yaw;
  d.yaw += Math.atan2(Math.sin(delta),Math.cos(delta))*blend;
  const sin = Math.sin(d.yaw), cos = Math.cos(d.yaw);
  let bias = 0;
  if (rival) {
    const dx = rival.x-car.x, dz = rival.z-car.z;
    const across = dx*cos+dz*sin;
    const proximity = Math.max(0,1-Math.abs(dx*sin-dz*cos)/9);
    if (Math.abs(across)<7) bias = across*Math.min(.32,.17/aspect)*proximity;
  }
  d.offset += (bias-d.offset)*blend;
  const x = car.x+cos*d.offset, z = car.z+sin*d.offset;
  const width = rival ? .28 : .21;
  const dist = THREE.MathUtils.clamp(2+1.08/(Math.tan(THREE.MathUtils.degToRad(26.5))*aspect*width),6.6,13);
  const shake = !reduced && d.shake>.01 && dt ? d.shake*(Math.random()-.5)*.42 : 0;
  camera.position.set(x-sin*dist,3+shake,z+cos*dist);
  d.shake *= Math.exp(-dt*12);
  target.set(x+sin*6,1.05,z-cos*6);
  camera.lookAt(target);
  camera.aspect = aspect;
  camera.fov += (53+(reduced ? 0 : 5*Math.min(1,Math.abs(car.speed)/60))-camera.fov)*blend;
  camera.updateProjectionMatrix();
  d.snap = false;
}
