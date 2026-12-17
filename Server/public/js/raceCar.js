import * as THREE from 'three';
import * as track from './track.js';
import {buildCabin} from './cabin.js';
export {renderDriver} from './cabin.js';
import {CAR_SPECS} from './carPhysics.js';

const parts = ['Paint','Carbon','Alloy','Windows','Graphics','Livery1','Livery2','Lights','Stops','Wheel','Caliper'];

// One local kit for the solo car and both split-screen cars. No remote decoders.
export async function loadRaceCars() {
  try {
    const {GLTFLoader} = await import('three/addons/loaders/GLTFLoader.js');
    const loader = new GLTFLoader();
    const [car,cabin] = await Promise.all([
      loader.loadAsync('/models/apex-gt3.glb'),
      loader.loadAsync('/models/apex-cockpit.glb').catch(e=>console.warn('GT3 cabin unavailable',e)),
    ]);
    return raceCarFactory(car.scene,cabin?.scene);
  } catch (error) {
    console.warn('APEX GT3 unavailable, using procedural cars', error);
    return player => addShadow(track.buildRaceCarMesh(player));
  }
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
  mesh.root.userData.raceCar = true;
  mesh.root.add(shadow);
  return mesh;
}

export function raceCarFactory(scene,cabinKit) {
  const geo = {};
  for (const name of parts) {
    const g = scene.getObjectByName(name)?.geometry;
    if (!g?.attributes.position) throw new Error('Missing GT3 geometry '+name);
    geo[name] = g;
  }
  const surface = {side:THREE.DoubleSide};
  const metal = (metalness,roughness) => new THREE.MeshStandardMaterial({
    ...surface, vertexColors:true, metalness, roughness,
  });
  const decal = {side:THREE.DoubleSide, polygonOffset:true, polygonOffsetFactor:-1, polygonOffsetUnits:-1, toneMapped:false};
  const common = {
    Carbon:metal(.22,.45), Alloy:metal(.75,.28), Wheel:metal(.36,.48), Caliper:metal(.3,.36),
    Windows:new THREE.MeshStandardMaterial({...surface,color:0x142534,metalness:.41,roughness:.12,transparent:true,opacity:.78}),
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
    const cabin = buildCabin(bodyTiltGroup,cabinKit);
    const brakeLightMat = new THREE.MeshStandardMaterial({side:THREE.DoubleSide,
      color:0x500005, emissive:0xff0b04, toneMapped:false, emissiveIntensity:.45});
    const glass=common.Windows.clone();
    const paint = new THREE.MeshPhysicalMaterial({...surface, color:player===1 ? 0xf8121b : 0x0862ff,
      roughness:.26, metalness:.3, clearcoat:.7, clearcoatRoughness:.16});
    function mount(parent, name, material=common[name]) {
      const part = new THREE.Mesh(geo[name],material);
      part.name = name;
      part.castShadow = ['Paint','Carbon','Wheel'].includes(name);
      parent.add(part);
    }
    mount(bodyTiltGroup,'Paint',paint);
    mount(bodyTiltGroup,'Windows',glass);
    for (const name of ['Carbon','Alloy','Lights','Graphics']) mount(bodyTiltGroup,name);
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
    return addShadow({root, cabin, paint, glass, windows:bodyTiltGroup.getObjectByName('Windows'), bodyTiltGroup, frontPivots, wheelMeshes, brakeLightMat,
      blur, flames, puffs, cooldown:0, flash:0, throttle:0, nextPuff:0});
  };
}

