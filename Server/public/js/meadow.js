// The vegetation uses its own seed so that quality changes and replays never
// reshuffle a hillside. Coordinates are in the same metres as the track.
import * as T from 'three';

const hamlets=[[270,-160],[820,-405],[-175,255],[512,530]];
export function isVillage(x,z) {
  return hamlets.some(([a,b])=>(x-a)**2+(z-b)**2<75**2);
}

class Foliage {
  positions=[];
  colors=[];
  uv=[];
  index=[];

  quad(a,b,c,d,base,tip) {
    const i=this.positions.length/3;
    this.positions.push(...a,...b,...c,...d);
    this.colors.push(...base,...base,...tip,...tip);
    this.uv.push(0,0,1,0,0,.94,1,.94);
    this.index.push(i,i+1,i+2,i+2,i+1,i+3);
  }

  geometry() {
    const g=new T.BufferGeometry();
    g.setAttribute('position',new T.Float32BufferAttribute(this.positions,3));
    g.setAttribute('color',new T.Float32BufferAttribute(this.colors,3));
    g.setAttribute('uv',new T.Float32BufferAttribute(this.uv,2));
    g.setIndex(this.index);
    return g;
  }
}

// Grow an individual spray from its stem. Texture cutouts only supply the
// fine twigs and leaves. Each bough has its own elevation, roll and azimuth.
function spray(random,pine) {
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=256;
  const ctx=canvas.getContext('2d');
  function line(x,y,u,v,width,color) {
    ctx.lineWidth=width;
    ctx.strokeStyle=color;
    ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(u,v);ctx.stroke();
  }
  line(128,256,128,21,5,'#716449');
  for(let i=0;i<44;i++) {
    const sign=i%2?1:-1,y=228-i*4.5;
    const span=(pine ? .14+.86*y/228 : Math.sin(y/270*Math.PI)**.5)*(.49+random()*.47);
    const u=128+sign*span*110,v=y-17-random()*28;
    line(128,y,u,v,2.7,'#7e8050');
    for(let j=0;j<35;j++) {
      const f=j/35,x=128+(u-128)*f,base=y+(v-y)*f;
      const s=24+random()*30+f*12;
      const color='hsl('+(pine?89:79)+',17%,'+s+'%)';
      if(pine) line(x,base,x+sign*(4+random()*14),base-18+random()*32,1.25+random()*3,color);
      else {
        ctx.fillStyle=color;
        ctx.beginPath();
        ctx.ellipse(x+random()*17-8,base+random()*24-12,4+random()*4,10,random()*3,0,2*Math.PI);
        ctx.fill();
      }
    }
  }
  // The solid corner is reserved for the bark.
  ctx.fillStyle='white';ctx.fillRect(0,0,14,14);
  const map=new T.CanvasTexture(canvas);
  map.colorSpace=T.SRGBColorSpace;
  return map;
}

function crown(random,pine) {
  const g=new Foliage();
  if(pine) {
    for(let i=0;i<7;i++) {
      const point=(j,r,y)=>[r*Math.cos(j*2*Math.PI/7),y,r*Math.sin(j*2*Math.PI/7)];
      const bark=new T.Color(0x604531).multiplyScalar(.44+random()*.45);
      g.quad(point(i,.016,-.14),point(i+1,.016,-.14),point(i,.004,.91),point(i+1,.004,.91),bark,bark);
      g.uv.fill(.025,g.uv.length-8);
      for(let j=1;j<=7;j+=2) g.uv[g.uv.length-j]=.975;
    }
  }
  const count=pine?60:16;
  for(let i=0;i<count;i++) {
    const f=i/count,a=2.4*i,x=Math.cos(a),z=Math.sin(a);
    const width=pine?(.151-.102*f):.35;
    const radius=pine?(.24-.21*f)*(.65+random()*.48):.63*(1-f*.77);
    const y=pine ? .22+f*.716 : 0;
    const tip=pine?y-.121+.19*f+.05*random():.39+.63*f;
    const roll=width*(random()*1.6-.8);
    function edge(sign,t) {
      const r=width*(t?1:.53)*sign;
      return [x*radius*t-z*r,(t?tip:y)+roll*sign,z*radius*t+x*r];
    }
    const root=new T.Color(pine?0x50605c:0x4e5a38);
    const end=new T.Color(pine?0xa2b5ab:0x99b270).multiplyScalar(.65+f*.47+random()*.38);
    g.quad(edge(-1,0),edge(1,0),edge(-1,1),edge(1,1),root,end);
  }
  return g.geometry();
}

