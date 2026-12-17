import * as THREE from 'three';

function repeat(texture, color = true) {
  if (color) texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 8;
  return texture;
}

function artwork(width,height,draw) {
  const canvas=document.createElement('canvas');
  canvas.width=width;
  canvas.height=height;
  draw(canvas.getContext('2d'),width,height);
  return repeat(new THREE.CanvasTexture(canvas));
}

// Tileable multi-scale noise. One channel for water coverage, one for fine grain.
function moistureMap() {
  let seed=7391;
  function random() {
    seed=Math.imul(seed,1664525)+1013904223|0;
    return (seed>>>0)/4294967296;
  }
  const data=new Uint8Array(256*256*2);
  for(let i=1;i<data.length;i+=2) data[i]=random()*255;
  for(const [n,gain] of [[4,110],[8,68],[16,34],[32,20],[128,20]]) {
    const field=Float32Array.from({length:n*n},random);
    const at=(x,y)=>field[(x%n)+n*(y%n)];
    for(let y=0;y<256;y++) for(let x=0;x<256;x++) {
      const u=x*n/256,v=y*n/256,a=Math.floor(u),b=Math.floor(v);
      const mix=THREE.MathUtils.lerp;
      data[2*(x+256*y)]+=gain*mix(mix(at(a,b),at(a+1,b),u-a),mix(at(a,b+1),at(a+1,b+1),u-a),v-b);
    }
  }
  const map=new THREE.DataTexture(data,256,256,THREE.RGFormat);
  map.generateMipmaps=true;
  map.magFilter=THREE.LinearFilter;
  map.minFilter=THREE.LinearMipMapLinearFilter;
  map.needsUpdate=true;
  return repeat(map,false);
}

