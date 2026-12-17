// Falkenwald Ring / west paddock and east grandstand, in metres.
import * as T from 'three';
import {person} from './people.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Reflector } from 'three/addons/objects/Reflector.js';

const chalk = 0xe4e5e1, silver = 0xabb4ba, black = 0x191d21, slate = 0x394149;
const red = 0xc42522, amber = 0xffbc30, concrete = 0x898986;
const V = (x,y,z) => new T.Vector3(x,y,z);
const teams = [
  ['KERN   SPORT','#f4f5f2','#121519',0xd8e149],
  ['V E L O C E','#b32122','#ffffff',red],
  ['W / WERK','#172436','#ffffff',0x2496cc],
  ['NORD   OIL','#e9ba29','#151721',amber],
  ['HAUSEN','#151b20','#fafafa',0xdee2da],
  ['RIVA   GT','#264739','#f4f3ec',0x239d76],
];

function canvasMap(size, paint) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  paint(canvas.getContext('2d'), size);
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = 8;
  return map;
}

// Single atlas for painted boards, bay numbers, timing screens and team flags.
function signage() {
  const tiles = new Map();
  const map = canvasMap(2048, ctx => {
    function tile(name, bg, paint, width=512) {
      const offset = tiles.size * 512;
      const x = offset%2048, y = Math.floor(offset/2048)*128;
      ctx.save();
      ctx.translate(x,y);
      ctx.fillStyle=bg;
      ctx.fillRect(0,0,width,128);
      paint();
      ctx.restore();
      tiles.set(name,[ (x+2)/2048,1-(y+126)/2048,(x+width-2)/2048,1-(y+2)/2048 ]);
    }
    function title(text, color, x, y, size, maxWidth, style='italic 900') {
      ctx.fillStyle=color;
      ctx.font=style+' '+size+'px Arial, sans-serif';
      ctx.textAlign='center';
      ctx.textBaseline='middle';
      ctx.fillText(text,x,y,maxWidth);
    }
    for (const [team,bg,fg] of teams) tile(team,bg,() => title(team,fg,256,68,87,436));
    for(let n=1;n<=32;n++) tile(n,'#171c20',() => {
      ctx.fillStyle='#cf2826';
      ctx.fillRect(0,0,15,128);
      title(String(n).padStart(2,'0'),'#fafafa',102,70,107,153);
    },192);
    tile('timing','#0b0e12',() => {
      title('FREE PRACTICE','#f4be43',256,25,35,430,'bold');
      title('PIT   OPEN','#67fdaa',256,83,75,432,'bold');
    });
    tile('telemetry','#101820',()=>{
      title('PRACTICE     /     SECTORS', '#bfe9f8',117,12,12,205,'bold');
      for(let i=0;i<7;i++){
        const row=27+i*15;
        ctx.fillStyle=i===2?'#13685a':i%2?'#273746':'#19252f';
        ctx.fillRect(4,row-7,225,13);
        title(['04','14','85','23','27','01','03'][i],'#fdd650',18,row,11,24,'bold');
        title('1:4'+(5+i*.197).toFixed(3),'#ffffff',66,row,11,70,'bold');
        for(let j=0;j<3;j++){
          ctx.fillStyle=['#5dd4af','#e4c443','#a476ef'][(i*j+i)%3];
          ctx.fillRect(104+41*j,row-3,24+10*Math.cos(i+3*j),6);
        }
      }
    },234);
    tile('control','#d92223',() => title('RACE CONTROL','#fff',256,68,78,440,'900'));
    tile('ring','#1c2329',() => {
      title('FALKENWALD','#ffffff',256,49,77,475);
      title('R  I  N  G','#f6f6f6',256,104,40,230,'bold');
      ctx.fillStyle='#d82a26';
      ctx.fillRect(20,97,144,9);
      ctx.fillRect(348,97,144,9);
    });
    tile('club','#262e35',() => title('PADDOCK   CLUB','#e6e5e1',256,68,68,445,'bold'));
    tile('service','#fcfcfc',() => title('MEDICAL','#cf2924',256,68,81,448,'900'));
    tile('speed','#fafafa',()=>{
      ctx.strokeStyle='#ce2021';
      ctx.lineWidth=14;
      ctx.beginPath();
      ctx.arc(64,64,54,0,2*Math.PI);
      ctx.stroke();
      title('60','#131619',64,69,64,80,'900');
    },128);
    tile('graphic','#da2926',() => {
      ctx.transform(1,0,-.55,1,0,0);
      ctx.fillStyle='#f6f6f6';
      for (let i=0;i<4;i++) ctx.fillRect(138+i*100,17,69-i*9,94);
    });
  });
  return {map,tiles};
}

// Capture the real east stand once. Alpha leaves the sky visible above the
// canopy and through the trusses. Independent of car/camera count thereafter.
function standImage(renderer, east) {
  const target=new T.WebGLRenderTarget(2048,192,{
    generateMipmaps:true, minFilter:T.LinearMipmapLinearFilter,
  });
  const capture=new T.Scene();
  const camera=new T.OrthographicCamera(-112,112,10.5,-10.5,.1,70);
  camera.position.set(0,10.5,-5);
  camera.lookAt(28,10.5,-5);
  const sun=new T.DirectionalLight(0xffedcf,2.9);
  sun.position.set(350,280,-200);
  capture.add(east,sun,new T.HemisphereLight(0xe4efff,0xadb298,2.7));
  const color=renderer.getClearColor(new T.Color());
  const alpha=renderer.getClearAlpha();
  const old=renderer.getRenderTarget();
  const face=renderer.getActiveCubeFace(), level=renderer.getActiveMipmapLevel();
  try {
    renderer.setClearColor(0,0);
    renderer.setRenderTarget(target);
    renderer.render(capture,camera);
  } finally {
    renderer.setRenderTarget(old,face,level);
    renderer.setClearColor(color,alpha);
  }
  return target.texture;
}