function tuft(random) {
  const g=new Foliage();
  for(let i=0;i<12;i++) {
    const a=i*2.4,r=random()*.46,c=Math.cos(a),s=Math.sin(a);
    const bloom=i===0;
    const h=bloom?1.12:.43+random()*.54,w=bloom ? .012 : .028+random()*.027;
    const bend=bloom ? .12 : .17+.39*r;
    const root=new T.Color(0x293113);
    const tip=new T.Color(0xc1c16a).multiplyScalar(.43+random()*.47);
    function edge(t,side) {
      const b=r+t*t*bend,v=side*w*(1-.93*t);
      return [c*b-s*v,t*h-.085,s*b+c*v];
    }
    if(i<5) g.quad(edge(0,-1),edge(0,1),edge(.62,-1),edge(.62,1),root,tip);
    else {
      g.positions.push(...edge(0,-1),...edge(0,1));
      g.colors.push(...root,...root);
      g.uv.push(0,0,1,0);
    }
    const j=g.positions.length/3;
    g.index.push(j-2,j-1,j);
    g.positions.push(...edge(1,0));g.colors.push(...tip);g.uv.push(.5,1);
    if(bloom) {
      const [x,y,z]=edge(1,0);
      const petal=new T.Color(0xfffcd9),pollen=new T.Color(0xffae16);
      for(let k=0;k<5;k++) {
        const p=k*Math.PI*.4,u=Math.cos(p)*.065,v=Math.sin(p)*.065;
        g.quad([x-v*.16,y,z+u*.16],[x+v*.16,y,z-u*.16],
          [x+u-v*.48,y+.034,z+v+u*.48],[x+u+v*.48,y+.034,z+v-u*.48],pollen,petal);
      }
    }
  }
  return g.geometry();
}

function breeze(clock,map,amount,range) {
  const m=new T.MeshBasicMaterial({vertexColors:true,side:T.DoubleSide,map,alphaTest:map ? .34 : 0});
  m.customProgramCacheKey=()=>String(amount);
  m.onBeforeCompile=shader=>{
    shader.uniforms.windTime=clock;
    shader.uniforms.windScale={value:amount};
    shader.uniforms.detailRange=range;
    shader.vertexShader='uniform float windTime,windScale,detailRange;\n'+shader.vertexShader.replace('#include <begin_vertex>',`
      vec3 transformed=position;
      vec3 anchor=instanceMatrix[3].xyz;
      float phase=dot(anchor.xz,vec2(.63,.23));
      float sway=sin(phase+2.3*windTime)+.4*sin(2.7*phase+3.5*windTime);
      transformed.xz+=vec2(1.,.32)*windScale*sway*pow(max(position.y,0.),2.);
      ${map?'':'transformed*=1.-smoothstep(.63*detailRange,detailRange,distance(anchor,cameraPosition));'}
    `);
  };
  return m;
}

function batch(scene,name,geometry,mat,plants,random) {
  // Random prefixes preserve spatial coverage at all quality settings.
  for(let i=plants.length-1;i>0;i--) {
    const j=Math.floor(random()*(i+1));
    [plants[i],plants[j]]=[plants[j],plants[i]];
  }
  const mesh=new T.InstancedMesh(geometry,mat,plants.length);
  const obj=new T.Object3D();
  for(const [i,p] of plants.entries()) {
    obj.position.set(p.x,p.y,p.z);
    obj.rotation.y=p.angle;
    obj.scale.set(p.width,p.h,p.width);
    obj.updateMatrix();
    mesh.setMatrixAt(i,obj.matrix);
    mesh.setColorAt(i,p.tint);
  }
  mesh.name=name;
  mesh.computeBoundingSphere();
  scene.add(mesh);
  return mesh;
}