function wetAsphalt(map,normalMap,uniforms) {
  const material=new THREE.MeshStandardMaterial({map,normalMap,normalScale:new THREE.Vector2(.32,.32)});
  material.onBeforeCompile=shader=>{
    Object.assign(shader.uniforms,uniforms);
    shader.vertexShader=`
      attribute vec3 roadCoord;
      varying vec3 road;
      varying vec4 reflectionCoord;
      uniform mat4 roadMatrix;
    `+shader.vertexShader.replace('#include <begin_vertex>',`
      #include <begin_vertex>
      road=roadCoord;
      reflectionCoord=roadMatrix*vec4(position,1.);
    `);
    shader.fragmentShader=`
      varying vec3 road;
      varying vec4 reflectionCoord;
      uniform sampler2D noiseMap;
      uniform sampler2D reflectionMap;
      uniform float wetness;
      uniform float useReflection;
    `+shader.fragmentShader
      .replace('#include <map_fragment>',`
        #include <map_fragment>
        vec2 coord=road.xy;
        vec2 grain=texture2D(noiseMap,coord*vec2(.13,.074)).rg;
        float broad=texture2D(noiseMap,coord*vec2(.036,.016)).r;
        float rain=grain.r*.60+broad*.40+.08*(grain.g-.5);
        float lane=abs(coord.x-road.z+grain.r*.36-.18);
        float racing=1.-smoothstep(.95,2.8,lane);
        vec2 streak=texture2D(noiseMap,vec2(lane*1.34,coord.y*.022)).rg;
        float rubber=(1.-smoothstep(.15,.74,abs(lane-.91)))*(.35+.6*streak.r+.3*streak.g);
        float pools=smoothstep(.56,.626,rain-.079*racing)*wetness;
        float damp=clamp(wetness*(.53+rain*.62-.34*racing)+pools*.35,.04,1.);
        float seams=smoothstep(.014,.047,abs(abs(coord.x)-3.93));
        diffuseColor.rgb*=vec3(.95,.98,1.)*(.81-.38*damp)*(1.-.4*rubber)*(.68+.32*seams);
        // Weathered side stripes, painted starting slots and chequered timing strip.
        float x=abs(coord.x);
        float aa=clamp(fwidth(x)*.6,.003,.2);
        float paint=1.-smoothstep(.1-aa,.1+aa,abs(x-7.71));
        if(coord.y>-181. && coord.y<3.2){
          float dx=abs(x-2.3);
          float dz=mod(coord.y+6.,12.)-6.;
          float ends=step(abs(dz-2.95),.068)*step(dx,1.55);
          float arms=step(abs(dx-1.5),.054)*step(abs(dz-2.22),.8);
          float rear=step(abs(dx-1.5),.054)*step(abs(dz+2.),.51);
          paint=max(paint,max(max(ends,arms),rear));
        }
        if(abs(coord.y-5.)<.53 && x<7.6) {
          float tile=mod(floor(coord.x/.47)+floor((coord.y-5.)/.47),2.);
          paint=max(tile,step(.46,abs(coord.y-5.)));
        }
        float wear=clamp(1.08-.42*rubber-.44*grain.g+(.52-grain.r)*.8,.08,.98);
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.68,.686,.657),paint*wear);
      `)
      .replace('#include <roughnessmap_fragment>',`
        float roughnessFactor=clamp(.81-.52*damp-.19*pools+.065*rubber+.07*paint,.075,.89);
      `)
      .replace('#include <normal_fragment_maps>',`
        vec3 micro=texture2D(normalMap,vNormalMapUv).xyz*2.-1.;
        micro.xy*=normalScale*(1.-.83*pools);
        // A thin film bends the ray before it reaches the aggregate. UVs repeat every 5.2 metres.
        if(pools>.015) {
          vec3 ray=transpose(tbn)*refract(-normalize(vViewPosition),normalize(tbn[2]),1./1.333);
          vec2 shift=ray.xy*(.006/5.2)*pools/max(.1,-ray.z);
          vec3 bottom=texture2D(map,vMapUv+shift).rgb;
          diffuseColor.rgb=mix(diffuseColor.rgb,bottom*vec3(.36,.40,.43),.52*pools*(1.-paint));
        }
        normal=normalize(tbn*micro);
      `)
      .replace('#include <opaque_fragment>',`
        float straight=1.-smoothstep(155.,240.,abs(coord.y));
        float coverage=max(straight,1.-smoothstep(12.,41.,length(vViewPosition)));
        if(useReflection>.5 && coverage>0. && reflectionCoord.w>.1) {
          vec2 uv=reflectionCoord.xy/reflectionCoord.w;
          uv+=(micro.xy*.042+vec2(grain.r-.5,grain.g-.5)*.018)*(1.-.82*pools);
          vec2 bounds=smoothstep(vec2(0.),vec2(.06),min(uv,1.-uv));
          vec3 reflected=texture2D(reflectionMap,uv).rgb;
          float fresnel=pow(1.-clamp(dot(normal,normalize(vViewPosition)),0.,1.),3.);
          float reflectivity=(.065+.49*fresnel)*damp*damp+.32*pools;
          reflectivity*=mix(.44,1.,smoothstep(.31,.58,rain-.085*racing));
          outgoingLight=mix(outgoingLight,reflected,clamp(reflectivity*coverage*bounds.x*bounds.y,0.,.89));
        }
        #include <opaque_fragment>
      `);
  };
  return material;
}

// All strips and walls follow the same road cross section. Pack each material's
// quads together to avoid treating each kerb or fence segment as a draw call.
class Strip {
  position=[];
  uv=[];
  color=[];
  index=[];
  constructor(material) { this.material=material; }
  quad(a,b,c,d,u=1,v=1,base=0,color=0xffffff,v0=0) {
    const i=this.position.length/3;
    this.position.push(...a,...b,...c,...d);
    this.uv.push(base,v0,base+u,v0,base,v0+v,base+u,v0+v);
    const tint=new THREE.Color(color);
    for(let j=0;j<4;j++) this.color.push(tint.r,tint.g,tint.b);
    this.index.push(i,i+1,i+2,i+2,i+1,i+3);
  }
  add(root) {
    const geo=new THREE.BufferGeometry();
    for(const [key,size] of [['position',3],['uv',2],['color',3]]) {
      geo.setAttribute(key,new THREE.Float32BufferAttribute(this[key],size));
    }
    geo.setIndex(this.index);
    geo.computeVertexNormals();
    this.material.vertexColors=true;
    this.material.side=THREE.DoubleSide;
    const mesh=new THREE.Mesh(geo,this.material);
    mesh.receiveShadow=true;
    root.add(mesh);
    return mesh;
  }
}