// One vertical projection for both galleries. The road uses its own horizontal mirror.
function facadeMirror(scene) {
  const mirror=new Reflector(new T.PlaneGeometry(1,1),{textureWidth:1024,textureHeight:512,multisample:0});
  mirror.rotation.y=Math.PI/2;
  mirror.position.set(-28.32,0,0);
  mirror.updateMatrixWorld();
  const inverse=mirror.matrixWorld.clone().invert();
  const bounds=new T.Box3(V(-30,5,-119),V(-24,18,131));
  const clip=new T.Frustum(),matrix=new T.Matrix4();
  const uniforms={
    facadeImage:{value:mirror.getRenderTarget().texture},
    facadeMatrix:{value:new T.Matrix4()},facadeWeight:{value:0},
  };
  function capture(renderer,camera,quality,panels){
    uniforms.facadeWeight.value=0;
    const distance=bounds.distanceToPoint(camera.position);
    if(quality<2||camera.position.x<=-27.9||distance>130)return;
    camera.updateMatrixWorld();
    clip.setFromProjectionMatrix(matrix.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
    if(!clip.intersectsBox(bounds))return;
    const shadows=renderer.shadowMap.needsUpdate;
    renderer.shadowMap.needsUpdate=false;
    scene.userData.track.setReflection(null);
    for(const group of panels)group.visible=false;
    try {
      mirror.onBeforeRender(renderer,scene,camera);
      uniforms.facadeMatrix.value.multiplyMatrices(mirror.material.uniforms.textureMatrix.value,inverse);
      uniforms.facadeWeight.value=1-T.MathUtils.smoothstep(distance,70,130);
    } finally {
      for(const group of panels)group.visible=true;
      renderer.shadowMap.needsUpdate=shadows;
    }
  }
  return {uniforms,capture};
}

function glazing(reflection, mirror, refract=false) {
  const mat=refract ? new T.MeshPhysicalMaterial({
    color:0x91acb8, roughness:.048, transmission:.83, ior:1.51,
    thickness:.031, attenuationColor:0x7195a3, attenuationDistance:.155,
    specularIntensity:1.6, metalness:.08,
  }) : new T.MeshStandardMaterial({
    color:0x627d89, transparent:true, opacity:.64, roughness:.097, metalness:.83,
    depthWrite:false,
  });
  // Replace only the portion of the HDR panorama occluded by the grandstand.
  // Intersect the reflected ray with its elevation at x=25, in world metres.
  // Both paths keep Three's image-based lighting and Fresnel response.
  mat.onBeforeCompile = shader => {
    shader.uniforms.standAtlas=reflection;
    Object.assign(shader.uniforms,mirror.uniforms);
    const env=T.ShaderChunk.envmap_physical_pars_fragment.replace(
      'return envMapColor.rgb * envMapIntensity;',`
      vec3 pane=cameraPosition-transpose(mat3(viewMatrix))*vViewPosition;
      float t=(25.-pane.x)/max(.01,reflectVec.x);
      vec3 hit=pane+t*reflectVec;
      vec2 st=vec2((hit.z+117.)/224.,hit.y/21.);
      vec4 stand=texture2D(standAtlas,st,1.);
      float valid=step(.01,reflectVec.x)*step(0.,t)*step(0.,st.x)*step(st.x,1.)*step(0.,st.y)*step(st.y,1.);
      vec3 radiance=envMapColor.rgb*envMapIntensity;
      return radiance*(1.-stand.a*valid)+stand.rgb*valid;`);
    shader.fragmentShader=`
      uniform sampler2D standAtlas,facadeImage;
      uniform mat4 facadeMatrix;
      uniform float facadeWeight;
    `+shader.fragmentShader
      .replace('#include <envmap_physical_pars_fragment>',env)
      .replace('#include <opaque_fragment>',`
        vec3 worldPane=cameraPosition-transpose(mat3(viewMatrix))*vViewPosition;
        float grazing=1.-clamp(dot(normal,normalize(vViewPosition)),0.,1.);
        vec2 paneUV=fract(vec2(worldPane.z*.5,(worldPane.y-5.63)/4.24));
        float bow=sin(paneUV.x*6.283)*sin(paneUV.y*3.142);
        float facing=smoothstep(.8,.98,inverseTransformDirection(normal,viewMatrix).x);
        float coverage=facing*facadeWeight*smoothstep(-30.3,-29.9,worldPane.x)*(1.-smoothstep(-25.5,-24.9,worldPane.x));
        if(coverage>.001){
          vec4 q=facadeMatrix*vec4(worldPane,1.);
          vec2 uv=q.xy/max(q.w,.001);
          vec2 edge=min(uv,1.-uv);
          coverage*=smoothstep(0.,.025,min(edge.x,edge.y));
          // Small bows in insulated glass perturb straight reflections at each mullion.
          uv+=vec2(.0018*bow,.0008*sin(6.283*paneUV.y));
          vec3 reflected=texture2D(facadeImage,uv).rgb*vec3(.83,.96,1.);
          float film=.30+.48*pow(grazing,2.)+.045*bow;
          outgoingLight=mix(outgoingLight,reflected,coverage*film);
        }
        #ifndef USE_TRANSMISSION
          diffuseColor.a+=.35*pow(grazing,3.);
        #endif
        #include <opaque_fragment>`);
  };
  return mat;
}

// Streaks left by rainwater, mineral aggregate and a soft contact band on
// vertical faces. World mapping keeps texture scale independent of instance size.
function weathered(mat, grain) {
  mat.onBeforeCompile=shader=>{
    shader.uniforms.grainMap={value:grain};
    shader.vertexShader='varying vec3 facade;\n'+shader.vertexShader.replace(
      '#include <begin_vertex>',`
      #include <begin_vertex>
      vec4 p=vec4(transformed,1.);
      #ifdef USE_INSTANCING
        p=instanceMatrix*p;
      #endif
      facade=(modelMatrix*p).xyz;`);
    shader.fragmentShader='varying vec3 facade;uniform sampler2D grainMap;\n'+shader.fragmentShader.replace(
      '#include <color_fragment>',`
      #include <color_fragment>
      vec2 uvNoise=vec2(facade.x+facade.z,facade.y+.15*facade.x-.09*facade.z);
      float fleck=texture2D(grainMap,uvNoise*.147).r;
      float runs=texture2D(grainMap,uvNoise*vec2(.034,.006)).r;
      float foot=smoothstep(.04,.73,facade.y);
      diffuseColor.rgb*=mix(.62,1.,foot)*(.75+fleck*.36+runs*.5);`);
  };
  return mat;
}

// Batch all fixed objects by material. A single indexed atlas mesh holds the signs.
function kit(group, atlas, glass, grain) {
  const batches = new Map();
  const joints=[],moving=[];
  let joint=null;
  // Pivot points stay in world space. Keep moving parts together at the end
  // of each instance buffer so a gesture only uploads the animation data.
  function bind(pivot,angles) {
    joint=pivot?{pivot,angles,matrix:new T.Matrix4(),euler:new T.Euler()}:null;
    if(joint)joints.push(joint);
  }
  const offset=V(0,0,0),matrix=new T.Matrix4();
  function animate(t) {
    for (const j of joints) {
      j.angles(t,j.euler);
      j.matrix.makeRotationFromEuler(j.euler);
      offset.copy(j.pivot).applyMatrix4(j.matrix).negate().add(j.pivot);
      j.matrix.setPosition(offset);
    }
    for(const {mesh,start,parts} of moving) {
      parts.forEach(([base,,j],i)=>mesh.setMatrixAt(start+i,matrix.multiplyMatrices(j.matrix,base)));
      mesh.instanceMatrix.clearUpdateRanges();
      mesh.instanceMatrix.addUpdateRange(start*16,parts.length*16);
      mesh.instanceMatrix.needsUpdate=true;
    }
  }
  const signs={positions:[], uv:[], indices:[]};
  const coat=(metalness,roughness)=>new T.MeshStandardMaterial({metalness,roughness});
  const concreteMat=coat(.025,.81), metal=coat(.55,.36), rubber=coat(.04,.68);
  weathered(concreteMat,grain);
  weathered(metal,grain);
  const light=new T.MeshBasicMaterial({toneMapped:false});
  const cube=new T.BoxGeometry(), round=new T.CylinderGeometry(.5,.5,1,10);
  const slick=new T.LatheGeometry([
    [.242,-.153],[.319,-.153],[.351,-.141],[.366,-.118],[.366,.118],
    [.351,.141],[.319,.153],[.242,.153],[.242,-.153],
  ].map(p=>new T.Vector2(...p)),28);
  const limb=new T.CylinderGeometry(.49,.38,1,6), head=new T.SphereGeometry(.5,7,5);
  const shade = new T.MeshBasicMaterial({
    map:canvasMap(64,ctx=>{
      const g=ctx.createRadialGradient(32,32,2,32,32,32);
      g.addColorStop(0,'#0c1115aa');
      g.addColorStop(.62,'#0c11156c');
      g.addColorStop(1,'#0c111500');
      ctx.fillStyle=g;ctx.fillRect(0,0,64,64);
    }),transparent:true,depthWrite:false,
  });
  const shadowGeo=new T.PlaneGeometry().rotateX(-Math.PI/2);
  const q = new T.Quaternion(), up = V(0,1,0);
  function put(geo,mat,color,x,y,z,w,h,d,rot) {
    const key=geo.uuid+mat.uuid;
    if (!batches.has(key)) batches.set(key,{geo,mat,data:[]});
    const transform = new T.Matrix4().compose(V(x,y,z),rot||q,V(w,h,d));
    batches.get(key).data.push([transform,color,joint]);
  }
  function box(c,x,y,z,w,h,d,mat=concreteMat,rz=0) {
    put(cube,mat,c,x,y,z,w,h,d,rz && new T.Quaternion().setFromAxisAngle(V(0,0,1),rz));
  }
  function rod(c,x,y,z,X,Y,Z,r,mat=metal,geo=cube,depth=r) {
    const axis=V(X-x,Y-y,Z-z);
    const length=axis.length();
    put(geo,mat,c,(X+x)/2,(Y+y)/2,(Z+z)/2,r,length,depth,
        new T.Quaternion().setFromUnitVectors(up,axis.normalize()));
  }
  function ao(x,y,z,w,d) {
    put(shadowGeo,shade,0xffffff,x,y,z,w,1,d);
  }
  // A positive width faces the circuit from the west. The east stand faces west.
  function sign(key,x,y,z,w,h,alongTrack=false) {
    const [l,b,r,t]=atlas.tiles.get(key);
    const i=signs.positions.length/3;
    if(alongTrack) signs.positions.push(x-w/2,y-h/2,z,x+w/2,y-h/2,z,x+w/2,y+h/2,z,x-w/2,y+h/2,z);
    else signs.positions.push(x,y-h/2,z+w/2,x,y-h/2,z-w/2,x,y+h/2,z-w/2,x,y+h/2,z+w/2);
    signs.uv.push(l,b,r,b,r,t,l,t);
    signs.indices.push(i,i+1,i+2,i,i+2,i+3);
  }
  function finish() {
    for (const {geo,mat,data} of batches.values()) {
      const mesh=new T.InstancedMesh(geo,mat,data.length);
      const parts=data.filter(entry=>entry[2]);
      if(parts.length){
        data.sort((a,b)=>Number(!!a[2])-Number(!!b[2]));
        moving.push({mesh,start:data.length-parts.length,parts});
        mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
      }
      data.forEach(([matrix,c],i)=>{
        mesh.setMatrixAt(i,matrix);
        mesh.setColorAt(i,new T.Color(c));
      });
      mesh.castShadow=mesh.receiveShadow=!mat.transparent && mat!==light;
      if(geo.userData.seat) {
        // From the far side of the circuit, the seat banks read as solid terraces.
        const lod=new T.LOD();
        lod.addLevel(mesh,0);
        lod.addLevel(new T.Group(),410,.06);
        group.add(lod);
      } else group.add(mesh);
    }
    if (signs.indices.length) {
      const geo=new T.BufferGeometry();
      geo.setAttribute('position',new T.Float32BufferAttribute(signs.positions,3));
      geo.setAttribute('uv',new T.Float32BufferAttribute(signs.uv,2));
      geo.setIndex(signs.indices);
      geo.computeVertexNormals();
      const mesh=new T.Mesh(geo,new T.MeshStandardMaterial({map:atlas.map,roughness:.47}));
      mesh.receiveShadow=true;
      group.add(mesh);
    }
  }
  return {box,rod,ao,sign,put,glass,metal,light,rubber,round,limb,head,slick,finish,bind,animate};
}

function aggregate(rnd) {
  const grain=canvasMap(512,(ctx,n)=>{
    const image=ctx.createImageData(n,n);
    for(let i=0;i<image.data.length;i+=4) {
      const a=145+(rnd()-.5)*88;
      image.data.set([a,a,a-.5,255],i);
    }
    ctx.putImageData(image,0,0);
    for (let i=0;i<2500;i++) {
      ctx.fillStyle=i%2?'#17171706':'#cccccc05';
      ctx.fillRect(rnd()*n,rnd()*n,rnd()*57,rnd()*28);
    }
  });
  grain.wrapS=grain.wrapT=T.RepeatWrapping;
  return grain;
}

function apron(k,group,grain) {
  const {box,ao,metal}=k;
  const asphalt=grain.clone();
  asphalt.wrapS=asphalt.wrapT=T.RepeatWrapping;
  asphalt.repeat.set(8,39);
  const ground=new T.Mesh(new T.PlaneGeometry(80.9,390),new T.MeshStandardMaterial({
    map:asphalt, color:0xabacad, roughness:.56, metalness:.08,
  }));
  ground.rotation.x=-Math.PI/2;
  ground.position.set(-54.55,.068,0);
  ground.receiveShadow=true;
  group.add(ground);
  box(0x8b8984,-23,.043,20,6,.07,234);
  box(chalk,-19.75,.079,0,.155,.012,390);
  box(amber,-19.53,.08,0,.096,.012,390);
  box(chalk,-14.64,.08,0,.124,.012,390);
  box(0x31343a,-20.1,.08,20,.18,.016,234,metal);
  for(let z=-191;z<190;z+=6) {
    box(chalk,-51,.074,z,15,.01,.096);
    box(chalk,-76,.074,z,15,.01,.096);
    if (z>=-96 && z<135) box(0x434448,-23,.084,z,5.97,.01,.022);
  }
  for(let z=-88;z<130;z+=4) ao(-26.44,.094,z,3.1,8.5);
}

function garage(k,z,number,team,open) {
  const {box,rod,put,sign,ao,metal,round,light,rubber}=k;
  const [name,,,accent]=team;
  // Inset bay, lintel, door tracks and roller shutters.
  box(0x232830,-34.5,2.29,z-3.88,17,4.56,.24);
  box(silver,-26,2.16,z-3.88,.48,4.28,.62,metal);
  box(red,-25.75,1.16,z-3.88,.023,.26,.62);
  box(slate,-25.89,4.62,z,.44,1.19,7.99,metal);
  box(black,-25.67,4.62,z-3.1,.27,1.19,1.77);
  sign(number,-25.51,4.62,z-3.08,1.69,1.13);
  sign(name,-25.65,4.58,z+.84,5.41,.89);
  box(silver,-26.05,2.1,z+3.61,.15,4.04,.096,metal);
  box(0x414449,-33,.074,z,14,.03,7.7);
  if(!open) {
    box(0x777d7f,-26.4,2.1,z,.13,4.05,7.54,metal);
    for(let i=0;i<18;i++)box(0x41474a,-26.33,.24+i*.219,z,.03,.031,7.54,metal);
    for(let i=-3;i<=3;i++)box(0x172431,-26.29,1.75,z+i,.04,.22,.86,metal);
    return;
  }
  box(0x7e8487,-26.4,3.9,z,.19,.33,7.49,metal);
  box(0x929da2,-34,1.91,z, .15,3.8,7.5);
  box(accent,-33.9,2.37,z,.11,.31,7.55);
  sign(name,-33.81,2.99,z,4.23,.8);
  for (const s of [-1,1]) {
    box(0xa0aaab,-30.42,1.87,z+s*3.68,7.2,3.53,.16);
    box(accent,-30.42,2.37,z+s*3.56,7.2,.33,.12);
    box(0xffffff,-29.55,3.83,z+s*2.61,5.28,.07,.134,light);
    box(chalk,-23.5,.092,z+s*3.46,4.61,.014,.109);
    box(chalk,-21.2,.092,z+s*2.92,.109,.014,1.19);
  }
  // Hydraulic boom, air line, drawer chest, gas bottles and telemetry desk.
  rod(black,-26.5,3.71,z+3,-22.2,3.44,z+3,.139);
  rod(silver,-26.5,4,z+3,-23.8,3.54,z+3,.062);
  rod(black,-22.2,3.44,z+3,-22.2,1.21,z+3,.041);
  box(black,-27.81,.71,z+2.52,.91,1.08,1.91,metal);
  for(let i=0;i<7;i++){
    box(accent,-27.34,.35+.129*i,z+2.52,.044,.099,1.8,metal);
    box(silver,-27.309,.386+.129*i,z+2.52,.024,.014,1.73,metal);
    box(chalk,-27.309,.346+.129*i,z+3.23,.011,.031,.197);
  }
  box(silver,-27.81,1.28,z+2.52,.95,.077,1.96,metal);
  box(slate,-28.06,1.71,z+2.52,.13,.72,1.2);
  sign('telemetry',-27.988,1.73,z+2.52,1.11,.58);
  for(let i=0;i<2;i++) {
    put(round,metal,i?red:silver,-26.68,.7,z+2.88+i*.31,.26,1.24,.26);
    put(round,metal,black,-26.68,1.39,z+2.88+i*.31,.11,.21,.11);
    put(round,metal,silver,-26.68,1.47,z+2.88+i*.31,.155,.026,.155);
    box(chalk,-26.55,1.04,z+2.88+i*.31,.016,.138,.125);
    ao(-26.68,.106,z+2.88+i*.31,.62,.59);
  }
  for(let i=0;i<4;i++) {
    const h=.248+i*.307;
    put(k.slick,rubber,0x212125,-25.24,h,z-2.78,1,1,1);
    put(round,metal,slate,-25.24,h,z-2.78,.496,.296,.496);
    box(0xf5d55a,-24.874,h,z-2.78,.008,.071,.082);
    box(black,-24.869,h,z-2.78,.006,.021,.058);
  }
  for(let i=0;i<8;i++) {
    rod(black,-30, .67+(i%2)*.75,z-3.1+Math.floor(i/2)*.415,
      -30,.67+(i%2)*.75,z-2.709+Math.floor(i/2)*.415,.71,rubber,round);
  }
  for (const s of [-1,1]) {
    box(silver,-30,.93,z-2.48+s*.952,.738,1.67,.05,metal);
    box(slate,-30.38,.93,z-2.48+s*.952,.061,1.67,.061,metal);
  }
  for(const y of [.275,1.025]) box(silver,-30,y,z-2.48,.82,.085,1.93,metal);
  ao(-30,.101,z-2.48,2.53,3.35);
  for (const s of [-1,1]) {
    box(0x393c3d,-30,.1,z+s*3.56,7.42,.16,.15);
    box(0x3d4649,-30.03,3.86,z+s*3.51,7.52,.46,.18);
  }
  ao(-25.24,.104,z-2.78,1.41,1.41);
  ao(-27.82,.107,z+2.45,2.3,3.5);
  if(number%3!==0) person(k,-23.82,.09,z+2.39,accent,number%3,number%2?1:-1);
  if(number%2===0) person(k,-22.61,.09,z+1.6,slate,2,-1);
}

// Staggered VIP blocks with protected balconies and deep projecting eaves.
function gallery(k,z,length,y,rnd,upper) {
  const {box,rod,put,sign,metal,glass,round,light}=k;
  const end=length/2, face=upper?-29.8:-28.35;
  box(slate,-35,y+1.92,z,9,3.87,length-.26);
  box(0x57626a,-32.94,y+1.8,z,.32,3.62,length-.32);
  box(0xadb3b3,-33.9,y,z,18.46,.26,length,metal);
  box(black,-24.71,y-.18,z,.24,.33,length);
  box(red,-24.55,y-.15,z,.1,.11,length);
  for(let i=-end;i<end;i+=2) {
    const p=z+i;
    box(silver,face+.03,y+1.97,p,.16,3.75,.085,metal);
    box([0xf6fcff,0xe1e6ea,0xcfdada][Math.floor(3*rnd())],face,y+1.96,p+1,.04,3.64,1.99,glass);
    box(silver,-24.93,y+.69,p,.079,1.14,.074,metal);
    box(0xc2ced1,-24.96,y+.65,p+1,.034,1.04,1.97,glass);
    if(i%4===0) {
      box(0xffe6bc,face-.85,y+3.54,p+1.8,.085,.042,2.43,light);
      if(rnd()<.42) box(0xd0c7b5,face-.17,y+2.16,p+1,.08,3,1.97);
      if(rnd()<.59) {
        const x=face+1.94;
        put(round,metal,silver,x,y+.7,p+1,.087,1.17,.087);
        put(round,metal,slate,x,y+.18,p+1,.54,.07,.54);
        put(round,metal,chalk,x,y+1.27,p+1,.77,.082,.77);
        if(rnd()<.3) person(k,x-.55,y+.14,p+1.45,slate,2);
      }
      box(0xb2a490,face-1.56,y+.8,p+1,.73,.103,1.9);
      box(black,face-1.56,y+.44,p+1,.5,.72,.32);
      for(const s of [-1,1]) {
        box(0x30393d,face-2.21,y+.64,p+1+s*.51,.129,.99,.53);
      }
    }
  }
  box(silver,face+.04,y+2.94,z,.09,.079,length,metal);
  box(silver,-24.92,y+1.23,z,.099,.082,length,metal);
  for(const s of [-1,1]) {
    box(0x636d75,(face-30.5)/2,y+1.94,z+s*(end-.15),30.5+face,3.78,.28);
    box(silver,(face-24.91)/2,y+1.24,z+s*(end-.06),-face-24.91,.082,.083,metal);
    box(silver,-24.9,y+.68,z+s*(end-.06),.09,1.14,.09,metal);
  }
  for(let i=-end;i<end;i+=8) {
    const p=z+i+.34;
    box(0xc4c6bf,-26.61,y+1.96,p,.34,3.84,.34);
    rod(silver,-26.51,y+2.74,p,-24.47,y+3.93,p,.138);
    rod(silver,-26.51,y+2.74,p,-26.51,y+3.93,p+2.6,.138);
  }
  box(slate,-33.48,y+3.94,z,19.3,.3,length);
  box(silver,-24.29,y+4.09,z,.964,.168,length,metal);
  if(upper) {
    // Floating wing, exposed rafters and longitudinal edge trim.
    for(let i=-end;i<=end;i+=4) {
      rod(silver,-28,y+3.96,z+i,-22.96,y+4.91,z+i,.195);
      rod(slate,-24,y+4.04,z+i,-22.96,y+4.91,z+i,.135);
    }
    box(chalk,-32.9,y+4.76,z,20.26,.22,length+.29,metal,.027);
    box(chalk,-22.82,y+4.74,z,.19,.7,length+.3,metal);
    box(red,-22.69,y+4.52,z,.087,.107,length+.3);
    for(let i=-end+8;i<end;i+=16) {
      box(silver,-37,y+5.34,z+i,3.36,1.21,4.31,metal);
      for(let j=0;j<5;j++)box(slate,-35.27,y+5.01+j*.176,z+i,.111,.113,4.23);
    }
  }
  if(z!==-18 && z!==22) sign(upper?'club':'ring',-24.8,y+.704,z,7.1,1.07);
}

function pits(k,rnd) {
  const {box,sign,metal}=k;
  box(0x30363b,-41.46,2.55,22,3,5,216);
  box(slate,-34.43,4.89,22,17.2,.88,216);
  box(chalk,-25.44,5.37,22,1.88,.32,216,metal);
  box(red,-24.46,5.32,22,.105,.135,216);
  box(concrete,-34.5,2.29,129.93,17,4.59,.26);
  const active=[3,4,7,10,11,12,14,15,19,20,25];
  for(let i=0;i<27;i++)garage(k,-82+i*8,i+1,teams[Math.floor(i/2)%6],active.includes(i+1));
  gallery(k,-50,72,5.63,rnd,false);
  gallery(k,22,72,5.63,rnd,false);
  gallery(k,94,72,5.63,rnd,false);
  gallery(k,-18,104,9.87,rnd,true);
  gallery(k,94,56,9.87,rnd,true);
  // Distinctive fascia at start/finish.
  box(black,-23.51,10.47,-2,.58,1.84,27);
  sign('ring',-23.19,10.47,-2,11.57,1.61);
  for (const s of [-1,1]) sign('graphic',-23.19,10.47,-2+s*9.82,6.8,1.57);
}

// Profile of a moulded folding seat, facing -X. One mesh per block of seats.
function seatShell() {
  const geo=new T.BufferGeometry(),points=[],index=[];
  geo.userData.seat=true;
  for (const [x,y,w] of [[-.24,.36,.217],[-.225,.423,.232],[.17,.37,.229],[.24,.78,.218],[.27,.82,.184],[.295,.805,.183],[.252,.319,.207],[-.24,.36,.217]]) {
    const i=points.length/3;
    points.push(x,y,-w,x,y,w);
    if(i>0)index.push(i-2,i-1,i+1,i-2,i+1,i);
  }
  geo.setAttribute('position',new T.Float32BufferAttribute(points,3));
  geo.setIndex(index);
  geo.computeVertexNormals();
  return geo;
}

function grandstand(k,rnd) {
  const {box,rod,put,metal,light,sign}=k;
  const shell=seatShell();
  const seat=new T.MeshStandardMaterial({roughness:.47,side:T.DoubleSide});
  const start=-113,columns=18,span=12,rows=14;
  const l=columns*span,mid=start+l/2;
  box(0x686963,36,-.11,mid,37,.36,l+22);
  box(0x4b4e4e,22,1.27,mid,2.1,2.54,l);
  box(0x232831,21.01,1.62,mid,.13,1.7,l);
  box(silver,20.97,2.51,mid,.21,.17,l,metal);
  box(black,20.97,.74,mid,.21,.19,l);
  for (let row=0;row<rows;row++) {
    const x=23.09+row*.849, y=2.62+row*.45;
    box(0x737579,x,y-.155,mid,.85,.31,l);
    box(0x484b4c,x-.372,y-.355,mid,.112,.255,l);
    box(slate,x,y+.195,mid,.15,.135,l,metal);
    for(let i=0;i<columns;i++) {
      const z=start+i*span;
      box(0xa6a599,x-.225,y+.117,z,.46,.234,1.22);
      box(0xe7c864,x-.418,y+.239,z,.065,.014,1.21);
      const section=i<4||i>13;
      for(let j=0;j<20;j++) {
        const p=z+.946+.532*j;
        const color=(j+2*row+i*20)%59<4 ? chalk :
          section ? [0x782422,0xa52e2d,0x8a2225] : [0x314452,0x424e59,0x202f3a];
        put(shell,seat,Array.isArray(color)?color[Math.floor(rnd()*3)]:color,x,y,p,1,1,1);
      }
      if (row===0) {
        sign(i%4===0?'ring':teams[i%6][0],20.922,1.62,z+6,-11.82,1.63);
        for(let dz=0;dz<12;dz+=2.4) {
          box(silver,21.34,3.06,z+dz,.063,1.15,.063,metal);
        }
      }
      if(row%3===0)box(silver,x,y+.54,z,.062,1.08,.062,metal);
    }
  }
  box(silver,21.34,3.67,mid,.09,.079,l,metal);
  box(silver,21.34,3.17,mid,.046,.045,l,metal);
  box(0x444951,35.11,8.85,mid,.16,1.39,l);
  box(silver,35.11,9.55,mid,.23,.083,l,metal);
  for(let i=0;i<=columns;i++) {
    const z=start+i*span;
    rod(concrete,22.6,1.83,z,35,8.35,z,.57);
    rod(silver,23,3.71,z,34.9,10.01,z,.066);
    box(concrete,34,4,z,.58,8,.58);
    if(i<4 || i>14) continue;
    // Steel V-braces, trussed cantilevers and floodlights.
    rod(chalk,35.26,.08,z,33.7,13.71,z,.44);
    rod(silver,35.26,.08,z,38.48,13.58,z,.326);
    rod(silver,34.37,9.01,z,28.1,14.46,z,.27);
    rod(chalk,18.3,17.05,z,39.35,14.94,z,.246);
    rod(chalk,18.3,16.59,z,39.35,12.94,z,.25);
    for(let j=0;j<14;j++) {
      const x=18.3+1.5*j,top=j%2===0;
      rod(silver,x,top?17.05-.15*j:16.59-.26*j,z,
        x+1.5,top?16.59-.26*(j+1):17.05-.15*(j+1),z,.13);
    }
    rod(slate,20,16.51,z,20,15.73,z,.12);
    box(black,20,15.65,z,.55,.43,1.82,metal,-.46);
    box(0xf6eedb,19.738,15.73,z,.065,.315,1.66,light,-.46);
  }
  const roofZ=start+span*9;
  box(0xb5b9b8,28.9,16.21,roofZ,21.84,.212,span*10+2,metal,-.1);
  box(silver,18.05,17.01,roofZ,.19,.804,span*10+2,metal);
  box(red,17.925,16.79,roofZ,.076,.136,span*10+2);
  for(let i=0;i<14;i++)box(slate,18.3+1.58*i,16.98-.158*i,roofZ,.096,.17,span*10+2,metal);
  for(let i=-60;i<=60;i+=1.5)box(silver,28.9,16.35,roofZ+i,21.77,.093,.077,metal,-.1);
  // Spectators occupy a handful of groups in the covered centre.
  for (const [section,row,j,count] of [[3,8,8,3],[5,6,2,5],[5,7,4,2],[7,3,7,2],[8,5,9,3],[8,6,15,4],[9,4,5,3],[9,5,5,2],[9,7,9,4],[9,6,12,2],[10,4,3,5],[11,8,15,3],[13,4,2,3],[14,11,7,4],[4,8,2,3],[6,4,8,4],[8,10,12,3],[9,6,1,4],[10,6,14,2],[10,2,5,3],[12,9,4,2],[12,10,6,3]]) {
    for(let i=0;i<count;i++) {
      const z=start+section*span+.946+(j+i)*.532;
      person(k,23.09+row*.849,2.62+row*.45,z,[slate,0x694338,chalk,0x245483,red,0xe1b46d][Math.floor(rnd()*6)],3,-1);
    }
  }
}

function transporter(k,z,team) {
  const {box,sign,rod,metal,ao,rubber,round}=k;
  const [name,,,accent]=team;
  box(slate,-62,1.03,z,16.66,.36,2.39);
  box(chalk,-63.73,2.55,z,13.65,2.91,2.55,metal);
  box(accent,-63.73,1.43,z,13.68,.43,2.57);
  box(accent,-54.98,2.33,z,2.7,3.03,2.54,metal);
  box(0x26323c,-53.61,2.59,z,.083,.88,2.31,metal);
  box(black,-53.52,1.4,z,.104,.91,1.83);
  box(silver,-53.51,.85,z,.13,.42,2.51,metal);
  for(const s of [-1,1]) {
    box(black,-54.7,2.62,z+s*1.28,1.62,.84,.04,metal);
    box(chalk,-53.42,.92,z+s*.93,.042,.24,.41);
    for(const x of [-69,-67.78,-66.56,-57.83,-54.69]) {
      rod(black,x,.603,z+s*.75,x,.603,z+s*1.29,1.035,rubber,round);
      rod(silver,x,.603,z+s*1.292,x,.603,z+s*1.33,.55,metal,round);
    }
  }
  sign(name,-56.887,2.93,z,2.47,.81);
  ao(-62,.086,z,26,5);
}

// Narrow, open-backed timing stations behind the pit wall. They leave 3.6 m
// of working lane between the support feet and the fast-lane marking.
function timingStation(k,z,team) {
  const {box,rod,ao,metal,glass,light,sign}=k;
  const [name,,,accent]=team;
  box(slate,-15.18,.34,z,1.33,.54,5.46,metal);
  box(silver,-15.18,.62,z,1.38,.08,5.48,metal);
  box(black,-14.96,1.01,z,.56,.79,5.28,metal);
  box(slate,-14.93,1.84,z,.71,.074,5.25,metal);
  box(slate,-15.19,3.24,z,1.69,.14,5.79,metal,-.055);
  box(black,-14.41,3.06,z,.14,.52,5.79,metal);
  box(accent,-14.37,3.28,z,.11,.09,5.79);
  sign(name,-14.332,3.04,z,3.25,.37);
  for(const s of [-1,1]) {
    box(black,-14.62,1.9,z+s*2.63,.096,2.65,.092,metal);
    box(black,-15.74,1.9,z+s*2.63,.096,2.65,.092,metal);
    box(slate,-15.18,1.07,z+s*2.65,1.16,.82,.136,metal);
    box(0xbac7cc,-15.18,2.29,z+s*2.65,1.16,1.69,.046,glass);
    rod(black,-14.62,2.68,z+s*2.64,-15.74,3.19,z+s*2.64,.078);
  }
  for(let i=0;i<4;i++) {
    const p=z+i*1.21-1.82;
    box(black,-14.91,1.57,p,.19,.47,.79,metal);
    box(0x778eaf,-15.02,1.57,p,.038,.391,.72,light);
    box(black,-15.48,.96,p,.42,.58,.47,metal);
    if(i===1||i===3) person(k,-15.48,.66,p,accent,3);
  }
  rod(silver,-14.96,3.25,z+1.84,-14.96,5.14,z+1.84,.036);
  rod(black,-14.96,3.25,z+1.57,-14.96,4.34,z+1.57,.042);
  ao(-15.4,.087,z,2.53,8.8);
}

function raceControl(k) {
  const {box,rod,sign,metal,glass,light,ao}=k;
  sign('control',-28.719,10.22,-110,7.82,1.81);
  sign('timing',-28.718,8.24,-110,7.82,2.08);
  sign('ring',-28.719,5.68,-110,7.83,2.36);
  ao(-36,.092,-110,32,40);
  // An enclosed footbridge to the lower VIP floor.
  box(slate,-36,5.43,-93.25,4.6,.52,14.61);
  box(silver,-36,9.39,-93.25,4.8,.32,14.64,metal);
  box(red,-33.66,5.52,-93.25,.12,.19,14.61);
  for(const x of [-33.96,-38.04]) {
    box(0xbcc9cb,x,7.47,-93.25,.05,3.56,14.52,glass);
    box(silver,x,6.78,-93.25,.08,.09,14.55,metal);
    for(let j=0;j<8;j++) {
      const z=-86.08-j*1.8;
      box(silver,x,7.48,z,.11,3.56,.11,metal);
      rod(silver,x,j%2?5.69:9.23,z,x,j%2?9.23:5.69,z-1.8,.142);
    }
  }
  box(0xfff4dc,-35.3,9.16,-93.25,.06,.076,14.53,light);
  for(const z of [-94.32,-91.57]) {
    box(concrete,-36,2.61,z,.81,5.21,.77);
    box(red,-36,.73,z,.82,.47,.78);
    box(0x323338,-36,.24,z,1.07,.43,1.07);
    ao(-36,.085,z,2.16,2.16);
  }
  // Window bays in the technical stairwell and rooftop broadcast marker.
  for(let j=0;j<5;j++) {
    box(slate,-37.64,1.54+j*2.6,-100.46,5.66,1.43,.1,metal);
    for(let i=0;i<4;i++)box(silver,-40.31+i*1.78,1.54+j*2.6,-100.38,.072,1.43,.091,metal);
  }
  for(const y of [18.94,23.56]) box(0xfff1cb,-27.86,y,-110,.18,.09,17.51,light);
  box(0xff3914,-44,36.08,-110,.27,.27,.27,light);
}

function pitExit(k) {
  const {box,put,rod,sign,ao,metal,limb,rubber,round,light}=k;
  const x=-23.4,z=-135;
  // Response van, high roof, dark cab, livery bands and light bar.
  box(slate,x,.58,z,1.95,.33,5.71);
  box(chalk,x,1.65,z+.81,2.08,2.24,4.36,metal);
  box(chalk,x,1.03,z-2.02,2.04,.89,1.52,metal);
  box(0x172534,x,1.96,z-1.86,1.97,.97,.99,metal,.008);
  box(chalk,x,2.42,z-1.86,2.02,.14,1.02,metal);
  box(0x0d53b5,x,2.61,z-1.83,1.63,.19,.38,metal);
  box(red,x,1.19,z,2.1,.21,5.61);
  box(0xdaeb35,x,.96,z,2.11,.18,5.61);
  sign('service',x+1.05,2.06,z+.66,3.34,.77);
  for(const s of [-1,1]) {
    box(black,x+s*.52,1.97,z+3.01,.97,.54,.037,metal);
    box(red,x+s*.94,1.45,z+3.02,.12,.44,.052,light);
    box(slate,x+s*1.09,1.78,z-1.85,.19,.29,.15,metal);
    for(const p of [-1.94,1.89]) {
      rod(black,x+s*.71,.48,z+p,x+s*1.08,.48,z+p,.811,rubber,round);
      rod(silver,x+s*1.08,.48,z+p,x+s*1.12,.48,z+p,.444,metal,round);
    }
  }
  ao(x,.089,z,3.91,10.31);
  // Exit repeater, traffic cones, safety crews.
  box(slate,-20.2,1.74,-153,.13,3.33,.13,metal);
  box(chalk,-20.2,2.16,-153,.89,.89,.15,metal);
  sign('speed',-20.2,2.16,-152.912,.881,.881,true);
  box(black,-20.2,3.11,-153,.45,.97,.32);
  for(let i=0;i<2;i++)rod(i?0x28f59a:0x70241a,-20.2,3.31-i*.405,-152.88,-20.2,3.31-i*.405,-152.77,.325,i?light:rubber,round);
  for(let i=0;i<8;i++) {
    const p=-141-3.2*i;
    box(black,-20.27,.115,p,.351,.074,.351,rubber);
    put(limb,rubber,0xfa5614,-20.27,.34,p,.231,.39,.231,new T.Quaternion().setFromAxisAngle(V(1,0,0),Math.PI));
    put(round,rubber,chalk,-20.27,.415,p,.211,.074,.211);
    ao(-20.27,.093,p,.71,.71);
  }
  person(k,-21.53,.07,-132,0xf7761b);
  person(k,-24.69,.07,-130,chalk,2);
}

function flags(k,group,atlas) {
  const {rod,round,metal}=k;
  const vertices=[],texcoords=[],indices=[],params=[];
  const n=16;
  for(let j=0;j<16;j++) {
    const z=-80+13.38*j;
    const base=(z>-70 && z<34)||(z>66 && z<122) ? 14.61 : 9.7;
    rod(silver,-24.58,base,z,-24.58,base+4.85,z,.081,metal,round);
    // Fabric at the trackside edge of the balcony.
    const [l,b,r,t]=atlas.tiles.get(j%2?'ring':'graphic');
    const offset=vertices.length/3;
    for(let i=0;i<=n;i++) {
      const u=i/n;
      for(let h=0;h<=1;h++) {
        vertices.push(-24.58+.6*u,base+4.71-h*1.24-.34*u,z+3.04*u);
        texcoords.push(r+(l-r)*u,t+(b-t)*h);
        params.push(u,j*1.8);
      }
      if(i<n) {
        const v=offset+i*2;
        indices.push(v,v+1,v+2,v+2,v+1,v+3);
      }
    }
  }
  const geo=new T.BufferGeometry();
  geo.setAttribute('position',new T.Float32BufferAttribute(vertices,3));
  geo.setAttribute('uv',new T.Float32BufferAttribute(texcoords,2));
  geo.setAttribute('ripple',new T.Float32BufferAttribute(params,2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  const clock={value:0};
  const fabric=new T.MeshStandardMaterial({map:atlas.map,side:T.DoubleSide});
  fabric.onBeforeCompile=shader=>{
    shader.uniforms.windTime=clock;
    shader.vertexShader='attribute vec2 ripple;uniform float windTime;\n'+shader.vertexShader.replace(
      '#include <begin_vertex>',`
      vec3 transformed=position;
      float a=ripple.x*8.5+ripple.y-windTime*5.+position.y*.7;
      transformed.x+=.215*ripple.x*sin(a);
      transformed.y+=ripple.x*(.15*sin(1.4*a)+.1*cos(windTime*3.+ripple.y));
    `);
  };
  group.add(new T.Mesh(geo,fabric));
  return clock;
}

export async function buildPaddock(scene,circuit,renderer) {
  const group=new T.Group();
  group.name='Falkenwald | paddock';
  const reflection={value:null};
  const mirror=facadeMirror(scene);
  const atlas=signage(),glass=glazing(reflection,mirror),physical=glazing(reflection,mirror,true);
  let seed=258021;
  const rnd=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
  const tower=new GLTFLoader().loadAsync('/pits/control.glb');
  const grain=aggregate(rnd);
  const west=kit(group,atlas,glass,grain);
  apron(west,group,grain);
  pits(west,rnd);
  const wind=flags(west,group,atlas);
  for(const z of [-85,-18,31,100])person(west,-15.67,.07,z,0xf7761b,1);
  for(let i=0;i<10;i++)transporter(west,-83+21*i,teams[i%6]);
  [-65,-33,12,54].forEach((z,i)=>timingStation(west,z,teams[i+1]));
  raceControl(west);
  pitExit(west);
  west.finish();
  const stand=new T.Group();
  const east=kit(stand,atlas,glass,grain);
  grandstand(east,rnd);
  east.finish();
  function capture(webgl){
    reflection.value=standImage(webgl,stand);
    group.add(stand);
  }
  if(renderer) capture(renderer);
  else {
    // When scene construction precedes renderer creation, bake on first draw.
    group.add(stand);
    const before=scene.onBeforeRender;
    scene.onBeforeRender=function(webgl,...args) {
      scene.onBeforeRender=before;
      capture(webgl);
      before.call(scene,webgl,...args);
    };
  }
  try {
    const {scene:control}=await tower;
    control.position.set(-36,.08,-110);
    control.traverse(node=>{
      if(!node.isMesh)return;
      if(node.material.name==='Smoke')node.material=glass;
      else {
        if(node.material.name==='Core')weathered(node.material,grain);
        node.castShadow=node.receiveShadow=true;
      }
    });
    group.add(control);
  } catch (err) {
    console.warn('Race control model unavailable',err);
    const core=new T.Mesh(new T.BoxGeometry(14.48,18,17),new T.MeshStandardMaterial({color:slate}));
    core.position.set(-36,9,-110);
    group.add(core);
  }
  const panes=[],panelGroups=[];
  group.traverse(mesh=>{if(mesh.material===glass)panes.push(mesh);});
  for(const pane of panes){
    // Refraction is sub-pixel at this distance. Avoid the extra full-scene
    // transmission pass from the far side of the circuit, including in ultra.
    const lod=new T.LOD();
    panelGroups.push(lod);
    pane.parent.add(lod);
    lod.addLevel(pane,0);
    lod.addLevel(pane.clone(),255,.08);
  }
  scene.add(group);
  scene.userData.reflectGallery=(webgl,camera,level)=>mirror.capture(webgl,camera,level,panelGroups);
  return {
    update(timeSeconds,quality){
      wind.value=quality==='low'?Math.floor(timeSeconds*15)/15:timeSeconds;
      west.animate(wind.value);
      east.animate(wind.value);
      for(const pane of panes)pane.material=quality==='ultra'?physical:glass;
    },
  };
}
