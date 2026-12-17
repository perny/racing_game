import * as THREE from 'three';
import {getDriveReadout} from './carPhysics.js';

const matte = new THREE.MeshStandardMaterial({color:0x222528, roughness:.7});
const trim = new THREE.MeshStandardMaterial({color:0x6a7276, roughness:.35, metalness:.6});
const yellow = new THREE.MeshBasicMaterial({color:0xe5ff45, toneMapped:false});
// Woven composite and micro-perforated grips. A small repeating texture keeps
// both cabins independent of external image assets.
function fabric(grip) {
  const data = new Uint8Array(64*64*4);
  for (let i=0;i<4096;i++) {
    const x = i%64, y = i>>6;
    const raised = ((x>>3)+(y>>3))%4<2;
    const weave = (raised ? x : y)%8;
    const value = grip ? (Math.hypot(x%8-4,y%8-4)<1.6 ? 39 : 195+i*29%58)
      : 86+(raised?72:0)+Math.sin(weave*.44)*59+(weave%2)*17;
    data.set([value,value,value,255],i*4);
  }
  const map = new THREE.DataTexture(data,64,64);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.generateMipmaps = true;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.magFilter = THREE.LinearFilter;
  map.anisotropy = 4;
  map.needsUpdate = true;
  return map;
}
function uv(geometry,density) {
  if (!geometry.attributes.uv) {
    const p = geometry.attributes.position;
    const coords = new THREE.BufferAttribute(new Float32Array(p.count*2),2);
    for (let i=0;i<p.count;i++) {
      const x = p.getX(i), y = p.getY(i)-p.getZ(i);
      coords.setXY(i,(x+y)*density,(x-y)*density);
    }
    geometry.setAttribute('uv',coords);
  }
  return geometry;
}
const weave = fabric(false), grip = fabric(true);
const leather = new THREE.MeshStandardMaterial({map:grip,color:0x282b2e,bumpMap:grip,bumpScale:.001,roughness:.86});
const interior = new THREE.MeshStandardMaterial({vertexColors:true,side:THREE.DoubleSide,roughness:.8,
  map:weave,bumpMap:weave,bumpScale:.0005});
const cube = new THREE.BoxGeometry();
const button = new THREE.CylinderGeometry(.009,.01,.008,16).rotateX(Math.PI/2);

function add(parent,geometry,material,x,y,z) {
  const part = new THREE.Mesh(geometry,material);
  part.position.set(x,y,z);
  parent.add(part);
  return part;
}

function block(parent,material,x,y,z,w,h,d) {
  const part = add(parent,cube,material,x,y,z);
  part.scale.set(w,h,d);
  return part;
}

export function buildCabin(parent,kit) {
  const dash = kit?.getObjectByName('GT3Interior'), rim = kit?.getObjectByName('GT3Rim');
  if (dash) add(parent,uv(dash.geometry,17),interior,0,0,0).name = 'GT3Interior';
  const wheel = new THREE.Group();
  wheel.name = 'GT3Steering';
  // The exterior kit has a solid deck under the cockpit. Bring the steering
  // assembly towards the driver proportionally so the rim clears its surface.
  wheel.position.set(.344,.871,-.211);
  wheel.scale.setScalar(.715);
  parent.add(wheel);
  add(wheel,rim ? uv(rim.geometry,34) : new THREE.TorusGeometry(.14,.018,8,48),leather,0,0,0);
  const stripe = new THREE.CylinderGeometry(.0187,.0187,.015,28);
  add(wheel,stripe,yellow,0,.128,0).rotation.z = Math.PI/2;
  const detail = new THREE.Group();
  detail.visible = false;
  wheel.add(detail);
  block(detail,matte,0,0,0,.268,.089,.02);
  block(detail,trim,0,.006,.009,.151,.082,.009);
  block(detail,matte,0,.006,.014,.145,.077,.009);
  for (const side of [-1,1]) {
    block(detail,matte,side*.048,-.063,-.003,.036,.123,.017).rotation.z=side*.57;
    block(detail,trim,side*.101,.029,-.034,.032,.096,.009).rotation.z=side*.35;
    for (let i=0;i<3;i++) {
      const y = .029-i*.028, x = side*(.096-.006*i);
      add(detail,button,trim,x,y,.014).scale.setScalar(1.24);
      const color = (side>0 ? [0xff493a,0xffb630,0xdde0d7] : [0x4094ff,0x28ed98,0xdde0d7])[i];
      add(detail,button,new THREE.MeshStandardMaterial({color}),x,y,.02);
    }
    add(detail,button,matte,side*.049,-.055,.012).scale.setScalar(1.8);
    block(detail,yellow,side*.049,-.055,.021,.003,.021,.005).rotation.z=side*.47;
  }
  return {wheel, detail, parent};
}

function display(parent,texture,geometry,x,y,z) {
  return add(parent,geometry,new THREE.MeshBasicMaterial({map:texture,toneMapped:false}),x,y,z);
}