const xyz=(s,d,h=0)=>[s.x+d*s.rightX,s.y+s.bank*d+h,s.z+d*s.rightZ];

function ribbon(root,{samples,totalLength},material) {
  const positions=[],uv=[],indices=[],coords=[];
  const n=samples.length;
  // Signed distance is continuous across start/finish for grid and reflection.
  for(let i=0;i<=n;i++){
    const s=samples[(i+Math.floor(n/2))%n],m=(i-Math.ceil(n/2))/n*totalLength;
    for(const x of [-8,0,8]){
      positions.push(...xyz(s,x));
      uv.push(x/5.2,m/5.2);
      coords.push(x,m,s.line);
    }
    if(i<n) for(let j=i*3;j<i*3+2;j++) indices.push(j,j+1,j+3,j+3,j+1,j+4);
  }
  const geo=new THREE.BufferGeometry();
  geo.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  geo.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  geo.setAttribute('roadCoord',new THREE.Float32BufferAttribute(coords,3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  const mesh=new THREE.Mesh(geo,material);
  mesh.receiveShadow=true;
  mesh.name='Falkenwald • asphalt';
  root.add(mesh);
  return mesh;
}

function signage(theme) {
  const face=artwork(1536,128,(ctx,w,h)=>{
    ctx.fillStyle=theme===0?'#17212b':theme===1?'#d73620':'#f7f3e8';
    ctx.fillRect(0,0,w,h);
    ctx.fillStyle=theme===2?'#25292e':'#faf7f0';
    ctx.textAlign='center';
    ctx.font='italic 900 89px Arial, sans-serif';
    if(theme===0) ctx.fillText('FALKENWALD   RING',w/2,97);
    else for(const x of [505,1031]) ctx.fillText(theme===1?'R O T W E R K':'NORDKAMM',x,97,455);
    ctx.fillStyle=theme===1?'#201f24':'#ef462d';
    for(const edge of [0,w-216]) for(let i=0;i<3;i++){
      const x=edge+i*61;
      ctx.beginPath();
      ctx.moveTo(x,128);ctx.lineTo(x+68,0);ctx.lineTo(x+105,0);ctx.lineTo(x+37,128);
      ctx.fill();
    }
  });
  return new THREE.MeshStandardMaterial({map:face,roughness:.48});
}

function perimeter(root,circuit,map,normalMap,grass) {
  const metal=new THREE.MeshStandardMaterial({color:0x879398,metalness:.63,roughness:.43});
  const rail=new Strip(metal.clone());
  const wall=new Strip(new THREE.MeshStandardMaterial({color:0x94989a,roughness:.68}));
  const apron=new Strip(new THREE.MeshStandardMaterial({map,color:0xb1b4bb,roughness:.57}));
  const verge=new Strip(new THREE.MeshStandardMaterial({map:grass,color:0x899047,roughness:.91}));
  const gravel=new Strip(new THREE.MeshStandardMaterial({map,color:0xffc797,normalMap,roughness:.9}));
  gravel.material.color.multiplyScalar(2.85);
  const curb=new Strip(new THREE.MeshStandardMaterial({normalMap,roughness:.42,normalScale:new THREE.Vector2(.23,.23)}));
  const signs=[0,1,2].map(i=>new Strip(signage(i)));
  const wire=artwork(512,512,ctx=>{
    ctx.lineWidth=1.55;
    ctx.strokeStyle='#4b5254';
    for(let x=-512;x<=1024;x+=21.3333) for(const dir of [-1,1]) {
      ctx.beginPath();ctx.moveTo(x,0);ctx.lineTo(x+dir*512,512);ctx.stroke();
    }
    ctx.lineWidth=5;
    for(const y of [3,256,509]){ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(512,y);ctx.stroke();}
  });
  const fence=new Strip(new THREE.MeshBasicMaterial({map:wire,transparent:true,depthWrite:false,opacity:.78}));
  const posts=[],{samples,totalLength}=circuit,n=samples.length,ds=totalLength/n;
  for(const side of [-1,1]) {
    let run=0;
    for(let i=0;i<n;i++) {
      const a=samples[i],b=samples[(i+1)%n];
      const start=a.open===0, guard=a.wall*side, next=b.wall*side;
      const kerb=a.turn!==0;
      const surface=kerb && a.turn!==side ? gravel : verge;
      const edge=kerb?9.25:8;
      const outer=start ? (side===-1 ? 25:14) : edge;
      if(start) apron.quad(xyz(a,side*8),xyz(a,side*outer),xyz(b,side*8),xyz(b,side*outer),
        (outer-8)/5.2,ds/5.2,0,0xffffff,a.m/5.2);
      if(outer<25) {
        const texScale=surface===gravel?3.5:7;
        surface.quad(xyz(a,side*outer),xyz(a,side*25),xyz(b,side*outer),xyz(b,side*25),
          (25-outer)/texScale,ds/texScale,0,0xffffff,a.m/texScale);
      }
      if(kerb) {
        const profile=[[8,.002],[8.86,.092],[9.25,0]];
        for(let j=0;j<2;j++) {
          const [x,h]=profile[j],[y,k]=profile[j+1];
          curb.quad(xyz(a,x*side,h),xyz(a,y*side,k),xyz(b,x*side,h*.69),xyz(b,y*side,k*.69),
            1,1,0,(run%2)?0xeae5d9:0xb31e15);
        }
        curb.quad(xyz(b,8*side),xyz(b,8.86*side,.092),xyz(b,9.25*side),xyz(b,9.25*side),1,1,0,0x777575);
        run++;
      }
      // Cast-in-place concrete in the pit area, profiled galvanised rail elsewhere.
      const concrete=Math.min(a.m,totalLength-a.m)<268;
      const distance=ds*(1-side*(a.turn||0)*a.wall/100);
      if(concrete) {
        wall.quad(xyz(a,guard,-.07),xyz(b,next,-.07),xyz(a,guard,1.05),xyz(b,next,1.05),1,1,0,
          i%2 ? 0xe1e1df : 0xeeeeed);
        wall.quad(xyz(a,guard,1.05),xyz(b,next,1.05),xyz(a,guard+side*.4,1.05),xyz(b,next+side*.4,1.05));
      } else {
        const profile=[.16,.29,.51,.72,.94];
        for(let k=0;k<4;k++){
          const out=side*.13*(k%2),back=side*.13-out;
          rail.quad(xyz(a,guard+out,profile[k]),xyz(b,next+out,profile[k]),
            xyz(a,guard+back,profile[k+1]),xyz(b,next+back,profile[k+1]),1,1,0,k%2?0xffffff:0xb8bcbc);
        }
      }
      const fenced=concrete || a.turn*side<=0;
      if(fenced) {
        const low=concrete?1.05:.94;
        fence.quad(xyz(a,guard+side*.32,low),xyz(b,next+side*.32,low),
          xyz(a,guard+side*.32,3.74),xyz(b,next+side*.32,3.74),distance/2.8,1,a.m/2.8);
      }
      if(i%2===0) posts.push([a,guard+side*.32,fenced?3.8:1.02]);
      const panel=Math.floor(i/5);
      if((concrete || a.turn*side<0) && panel%6!==5) {
        const sign=signs[Math.floor(panel/3)%3];
        const from=xyz(a,guard-side*.035,.11),to=xyz(b,next-side*.035,.11);
        const topA=xyz(a,guard-side*.035,.97),topB=xyz(b,next-side*.035,.97);
        if(side<0) sign.quad(from,to,topA,topB,.2,1,(i%5)*.2);
        else sign.quad(to,from,topB,topA,.2,1,(4-i%5)*.2);
      }
    }
  }
  for(const strip of [rail,wall,apron,verge,gravel,curb,fence,...signs]) strip.add(root);
  const batch=new THREE.InstancedMesh(new THREE.BoxGeometry(.1,1,.12),metal,posts.length);
  const part=new THREE.Object3D();
  posts.forEach(([s,d,height],i)=>{
    part.position.set(...xyz(s,d,height*.5));
    part.rotation.y=-s.heading;
    part.scale.y=height;
    part.updateMatrix();
    batch.setMatrixAt(i,part.matrix);
  });
  root.add(batch);
}

function brakingBoards(root,{samples,corners,totalLength}) {
  for(const mark of [150,100,50]) {
    const map=artwork(256,160,(ctx,w,h)=>{
      ctx.fillStyle='#f2f3e8';ctx.fillRect(0,0,w,h);
      ctx.fillStyle='#1c2428';ctx.textAlign='center';
      ctx.font='900 124px Arial';ctx.fillText(String(mark),128,125);
      ctx.fillRect(0,0,256,8);
    });
    const turns=corners.filter((c,i)=>c.start-(corners[i-1]?.end??0)>mark-22);
    const boards=new THREE.InstancedMesh(new THREE.PlaneGeometry(2.18,1.36),new THREE.MeshStandardMaterial({map}),turns.length);
    const obj=new THREE.Object3D();
    turns.forEach((turn,i)=>{
      const s=samples[Math.round((turn.start-mark)*samples.length/totalLength)];
      obj.position.set(...xyz(s,-turn.sign*(s.wall-.96),2.12));
      obj.rotation.y=-s.heading+turn.sign*.26;
      obj.updateMatrix();
      boards.setMatrixAt(i,obj.matrix);
    });
    root.add(boards);
  }
}

function timingBridge(root) {
  const frame=new THREE.MeshStandardMaterial({color:0x30393d,metalness:.53,roughness:.42});
  const box=(w,h,d,x,y,z,mat=frame)=>{
    const mesh=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),mat);
    mesh.position.set(x,y,z-21);
    mesh.receiveShadow=mesh.castShadow=true;
    root.add(mesh);
  };
  for(const side of [-1,1]){
    box(.62,8.5,.81,14.5*side,4.25,0);
    box(.96,1.8,1.18,14.5*side,.9,0);
  }
  box(29.9,2.46,1.23,0,7.51,0);
  const face=new THREE.Mesh(new THREE.PlaneGeometry(29.98,2.49),signage(0));
  face.position.set(0,7.51,-20.375);
  root.add(face);
  const lamps=[];
  box(4.35,1.09,.65,0,5.74,0);
  for(let i=0;i<3;i++) {
    const light=new THREE.MeshBasicMaterial({color:0x3d4444,toneMapped:false});
    lamps.push(light);
    for(const x of [-.245,.245]){
      const lamp=new THREE.Mesh(new THREE.CircleGeometry(.199,16),light);
      lamp.position.set((i-1)*1.25+x,5.74,-20.66);
      root.add(lamp);
    }
  }
  return lamps;
}

