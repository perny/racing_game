import * as THREE from 'three';
import {renderDriver} from './raceCar.js';
import {updateRaceCar, chaseCamera} from './raceCar.js';
import {getDriveReadout} from './carPhysics.js';

const LEVELS = [
  {name: 'low', pixelRatio: 0.75, effects: 0.35},
  {name: 'medium', pixelRatio: 1, effects: 0.65},
  {name: 'high', pixelRatio: 1.25, effects: 1},
  {name: 'ultra', pixelRatio: 2, effects: 1},
];

function texture(size, draw) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  draw(canvas.getContext('2d'));
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  return map;
}

function makeDriver(index, root, createCar) {
  const mesh = createCar(index + 1);
  const camera = new THREE.PerspectiveCamera(53, 1, 0.2, 850);
  camera.layers.enable(index + 1);
  root.add(mesh.root);

  const map = texture(128, ctx => {
    ctx.fillStyle = index ? '#0057cb' : '#d41e28';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(128, 0);
    ctx.lineTo(128, 84);
    ctx.lineTo(82, 84);
    ctx.lineTo(64, 112);
    ctx.lineTo(46, 84);
    ctx.lineTo(0, 84);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.font = 'italic 900 68px Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(index ? 'P2' : 'P1', 61, 67);
  });
  const tag = new THREE.Sprite(new THREE.SpriteMaterial({map, toneMapped: false, depthWrite: false}));
  tag.layers.set(2 - index); // Only the opponent's camera sees this tag.
  tag.center.set(0.5, 0.12);
  tag.position.y = 1.68;
  mesh.root.add(tag);
  return {
    camera, mesh, tag, target: new THREE.Vector3(), yaw: 0, shake: 0,
    offset: 0, launch: false, snap: true, impact: 0, celebrate: false,
  };
}

// One reusable instance buffer per effect, shared by the two views.
class Particles {
  constructor(root, geometry, material, capacity) {
    this.batch = new THREE.InstancedMesh(geometry, material, capacity);
    this.batch.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.batch.frustumCulled = false;
    this.batch.count = 0;
    this.batch.visible = false;
    root.add(this.batch);
    this.pool = Array.from({length: capacity}, (_, i) => ({
      position: new THREE.Vector3(), velocity: new THREE.Vector3(), life: 0, yaw: i * 2.4,
    }));
    this.cursor = 0;
    this.part = new THREE.Object3D();
    this.color = new THREE.Color();
  }

  emit(x, y, z, vx, vy, vz, life, color, size, gravity) {
    const p = this.pool[this.cursor++ % this.pool.length];
    p.position.set(x, y, z);
    p.velocity.set(vx, vy, vz);
    Object.assign(p, {life, duration: life, color, size, gravity});
  }

  clear() {
    for (const p of this.pool) p.life = 0;
    this.batch.visible = false;
    this.batch.count = 0;
  }

  update(dt) {
    const {batch, part} = this;
    batch.count = 0;
    for (const p of this.pool) {
      if (p.life <= 0 || (p.life -= dt) <= 0) continue;
      p.velocity.y -= dt * p.gravity;
      p.position.addScaledVector(p.velocity, dt);
      if (p.position.y < 0) { p.life = 0; continue; }
      part.position.copy(p.position);
      if (p.gravity) {
        part.rotation.set(p.life * 7, p.life * 12, p.life * 9);
        part.scale.set(p.size, p.size * 0.43, 1);
      } else {
        part.rotation.set(0, p.yaw, 0);
        part.scale.setScalar(p.size * Math.sin(Math.PI * p.life / p.duration));
      }
      part.updateMatrix();
      batch.setColorAt(batch.count, this.color.setHex(p.color));
      batch.setMatrixAt(batch.count++, part.matrix);
    }
    batch.visible = batch.count > 0;
    if (batch.visible) {
      batch.instanceColor.needsUpdate = true;
      batch.instanceMatrix.needsUpdate = true;
    }
  }
}

export class DuelView {
  constructor({renderer, scene, circuit, carMesh, createCar, audio, reduced}) {
    Object.assign(this, {renderer, scene, carMesh, audio, reduced});
    this.circuit=circuit;
    const root=new THREE.Group(), lamps=scene.userData.track.lamps;
    this.root = root;
    this.lamps = lamps;
    this.size = new THREE.Vector2();
    const start = circuit.startPose;
    this.gridCamera = new THREE.PerspectiveCamera(52, 1, 0.1, 850);
    this.gridCamera.position.set(start.x - 9, 7.8, start.z + 13);
    this.gridCamera.lookAt(start.x + 0.5, 1.8, start.z - 0.5);
    const disc = texture(64, ctx => {
      const fill = ctx.createRadialGradient(32, 32, 8, 32, 32, 32);
      fill.addColorStop(0, '#fff');
      fill.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = fill;
      ctx.fillRect(0, 0, 64, 64);
    });
    this.drivers = [0, 1].map(i => makeDriver(i, root, createCar));
    this.debris = new Particles(root, new THREE.PlaneGeometry(),
      new THREE.MeshBasicMaterial({side: THREE.DoubleSide, toneMapped: false}), 180);
    this.smoke = new Particles(root, new THREE.PlaneGeometry(),
      new THREE.MeshBasicMaterial({map: disc, side: THREE.DoubleSide, transparent: true, opacity: 0.35, depthWrite: false}), 56);
  }