// Distant farmhouses share a single draw call, including the two parish towers.
function villages(scene,ground,random) {
  const positions=[],colors=[];
  const cube=new T.BoxGeometry().toNonIndexed().attributes.position;
  const local=new T.Vector3();
  for(const [index,[cx,cz]] of hamlets.entries()) {
    const street=random()*Math.PI;
    for(let i=-2;i<=2;i++) for(let j=-2;j<=2;j++) {
      if(i*i+j*j>5 || ((i||j)&&random()<.45)) continue;
      const dx=i*24+random()*5,dz=j*24+random()*6;
      const x=cx+dx*Math.cos(street)-dz*Math.sin(street);
      const z=cz+dz*Math.cos(street)+dx*Math.sin(street);
      const {y,d}=ground(x,z);
      if(d<76) continue;
      const angle=street+random()*.27+(random()>.65?Math.PI/2:0);
      const church=!i&&!j&&index<2;
      const w=church?11:8+random()*5,l=church?19:11+random()*6,h=church?10:5+random()*3;
      function part(u,v,t,width,height,length,color,shape='box') {
        const c=new T.Color(color);
        for(let n=0;n<cube.count;n++) {
          local.fromBufferAttribute(cube,n);
          if(local.y>0 && shape!=='box') {
            local.x=0;
            if(shape==='spire') local.z=0;
          }
          const ox=local.x*width+u,oz=local.z*length+t;
          positions.push(x+Math.cos(angle)*ox-Math.sin(angle)*oz,y+v+local.y*height,
            z+Math.sin(angle)*ox+Math.cos(angle)*oz);
          colors.push(...c);
        }
      }
      const plaster=church?0xffedce:random()<.7?0xe4d5b9:0xb59068;
      const roof=church?0x41514f:random()<.45?0x95482d:0x514c46;
      part(0,(h-6)/2,0,w,h+6,l,plaster);
      part(0,h+1.67,0,w+1.6,3.7,l+1.8,roof,'gable');
      if(church) {
        part(0,10,l*.47,5,22,5,plaster);
        part(0,17.5,l*.47,5.05,2,5.05,0x373229);
        part(0,26,l*.47,6.2,11,6.2,roof,'spire');
      } else {
        part(w*.21,h+2,2,1,5.8,1,0x917160);
        part(0,h-1.46,0,w+.48,1.03,l+.55,0x604331);
      }
      for(const sign of [-1,1]) for(const k of [-1,0,1]) {
        part(sign*w*.5,h-2.2,l*k*.29,.12,1.85,1.38,0x323536);
        part(k*w*.29,2.35,sign*l*.5,1.28,1.52,.12,0x393637);
      }
    }
  }
  const geo=new T.BufferGeometry();
  geo.setAttribute('position',new T.Float32BufferAttribute(positions,3));
  geo.setAttribute('color',new T.Float32BufferAttribute(colors,3));
  geo.computeVertexNormals();
  const houses=new T.Mesh(geo,new T.MeshLambertMaterial({vertexColors:true}));
  houses.name='Alpine hamlets';
  scene.add(houses);
}