export function updateRaceCar(mesh, car, input, dt, {snap, reduced, finished=false, low=false, circuit}={}) {
  const {root, bodyTiltGroup, brakeLightMat, flames} = mesh;
  const road = surface(circuit,car);
  root.position.set(car.x,road.y+.018,car.z);
  root.rotation.set(road.pitch,-car.heading,road.roll,'YXZ');
  mesh.road = road;
  const world=root.parent?.isScene ? root.parent : root.parent?.parent;
  const probe=world?.userData.reflections?.(road.progressT);
  if(probe && mesh.paint && mesh.paint.envMap!==probe) {
    for(const material of [mesh.paint,mesh.glass]){
      if(!material.envMap)material.needsUpdate=true;
      material.envMap=probe;
      material.envMapIntensity=.86;
    }
  }
  if (mesh.cabin) {
    mesh.cabin.wheel.rotation.z = -car.steerCurrent*1.85;
    mesh.cabin.speed = car.speed;
  }
  bodyTiltGroup.rotation.z = car.bodyRoll*.42;
  mesh.frontPivots.forEach(p => p.rotation.y = -car.steerCurrent*CAR_SPECS.maxSteerRad);
  mesh.wheelMeshes.forEach(w => w.rotation.x = -car.wheelSpin);
  const braking = input.brake || finished;
  brakeLightMat.emissiveIntensity = braking ? 3 : .42;
  if (!flames) return;
  const speed = Math.abs(car.speed);
  const throttle = braking ? 0 : input.throttle || 0;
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
  const spray=road.paved ? (world?.userData.wetness??0)*THREE.MathUtils.smoothstep(speed,17,52) : 0;
  const emit = !finished && speed>18 && (spray>.1 || braking || Math.abs(car.steerCurrent)*speed>22) && mesh.nextPuff<=0;
  if (emit) mesh.nextPuff = .095;
  const sin = Math.sin(car.heading), cos = Math.cos(car.heading);
  let side = -1;
  for (const p of mesh.puffs) {
    p.life -= dt;
    if (emit && side<=1 && p.life<=0) {
      p.world.set(car.x+side*.87*cos-1.56*sin,road.y+.13,car.z+side*.87*sin+1.56*cos);
      p.life = .44;
      p.opacity=spray>.1 ? .10+spray*.32 : .62;
      side += 2;
    }
    p.sprite.visible = p.life>0;
    if (!p.sprite.visible) continue;
    p.world.y += .68*dt;
    p.sprite.position.copy(p.world).sub(root.position).applyQuaternion(inverse.copy(root.quaternion).invert());
    p.sprite.scale.setScalar(1.45-2.6*p.life);
    p.sprite.material.opacity = p.life*p.opacity;
  }
}

const inverse = new THREE.Quaternion();
const direction = new THREE.Vector3();
const {clamp,degToRad,lerp} = THREE.MathUtils;

export const CAMERA_MODES = ['close','far','hood','cockpit','tv'];
export const CAMERA_LABELS = {close:'近距追尾',far:'远距追尾',hood:'引擎盖',cockpit:'驾驶舱',tv:'赛道转播'};
export function cycleCamera(d) {
  d.snap = true;
  return d.mode = CAMERA_MODES[(CAMERA_MODES.indexOf(d.mode)+1)%4];
}

// Project both road gradients onto the vehicle axes. Driving backwards swaps both signs.
function surface(circuit,car) {
  const road = circuit ? track.surfaceAt(circuit,car.x,car.z) : car;
  const {grade=0,bank=0,y=0,heading=car.heading} = road;
  const a = car.heading-heading, c = Math.cos(a), s = Math.sin(a);
  const pitch = Math.atan(c*grade+s*bank);
  return {y,pitch,paved:road.surface==='asphalt'||road.surface==='kerb',roll:Math.atan((c*bank-s*grade)*Math.cos(pitch)),progressT:road.progressT};
}

function broadcast(d,car,road,aspect,blend) {
  const {camera,circuit} = d;
  const length = circuit.totalLength;
  const stations = Math.max(1,Math.round(length/85));
  const sector = Math.floor(road.progressT*stations);
  if (sector!==d.sector || d.snap) {
    d.sector = sector;
    const at = (sector+.75)/stations%1;
    const p = circuit.samples[Math.floor(at*circuit.samples.length)];
    const side = sector===0 ? 1 : sector%2 ? -1 : 1;
    const width = circuit.roadHalfWidth+3;
    camera.position.set(p.x+side*p.rightX*width,p.y+(sector%3===1?7.5:3.6),p.z+side*p.rightZ*width);
    blend = 1;
  }
  const dist = camera.position.distanceTo(direction.set(car.x,road.y,car.z));
  const lead = Math.min(4,dist*.07)*clamp(car.speed/25,-1,1);
  d.target.set(car.x+lead*Math.sin(car.heading),road.y+.64,car.z-lead*Math.cos(car.heading));
  camera.fov = lerp(camera.fov,clamp(2*Math.atan(7/dist/aspect)*180/Math.PI,8,70),blend);
  camera.lookAt(d.target);
}

