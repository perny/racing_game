import * as T from 'three';

const SCALE=new T.Vector2();
export function mapPoint(track,x,z) {
  if(!track.mapBox){
    const box=new T.Box2().setFromPoints(track.samples.map(s=>new T.Vector2(s.x,s.z)));
    box.getSize(SCALE);
    track.mapBox={center:box.getCenter(new T.Vector2()),scale:184/Math.max(SCALE.x,SCALE.y)};
  }
  const {center,scale}=track.mapBox;
  return [110+(x-center.x)*scale,115+(z-center.y)*scale];
}

export function outline(canvas,track) {
  const g=canvas.getContext('2d');
  g.clearRect(0,0,220,230);
  g.lineCap=g.lineJoin='round';
  for(let i=0;i<3;i++) {
    g.strokeStyle=['#def969','#fff','#b1bcc3'][i];g.lineWidth=7;
    g.beginPath();
    for(let j=Math.floor(track.sampleCount*i/3);j<=Math.ceil(track.sampleCount*(i+1)/3);j+=2) {
      const s=track.samples[j%track.sampleCount];
      g.lineTo(...mapPoint(track,s.x,s.z));
    }
    g.stroke();
  }
  const [x,y]=mapPoint(track,0,0);
  g.fillStyle='#dcfa52';g.fillRect(x-11,y-3,22,6);
}

// Each shot has an independent, short dolly movement; no interpolation through scenery.
export function showCircuit(camera,track,time,duel=false,shot=-1) {
  const view=shot<0?Math.floor(time/13)%7:shot;
  const u=Math.sin((time%13)/13*Math.PI*.5);
  const fit=Math.max(1,1.6/camera.aspect);
  const lens=(x,y,z,tx,ty,tz,fov)=>{
    camera.position.set(x,y,z);
    camera.lookAt(tx,ty,tz);camera.fov=fov;
  };
  const p=track.samples[Math.floor(track.sampleCount*.68)];
  const f=track.samples[Math.floor(track.sampleCount*.72)];
  switch(view){
    case 0: lens((duel?8:6.65)*fit,1.12+u*.56,(duel?10:8.7-u*.65)*fit,duel?2:1.15,.8,-1.34,duel?40:36);break;
    case 1: lens(11+u*3,2.6+u*2,1,0,.8,1.8,39);break;
    case 2: lens(-154-u*80,530+u*84,327,195,8,-35,43);break;
    case 3: lens(p.x+p.rightX*6,p.y+1.1+u*2,p.z+p.rightZ*6,f.x,f.y+4,f.z,49);break;
    case 4: lens(6,1.2+u*4,26-u*12,2,2,-45,38);break;
    case 5: lens(-6.7-u,1.1+u*.6,-8.9,-1.12,.75,1.38,36);break;
    case 6: lens(9,6+u*3,12,2,1,-3,37);break;
  }
  camera.far=5200;
  camera.updateProjectionMatrix();
}