  enter() {
    if (this.solo) return;
    const {renderer, scene, carMesh} = this;
    const sun = scene.userData.sun;
    const hide = [carMesh.root, ...scene.children.filter(o => o.isPoints)].filter(o => o.visible);
    this.solo = {
      hide, ratio: renderer.getPixelRatio(), shadows: renderer.shadowMap.enabled, castShadow: sun.castShadow,
      autoUpdate: renderer.shadowMap.autoUpdate, sun: sun.position.clone(), target: sun.target.position.clone(),
      scissor: renderer.getScissor(new THREE.Vector4()), test: renderer.getScissorTest(),
    };
    hide.forEach(o => { o.visible = false; });
    scene.add(this.root);
    this.audio.setDuel(true);
    this.setQuality(this.maxLevel??2);
    this.snap();
  }

  leave() {
    if (!this.solo) return;
    const {renderer, scene, solo} = this;
    scene.remove(this.root);
    solo.hide.forEach(o => { o.visible = true; });
    const sun = scene.userData.sun;
    sun.castShadow = solo.castShadow;
    sun.position.copy(solo.sun);
    sun.target.position.copy(solo.target);
    renderer.shadowMap.enabled = solo.shadows;
    renderer.shadowMap.autoUpdate = solo.autoUpdate;
    renderer.shadowMap.needsUpdate = true;
    renderer.setPixelRatio(solo.ratio); // Also restores the full viewport after a resize.
    renderer.setScissor(solo.scissor);
    renderer.setScissorTest(solo.test);
    this.audio.setDuel(false);
    this.solo = null;
  }

  snap(index) {
    this.drivers.forEach((d, i) => {
      if (index !== undefined && index !== i) return;
      Object.assign(d, {snap: true, shake: 0, impact: 0, celebrate: false, launch: false});
    });
    if (index === undefined) {
      this.smoke.clear();
      this.debris.clear();
    }
  }

  hit(index, intensity, point) {
    this.audio.playWallThud(intensity, index);
    if (!this.reduced) Object.assign(this.drivers[index],{impact:intensity,point});
  }

  celebrate(index) {
    if (!this.reduced) this.drivers[index].celebrate = true;
  }

  setQuality(level) {
    this.level = level;
    this.quality = LEVELS[level].name;
    this.renderer.setPixelRatio(Math.min(this.solo.ratio, LEVELS[level].pixelRatio));
    this.renderer.shadowMap.enabled = level >= 2 && this.solo.shadows;
    this.scene.userData.sun.castShadow = this.renderer.shadowMap.enabled && this.solo.castShadow;
    this.renderer.shadowMap.autoUpdate = false;
    this.elapsed = this.frames = this.fastWindows = 0;
  }

  adapt(dt) {
    this.elapsed += dt;
    this.frames++;
    if (this.elapsed < 1.25) return;
    const fps = this.frames / this.elapsed;
    this.elapsed = this.frames = 0;
    // Upgrade more cautiously than we downgrade to avoid switching every second.
    this.fastWindows = fps >= 56 ? this.fastWindows + 1 : 0;
    if (fps < 40 && this.level > 0) this.setQuality(this.level - 1);
    else if (this.fastWindows >= 5 && this.level < (this.maxLevel??2)) this.setQuality(this.level + 1);
  }