export function createMeadow(scene,circuit,ground,clock) {
  let seed=712;
  const random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
  const range={value:100};
  const grass=tuft(random),grassMat=breeze(clock,null,.125,range);
  const pines=[],shrubs=[],sections=[];
  const {samples,totalLength}=circuit;
  const ds=totalLength/samples.length;
  const step=Math.ceil(110/ds);
  const inApron=(x,z)=>Math.abs(z)<215 && x>-113 && x<80;
  for(let from=0;from<samples.length;from+=step) {
    const plants=[];
    for(let i=from;i<Math.min(from+step,samples.length);i++) {
      const a=samples[i],b=samples[(i+1)%samples.length];
      if(a.open===0) continue;
      for(const side of [-1,1]) {
        // Place soft clumps on the ruled verge itself, including the banking.
        // Gravel runoffs stay bare. The taller layer starts behind the rails.
        const gravel=a.turn*side<0;
        const forest=a.x>230&&a.z>-70;
        const patch=Math.sin(a.m*.154+side)+Math.sin(a.m*.06+side*4);
        if(!gravel) for(let j=0;j<9;j++) {
          const t=random(),distance=side*(10+random()*14.7);
          const x=T.MathUtils.lerp(a.x+a.rightX*distance,b.x+b.rightX*distance,t);
          const z=T.MathUtils.lerp(a.z+a.rightZ*distance,b.z+b.rightZ*distance,t);
          if(inApron(x,z)) continue;
          const y=T.MathUtils.lerp(a.y+a.bank*distance,b.y+b.bank*distance,t);
          const h=(.19+.27*random()+.055*patch)*(Math.abs(distance)<a.wall ? .62 : 1.4);
          const tint=new T.Color(random()<.16?0xffcf69:0xf4fad5).multiplyScalar(.58+random()*.6);
          plants.push({x,y,z,h,tint,width:.36+random()*.54,angle:random()*6.28});
        }
        for(const pine of [false,true]) {
          const density=pine ? (forest ? .43 : .12) : (forest ? .81 : .39);
          if(random()>density*(1+.41*patch)) continue;
          const offset=side*((pine?24:22)+random()*(pine?9:7));
          const x=a.x+offset*a.rightX,z=a.z+offset*a.rightZ;
          if(inApron(x,z)) continue;
          const g=ground(x,z);
          if(g.d<21) continue;
          const y=Math.abs(offset)<25?a.y+a.bank*offset:g.y;
          const h=pine?7+random()*11:1.1+random()*2.7;
          const width=h*(pine ? .72+.52*random() : 1.05+.67*random());
          const tint=new T.Color(random()<.4?0xf8ffc5:0xd4efec).multiplyScalar(.64+random()*.64);
          (pine?pines:shrubs).push({x,y:y-.19,z,h,width,tint,angle:random()*6.28});
        }
      }
    }
    if(!plants.length) continue;
    sections.push(batch(scene,'Flowering verge',grass,grassMat,plants,random));
  }
  // Keep adjacent trees together so both cameras and the shadow pass can
  // reject whole stretches of woods. Share all vertex buffers and textures.
  const woods=[];
  for(const [plants,pine] of [[pines,true],[shrubs,false]]) {
    const geometry=crown(random,pine);
    const material=breeze(clock,spray(random,pine),pine ? .009 : .035,range);
    const size=Math.ceil(plants.length/(pine?7:5));
    for(let i=0;i<plants.length;i+=size) {
      const mesh=batch(scene,pine?'Norway spruce':'Understory',geometry,material,plants.slice(i,i+size),random);
      mesh.castShadow=pine;
      woods.push({mesh,coverage:pine?[.3,.6,1,1]:[0,.46,.84,1]});
    }
  }
  villages(scene,ground,random);

  return (level,focusPoints=[])=>{
    range.value=[0,55,82,110][level];
    for(const {mesh,coverage} of woods) {
      mesh.count=Math.round(mesh.instanceMatrix.count*coverage[level]);
      mesh.visible=mesh.count>0;
    }
    for(const mesh of sections) {
      const {center,radius}=mesh.boundingSphere;
      mesh.visible=level>0 && focusPoints.some(p=>center.distanceToSquared(p)<(radius+range.value+10)**2);
      mesh.count=Math.round(mesh.instanceMatrix.count*[0,.34,.7,1][level]);
    }
  };
}