export function chaseCamera(d, car, aspect, dt, reduced, rival) {
  const {camera,target,mesh,mode='far'} = d;
  const kind = d.rear ? 'rear' : mode;
  if (d.lastCamera!==kind) d.snap = true;
  d.lastCamera = kind;
  const road = kind==='tv' ? surface(d.circuit,car) : mesh?.road || surface(d.circuit,car);
  const blend = d.snap ? 1 : 1-Math.exp(-dt*8);
  const delta = car.heading-d.yaw;
  d.yaw += Math.atan2(Math.sin(delta),Math.cos(delta))*blend;
  d.pitch = lerp(d.pitch||0,road.pitch,blend);
  d.roll = lerp(d.roll||0,road.roll,blend);
  const speed = reduced ? 0 : clamp(Math.abs(car.speed)/65,0,1);
  camera.aspect = aspect;
  camera.near = kind==='cockpit' ? .025 : .15;
  camera.up.set(0,1,0);
  if (kind==='tv' && d.circuit) {
    broadcast(d,car,road,aspect,blend);
  } else if (kind==='cockpit' || kind==='hood' || kind==='rear') {
    const seat = d.seat || {};
    const inside = kind==='cockpit';
    if (inside) {
      camera.position.set(.344,1.014+clamp(seat.height||0,-.04,.04),.073+clamp(seat.depth||0,-.05,.05));
      camera.fov = clamp(seat.fov||68,55,80);
    } else {
      camera.position.set(0,kind==='rear'?1.23:.99,kind==='rear'?2.48:-1.04);
      camera.fov = kind==='rear' ? 62 : 57+speed*4;
    }
    const base = mesh?.bodyTiltGroup;
    if (base) {
      base.updateWorldMatrix(true,false);
      camera.position.applyMatrix4(base.matrixWorld);
      base.getWorldQuaternion(camera.quaternion);
    } else {
      camera.rotation.set(road.pitch,-car.heading,road.roll,'YXZ');
      camera.position.applyQuaternion(camera.quaternion).add(direction.set(car.x,road.y,car.z));
    }
    if (kind==='rear') camera.rotateY(Math.PI);
    camera.rotateX(inside ? -.115 : -.095);
    camera.getWorldDirection(target).multiplyScalar(10).add(camera.position);
  } else {
    const sin = Math.sin(d.yaw), cos = Math.cos(d.yaw);
    const close = kind==='close';
    let bias = 0;
    if (rival) {
      const dx = rival.x-car.x, dz = rival.z-car.z;
      const across = dx*cos+dz*sin;
      const proximity = Math.max(0,1-Math.abs(dx*sin-dz*cos)/9);
      if (Math.abs(across)<7) bias = across*Math.min(.32,.17/aspect)*proximity;
    }
    d.offset += (bias-d.offset)*blend;
    const x = car.x+cos*d.offset, z = car.z+sin*d.offset;
    const width = close ? rival ? .38 : .315 : rival ? .28 : .21;
    const pitch=mesh?.bodyTiltGroup.rotation.x??0;
    d.surge=lerp(d.surge||0,reduced ? 0 : pitch*14,blend);
    const dist = d.surge+clamp(2+1.08/(Math.tan(degToRad(26.5))*aspect*width),close?5.65:6.6,13);
    const shake = !reduced && d.shake>.01 && dt ? d.shake*(Math.random()-.5)*.32 : 0;
    const grade = Math.tan(d.pitch);
    camera.position.set(x-sin*dist,road.y+(close?2.13:3)+shake-dist*grade,z+cos*dist);
    target.set(x+sin*6,road.y+(close?.95:1.05)+6*grade,z-cos*6);
    camera.lookAt(target);
    camera.rotateZ(d.roll*.42);
    camera.fov = lerp(camera.fov,53+speed*5,blend);
  }
  d.shake *= Math.exp(-dt*12);
  camera.updateProjectionMatrix();
  d.snap = false;
}