export function populateTrackScene(scene,circuit) {
  const root=new THREE.Group();
  root.name='Falkenwald Ring';
  const loader=new THREE.TextureLoader();
  // Cap runtime albedo and normal textures at 2K (~43 MiB together with mipmaps).
  const asphalt=(name,color)=>{
    const bitmap=document.createElement('canvas');
    bitmap.width=bitmap.height=2048;
    const texture=repeat(new THREE.CanvasTexture(bitmap),color);
    const ctx=bitmap.getContext('2d');
    ctx.fillStyle=color?'#56575a':'#8080ff';
    ctx.fillRect(0,0,2048,2048);
    new THREE.ImageLoader().load('/textures/'+name+'.jpg',image=>{
      ctx.drawImage(image,0,0,2048,2048);
      texture.needsUpdate=true;
    });
    return texture;
  };
  const map=asphalt('asphalt',true);
  const normal=asphalt('asphalt-normal',false);
  const grass=repeat(loader.load('/textures/grass.jpg'));
  const uniforms={noiseMap:{value:moistureMap()},wetness:{value:1},reflectionMap:{value:null},
    roadMatrix:{value:new THREE.Matrix4()},useReflection:{value:0}};
  const road=ribbon(root,circuit,wetAsphalt(map,normal,uniforms));
  perimeter(root,circuit,map,normal,grass);
  brakingBoards(root,circuit);
  const lamps=timingBridge(root);
  scene.add(root);
  return scene.userData.track={root,lamps,road,
    update(timeSeconds,wetness=1){uniforms.wetness.value=wetness;},
    setReflection(texture,matrix) {
      uniforms.reflectionMap.value=texture;
      uniforms.useReflection.value=texture ? 1 : 0;
      if(matrix) uniforms.roadMatrix.value.copy(matrix);
    },
  };
}