function instruments(cabin) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  cabin.ctx = canvas.getContext('2d');
  cabin.map = new THREE.CanvasTexture(canvas);
  cabin.map.colorSpace = THREE.SRGBColorSpace;
  display(cabin.detail,cabin.map,new THREE.PlaneGeometry(.138,.069),0,.006,.019);
  // One wide video feed per driver. The two outboard mirrors crop its edges.
  const feed = new THREE.WebGLRenderTarget(768,192);
  cabin.feed = feed;
  cabin.rear = new THREE.PerspectiveCamera(34,4,.25,5200);
  cabin.mirrors = new THREE.Group();
  // The static fascia stays upright while the multifunction wheel turns.
  const panel = document.createElement('canvas');
  panel.width = 1024;
  panel.height = 128;
  const ctx = panel.getContext('2d');
  ctx.fillStyle = '#0e1114';
  ctx.fillRect(0,0,1024,128);
  ctx.fillStyle = '#d7dcdf';
  ctx.font = 'italic 900 70px Arial';
  ctx.fillText('A P E X',30,90);
  ctx.fillStyle = '#daff61';
  ctx.fillRect(336,32,5,60);
  ctx.font = 'bold 38px monospace';
  ctx.fillText('GT3  /  FACTORY RACING',378,80);
  const graphic = new THREE.CanvasTexture(panel);
  graphic.colorSpace = THREE.SRGBColorSpace;
  display(cabin.mirrors,graphic,new THREE.PlaneGeometry(.253,.032),-.03,.765,-.425);
  cabin.parent.add(cabin.mirrors);
  function mirror(geometry,x,y,z,center,span) {
    const uv = geometry.attributes.uv;
    for (let i=0;i<uv.count;i++) uv.setX(i,center+(.5-uv.getX(i))*span);
    return display(cabin.mirrors,feed.texture,geometry,x,y,z);
  }
  mirror(new THREE.PlaneGeometry(.24,.064),.151,1.056,-.321,.5,.7);
  for (const s of [-1,1]) {
    const side = mirror(new THREE.CircleGeometry(1,40),s*1.012,.913,-.589,.5-s*.3,.4);
    side.scale.set(.1,.04,1);
    side.rotation.set(0,s*.147,s*.073);
  }
}

function drawDisplay(cabin,speed) {
  const {speedKmh,gear,rpmRatio} = getDriveReadout(speed);
  const rpm = Math.round(1300+rpmRatio*7000);
  if (rpm===cabin.rpm && gear===cabin.gear) return;
  cabin.rpm = rpm;
  cabin.gear = gear;
  const ctx = cabin.ctx;
  ctx.fillStyle='#080a0b';
  ctx.fillRect(0,0,512,256);
  ctx.textAlign='center';
  for (let i=0;i<16;i++) {
    ctx.fillStyle = i<Math.ceil(rpmRatio*16) ? i>12 ? '#ff473c' : i>8 ? '#ffeb65' : '#bbff61' : '#293138';
    ctx.fillRect(5+31.5*i,6,28,24);
  }
  ctx.fillStyle = rpmRatio>.92 ? '#ff473c' : '#dbff53';
  ctx.font = 'bold 188px Arial';
  ctx.fillText(gear,110,204);
  ctx.fillStyle = 'white';
  ctx.font = 'bold 112px Arial';
  ctx.fillText(speedKmh,350,144);
  ctx.fillStyle = '#a9b6bd';
  ctx.font = 'bold 25px monospace';
  ctx.fillText('KM / H',350,181);
  ctx.fillText(rpm+' RPM',350,231);
  cabin.map.needsUpdate = true;
}

// The feed must never sample itself, nor change the split-screen viewport or shadow map.
export function renderDriver(renderer,scene,d) {
  const cabin = d.mesh?.cabin;
  if (!cabin || d.mode!=='cockpit' || d.rear) {
    renderer.render(scene,d.camera);
    return;
  }
  if (!cabin.feed) instruments(cabin);
  const {root,windows} = d.mesh;
  const {rear,feed,detail,mirrors} = cabin;
  drawDisplay(cabin,cabin.speed);
  const target = renderer.getRenderTarget();
  const {autoUpdate,needsUpdate} = renderer.shadowMap;
  try {
    root.visible = false;
    rear.position.set(0,1.16,2.46).applyQuaternion(root.quaternion).add(root.position);
    rear.quaternion.copy(root.quaternion);
    rear.rotateY(Math.PI);
    renderer.shadowMap.autoUpdate = renderer.shadowMap.needsUpdate = false;
    renderer.setRenderTarget(feed);
    renderer.render(scene,rear);
  } finally {
    renderer.setRenderTarget(target);
    Object.assign(renderer.shadowMap,{autoUpdate,needsUpdate});
    root.visible = true;
  }
  windows.visible = false;
  mirrors.visible = detail.visible = true;
  try { renderer.render(scene,d.camera); }
  finally {
    windows.visible = true;
    mirrors.visible = detail.visible = false;
  }
}
