// A shared stand mask keeps clearings, understory shade and canopy on the same hills.
import * as T from 'three';
import {isVillage} from './meadow.js';

const {smoothstep}=T.MathUtils;
export function standCover(x,z,n){
  if(isVillage(x,z))return 0;
  const shelter=smoothstep(x,170,415)*smoothstep(z,-90,135);
  const mass=n(x,z,228)+.48*n(x,z,72)+.21*n(x,z,27)+.085*n(x,z,12);
  return smoothstep(mass+.31*shelter,-.19,.43);
}

export function woodland(scene,trees,clock,rng,n,ground,range){
  const groups=trees.map(()=>[]);
  function tree(x,y,z,cover,ridge){
    const broad=n(x+80,z,102)+.48*n(x,z,32)>.37+(ridge?.22:0);
    const type=rng()<.08?2:rng()<(broad?.82:.13)?1:0;
    const growth=.78+.36*cover+.21*n(x,z,53);
    const h=[16,12,5][type]*growth*(.7+.53*rng());
    const warm=n(x-20,z,61)*.23+rng()*.15;
    const gain=(.78+.45*rng())*(1.07-.28*cover);
    const tint=type===1?new T.Color(2.26+warm,2.18,1.53-warm):new T.Color(1.53+warm,1.94,1.88-warm);
    groups[type].push({x,y,z,h,tint:tint.multiplyScalar(gain),angle:rng()*Math.PI,
      width:h*(type===1?.85:.73)*(.84+.4*rng()),rank:rng(),ridge});
  }

  // Jitter prevents rows while retaining the negative space of pastures and villages.
  for(let i=-440;i<1320;i+=5.9)for(let j=-940;j<820;j+=5.9){
    const x=i+rng()*5.9,z=j+rng()*5.9,cover=standCover(x,z,n);
    if(!cover||rng()>cover*.93)continue;
    const {d,y}=ground(x,z);
    if(d<30||rng()>smoothstep(d,30,53))continue;
    tree(x,y-.65,z,cover,false);
  }

  // Root the skyline directly on the coarse triangles, even on steep slopes.
  const p=range.attributes.position,idx=range.index.array;
  const a=new T.Vector3(),b=new T.Vector3(),c=new T.Vector3(),root=new T.Vector3();
  for(let i=0;i<idx.length;i+=3){
    a.fromBufferAttribute(p,idx[i]);
    const r=Math.hypot(a.x-430,a.z+70);
    if(r<831||r>1980)continue;
    b.fromBufferAttribute(p,idx[i+1]);c.fromBufferAttribute(p,idx[i+2]);
    const count=r<1310?5:3;
    for(let j=0;j<count;j++){
      const u=Math.sqrt(rng()),v=rng();
      root.copy(a).multiplyScalar(1-u).addScaledVector(b,u*(1-v)).addScaledVector(c,u*v);
      const {x,y,z}=root;
      if(y<4||Math.max(Math.abs(x-440),Math.abs(z+60))<880)continue;
      const cover=standCover(x,z,n);
      if(rng()<cover*.83)tree(x,y-1.4,z,cover,true);
    }
  }

  const batches=[],obj=new T.Object3D();
  trees.forEach((map,type)=>{
    const mat=new T.MeshBasicMaterial({map,side:T.DoubleSide,alphaTest:.24});
    mat.onBeforeCompile=s=>{
      s.uniforms.windClock=clock;
      s.fragmentShader='varying float crownLight;\n'+s.fragmentShader.replace('#include <map_fragment>',`
        #include <map_fragment>
        diffuseColor.rgb=(diffuseColor.rgb*1.75+vec3(.009,.014,.013))*crownLight;
        diffuseColor.a*=1.+.58*smoothstep(130.,740.,gl_FragCoord.z/gl_FragCoord.w);
      `);
      s.vertexShader='uniform float windClock;varying float crownLight;\n'+s.vertexShader.replace('#include <begin_vertex>',`
        vec3 transformed=position;
        vec3 base=instanceMatrix[3].xyz;
        transformed.x+=uv.y*uv.y*.009*sin(1.55*windClock+base.x+.17*base.z);
        float rim=dot(normalize(instanceMatrix[0].xz),vec2(.868,-.496))*(uv.x-.5);
        crownLight=.45+.86*uv.y+.62*rim;
      `);
    };
    for(const ridge of [false,true]){
      const list=groups[type].filter(t=>t.ridge===ridge).sort((a,b)=>a.rank-b.rank);
      const planes=ridge?1:2;
      const geometry=new T.PlaneGeometry(1,1,1,ridge?1:2).translate(0,.5,0);
      const mesh=new T.InstancedMesh(geometry,mat,list.length*planes);
      let index=0;
      for(const {x,y,z,h,width,angle,tint} of list){
        obj.position.set(x,y,z);
        obj.scale.set(width,h,1);
        for(let i=0;i<planes;i++){
          // Far cards face the valley. Near crowns splay slightly for high cameras.
          obj.rotation.set(ridge?0:i?.16:-.16,ridge?Math.atan2(430-x,-70-z):angle+i*Math.PI/2,0,'YXZ');
          obj.updateMatrix();
          mesh.setMatrixAt(index,obj.matrix);mesh.setColorAt(index++,tint);
        }
      }
      mesh.computeBoundingSphere();
      mesh.name=ridge?'Foothill canopy':'Mixed woodland';
      scene.add(mesh);
      batches.push({mesh,planes,count:list.length,coverage:ridge?[0,.44,.81,1]:[.38,.64,.91,1]});
    }
  });
  return level=>{
    for(const {mesh,planes,count,coverage} of batches){
      mesh.count=planes*Math.round(count*coverage[level]);
      mesh.visible=mesh.count>0;
    }
  };
}