  effects(d, car, throttle, racing) {
    const scale = LEVELS[this.level].effects;
    const random = () => Math.random() - 0.5;
    if (d.impact) {
      d.shake = d.impact;
      // Each driver gets feedback, but the shared scene needs only one burst at the contact.
      const at=d.point??car;
      const count=d.point && d.point.emitted ? 0 : Math.ceil(32*scale*d.impact);
      if(d.point)d.point.emitted=true;
      for (let i = 0; i < count; i++) {
        this.debris.emit(at.x, (car.y??0)+0.46, at.z, random()*17, 2 + Math.random()*5, random()*17,
          0.18 + Math.random()*0.35, i%2 ? 0xffb132 : 0xfff8a1, 0.16, 15);
      }
      d.impact = 0;
    }
    if (d.celebrate) {
      const colors = [0xff5252, 0x409aff, 0xf5ff92, 0xffffff, 0xffb444];
      for (let i = 0; i < 115 * scale; i++) {
        const along = 2 + Math.random()*8;
        this.debris.emit(car.x + along*Math.sin(car.heading) + random()*8, 1.8 + Math.random()*3,
          car.z - along*Math.cos(car.heading) + random()*8, random()*5, Math.random()*4, random()*5,
          1.4 + Math.random(), colors[i%colors.length], 0.18, 5);
      }
      d.celebrate = false;
    }
    if (racing && throttle && !d.launch && Math.abs(car.speed) < 4) {
      const sin = Math.sin(car.heading), cos = Math.cos(car.heading);
      for (let i = 0; i < 20 * scale; i++) {
        const across = (i%2 ? 1 : -1) + random()*0.42;
        this.smoke.emit(car.x + cos*across - 1.7*sin, (car.y??0)+0.29, car.z + sin*across + 1.7*cos,
          random()*2 - sin, 0.4 + Math.random(), random()*2 + cos, 0.45 + Math.random()*0.45, 0xe4e3d9, 1.5, 0);
      }
      d.launch = true;
    }
    if (!throttle) d.launch = false;
  }

  render(players, dt, phase, countdown) {
    if (!this.solo) return;
    const {renderer, scene, drivers} = this;
    const racing = phase === 'racing';
    const ready = phase === 'countdown';
    const frozen = phase === 'paused' || phase === 'reconnecting';
    if ((racing || ready) && this.scene.userData.autoQuality) this.adapt(dt);
    const {x: width, y: height} = renderer.getDrawingBufferSize(this.size);
    // The pairing and pause overlays update independently in the DOM.
    if (frozen && phase === this.lastPhase &&
        width === this.lastWidth && height === this.lastHeight && !drivers.some(d => d.snap)) return;
    this.lastPhase = phase;
    this.lastWidth = width;
    this.lastHeight = height;
    const split = Math.floor(width / 2);
    const ratio = renderer.getPixelRatio();
    this.lamps.forEach((lamp, i) => {
      lamp.color.setHex(racing ? 0x56ff81 : ready && i < 4 - countdown ? 0xff2929 : 0x414a49);
    });

    for (let i = 0; i < 2; i++) {
      const {car, input, finishMs} = players[i];
      const d = drivers[i];
      d.circuit=this.circuit;d.mode??="close";
      d.camera.far=5200;
      const {mesh} = d;
      updateRaceCar(mesh, car, input, frozen ? 0 : dt, {
        circuit:this.circuit, snap:d.snap, reduced:this.reduced, finished:finishMs !== null, low:this.level===0,
      });
      const throttle = input.brake ? 0 : input.throttle;
      this.audio.updateEngine(getDriveReadout(car.speed), throttle,
        (racing || ready) && finishMs === null && !document.hidden, i);
      if (!this.reduced) this.effects(d, car, throttle, racing && finishMs === null);
      if(finishMs!==null && racing && !d.spectating){d.oldMode=d.mode;d.mode="tv";d.spectating=true;}
      if(finishMs===null && d.spectating){d.mode=d.oldMode;d.spectating=false;}
      chaseCamera(d, d.spectating?players[1-i].car:car, (i ? width - split : split) / height, frozen ? 0 : dt, this.reduced, players[1-i].car);
    }
    this.debris.update(frozen ? 0 : dt);
    this.smoke.update(frozen ? 0 : dt);

    if (phase === 'waiting' || phase==='results') {
      this.gridCamera.aspect = width / height;
      renderer.setViewport(0, 0, width / ratio, height / ratio);
      scene.userData.showLobby(this.gridCamera,phase==='waiting',drivers[0].mesh.root.position);
      renderer.render(scene,this.gridCamera);
      return;
    }
    renderer.setScissorTest(true);
    for (let i = 0; i < 2; i++) {
      const {camera} = drivers[i];
      const rival = drivers[1-i];
      const distance = camera.position.distanceTo(rival.mesh.root.position);
      rival.tag.visible = distance < 125;
      rival.tag.scale.setScalar(Math.max(0.64, distance * 0.052));
      const left = (i ? split : 0) / ratio;
      const span = (i ? width - split : split) / ratio;
      renderer.setViewport(left, 0, span, height / ratio);
      renderer.setScissor(left, 0, span, height / ratio);
      scene.userData.valley.before(camera,drivers[i].mesh.root.position);
      renderDriver(renderer,scene,drivers[i]);
    }
    renderer.setScissorTest(false);
    renderer.setViewport(0,0,width/ratio,height/ratio);
  }
}
