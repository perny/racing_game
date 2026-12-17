// A thin-lens camera. Each sample moves the pupil on a disk and shifts the
// projection back onto the same focal plane. No post-process depth silhouettes.
import * as THREE from 'three';
import {surfaceAt} from './track.js';

const {clamp} = THREE.MathUtils;
const ratio = 16/9;
export const parameters = {
  focal:['焦距',18,135,1,'mm'], aperture:['光圈',1.4,16,.1,''],
  focus:['对焦距离',.5,100,.1,'m'], ev:['曝光补偿',-2,2,.1,'EV'],
  roll:['倾斜',-30,30,1,'°'],
};

export function offsetLens(camera,sample,count,params,width,height) {
  camera.updateProjectionMatrix();
  if (sample===0) return;
  const angle = sample*2.39996323;
  const radius = Math.sqrt(sample/count)*params.focal/(2000*params.aperture);
  const dx = radius*Math.cos(angle), dy = radius*Math.sin(angle);
  camera.translateX(dx);
  camera.translateY(dy);
  const m = camera.projectionMatrix.elements;
  m[8] = -dx*m[0]/params.focus + 2*((sample*.754877666)%1-.5)/width;
  m[9] = -dy*m[5]/params.focus + 2*((sample*.569840296)%1-.5)/height;
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
}

export class Photo {
  constructor(canvas,circuit,car,refresh) {
    this.circuit = circuit;
    this.canvas = canvas;
    this.camera = new THREE.PerspectiveCamera(50,ratio,.045,6000);
    this.keys = new Set();
    this.params = {focal:38,aperture:2.8,ev:0,roll:0};
    this.refresh = refresh;
    this.reset(car);
  }

  reset(car) {
    const y = surfaceAt(this.circuit,car.x,car.z).y;
    this.target = new THREE.Vector3(car.x,y+.68,car.z);
    const a = car.heading+2.42;
    this.position = new THREE.Vector3(car.x-6.85*Math.sin(a),y+1.24,car.z+6.85*Math.cos(a));
    this.orient();
    this.dirty();
  }

  orient() {
    const look = this.target.clone().sub(this.position);
    this.yaw = Math.atan2(-look.x,-look.z);
    this.pitch = Math.asin(look.y/look.length());
    this.params.focus = clamp(Math.round(look.length()*10)/10,.5,100);
    this.refresh(this.params);
  }

  move(dt) {
    const press = key=>Number(this.keys.has(key));
    const {position,yaw} = this;
    const x = press('d')-press('a'), z = press('s')-press('w'), y = press('e')-press('q');
    if (!x && !z && !y) return;
    const step = dt*(press('shift') ? 11 : 3);
    position.x += (x*Math.cos(yaw)+z*Math.sin(yaw))*step;
    position.z += (-x*Math.sin(yaw)+z*Math.cos(yaw))*step;
    position.y += y*step;
    position.y = Math.max(position.y,surfaceAt(this.circuit,position.x,position.z).y+.09);
    this.dirty();
  }

  drag(x,y,orbit) {
    const delta = .08/this.params.focal;
    if (orbit) {
      const offset = new THREE.Spherical().setFromVector3(this.position.clone().sub(this.target));
      offset.theta -= x*delta;
      offset.phi = clamp(offset.phi-y*delta,.01,Math.PI/2+.07);
      this.position.setFromSpherical(offset).add(this.target);
      this.orient();
    } else {
      this.yaw -= x*delta;
      this.pitch = clamp(this.pitch-y*delta,-1.56,1.56);
    }
    this.dirty();
  }

  dirty() {
    this.sample = 0;
    this.output = null;
  }

  export() {
    this.output = document.createElement('canvas');
    this.output.width = 3840;
    this.output.height = 2160;
    this.sample = 0;
  }

  render(renderer,scene,weather) {
    const {camera,position,params,output,canvas,sample} = this;
    const count = output ? 24 : 10;
    if (!output) {
      const width = Math.min(1920,Math.round(canvas.clientWidth*devicePixelRatio));
      if (canvas.width!==width && width) {
        canvas.width = width;
        canvas.height = Math.round(width/ratio);
        this.dirty();
        return;
      }
    }
    if (sample>=count) return;
    const dest = output || canvas;
    const {width,height} = dest;
    camera.position.copy(position);
    camera.rotation.set(this.pitch,this.yaw,THREE.MathUtils.degToRad(params.roll),'YXZ');
    camera.setFocalLength(params.focal);
    offsetLens(camera,sample,count,params,width,height);
    const size = renderer.getSize(new THREE.Vector2());
    const pixelRatio = renderer.getPixelRatio();
    const exposure = renderer.toneMappingExposure;
    try {
      if (output) renderer.setDrawingBufferSize(width,height,1);
      else {
        const buffer = renderer.getDrawingBufferSize(new THREE.Vector2());
        renderer.setViewport(0,0,Math.min(buffer.x,buffer.y*ratio)/pixelRatio,Math.min(buffer.y,buffer.x/ratio)/pixelRatio);
      }
      weather(camera);
      renderer.toneMappingExposure *= 2**params.ev;
      renderer.render(scene,camera);
      const ctx = dest.getContext('2d',{alpha:false});
      ctx.globalAlpha = 1/(sample+1);
      const source = renderer.domElement;
      const w = Math.min(source.width,source.height*ratio), h = w/ratio;
      ctx.drawImage(source,0,source.height-h,w,h,0,0,width,height);
    } finally {
      renderer.toneMappingExposure = exposure;
      if (output) renderer.setDrawingBufferSize(size.x,size.y,pixelRatio);
    }
    this.sample++;
    if (output && this.sample===count) {
      output.toBlob(blob=>{
        if (!blob) return;
        const link = document.createElement('a');
        link.download = 'APEX-GT3-'+Date.now()+'.png';
        link.href = URL.createObjectURL(blob);
        link.click();
        setTimeout(()=>URL.revokeObjectURL(link.href),30000);
      },'image/png');
      this.output = null;
    }
  }
}
