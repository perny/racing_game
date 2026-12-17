// All distances are in metres. Keep the terrain generator deterministic for replay.
import * as T from 'three';
import {createMeadow} from './meadow.js';
import {standCover,woodland} from './woodland.js';
import {surfaceAt} from './track.js';
import {RGBELoader} from 'three/addons/loaders/RGBELoader.js';
import {Reflector} from 'three/addons/objects/Reflector.js';
import {SimplexNoise} from 'three/addons/math/SimplexNoise.js';

const {smoothstep,lerp,clamp}=T.MathUtils;
const randomSource=()=>{let s=357;return ()=>((s=Math.imul(s,1664525)+1013904223>>>0)/4294967296);};
const sunDirection=new T.Vector3(350,280,-200);
const load=async name=>{
  const tex=await new T.TextureLoader().loadAsync('/textures/'+name);
  tex.colorSpace=T.SRGBColorSpace;
  tex.wrapS=tex.wrapT=T.RepeatWrapping;
  tex.anisotropy=4;
  return tex;
};

function atmosphere(scene,hdr,clock) {
  // Rotate the photometric panorama so that the sun and hard shadows agree.
  const yaw=2*Math.PI*(1229/2048-.5)-Math.atan2(sunDirection.z,sunDirection.x);
  const rng=randomSource();
  const cells=Uint8Array.from({length:128*128},()=>rng()*255);
  const wind=new T.DataTexture(cells,128,128,T.RedFormat);
  wind.wrapS=wind.wrapT=T.RepeatWrapping;
  wind.magFilter=wind.minFilter=T.LinearFilter;
  wind.needsUpdate=true;
  const sky=new T.Mesh(new T.SphereGeometry(1,48,24),new T.ShaderMaterial({
    uniforms:{wind:{value:wind},atlas:{value:hdr},panorama:{value:hdr},detail:{value:0},time:clock,yaw:{value:yaw},sun:{value:sunDirection.clone().normalize()},volume:{value:false}},
    side:T.BackSide,depthWrite:false,
    vertexShader:`varying vec3 ray;
      void main(){ray=position;gl_Position=(projectionMatrix*vec4(mat3(viewMatrix)*position,1.)).xyww;}`,
    fragmentShader:`varying vec3 ray;
    uniform sampler2D atlas,panorama,wind;uniform float detail;uniform float yaw,time;uniform vec3 sun;uniform bool volume;
    float density(vec3 p){
      vec2 v=(p.xz*2.5+vec2(.73,.45)*p.y)/128.;
      return .58*texture2D(wind,v).r+.27*texture2D(wind,3.14*v).r+.15*texture2D(wind,7.81*v).r;
    }
    void main(){
      vec3 d=normalize(ray);
      float h=max(.0,d.y);
      d.y+=.042*(1.-smoothstep(0.,.55,h));d=normalize(d);
      vec3 c=normalize(d+vec3(.011*sin(time*.018)+time*.00035,0.,time*.00006)*smoothstep(.06,.45,h));
      vec2 uv=vec2(fract(.5+(atan(c.z,c.x)+yaw)*.15915494),.5+asin(c.y)*.31830989);
      vec3 rgb=texture2D(atlas,uv).rgb*2.65;
      // Keep geometry fixed below the cloud deck. Only the sky drifts.
      vec2 fixedUV=vec2(fract(.5+(atan(d.z,d.x)+yaw)*.15915494),uv.y);
      vec3 peaks=texture2D(panorama,fixedUV).rgb;
      rgb=mix(rgb,peaks*.87+.055,detail*(1.-smoothstep(.24,.42,h)));

      float mu=max(0.,dot(d,sun));
      float haze=exp(-abs(d.y)*8.)*.42;
      vec3 air=mix(vec3(.44,.65,.91),vec3(1.,.91,.79),pow(mu,6.));
      rgb=mix(rgb,air,haze);
      if(volume && h>.11){
        float tau=0.,light=0.;
        for(int i=0;i<9;i++){
          vec3 pt=(1.5+.035*float(i))*d/h+vec3(time*.002,0.,0.);
          float f=smoothstep(.54,.84,density(pt))*.074*smoothstep(.11,.37,h);
          light+=(1.-tau)*f*(1.-density(pt+.12*sun)*.6);
          tau+=(1.-tau)*f;
        }
        rgb=rgb*(1.-tau)+light*vec3(1.3,1.39,1.5);
      }
      rgb+=vec3(1.,.77,.49)*(.24*pow(mu,22.)+8.*pow(mu,1800.));
      gl_FragColor=vec4(rgb,1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`
  }));
  sky.frustumCulled=false;sky.renderOrder=10;
  scene.add(sky);
  hdr.mapping=T.EquirectangularReflectionMapping;
  scene.environment=hdr;
  scene.environmentRotation.y=-yaw;
  scene.environmentIntensity=.74;
  scene.fog=new T.FogExp2(0xb5cddd,.00048);
  scene.add(new T.HemisphereLight(0xdbeaff,0x9c956c,1.02));
  const sun=new T.DirectionalLight(0xffedcf,2.9);
  sun.position.copy(sunDirection);sun.castShadow=true;sun.shadow.mapSize.set(2048,2048);
  Object.assign(sun.shadow.camera,{left:-62,right:62,top:62,bottom:-62,near:30,far:950});
  sun.shadow.normalBias=.026;sun.shadow.bias=-.000055;
  scene.add(sun,sun.target);scene.userData.sun=sun;
  return {sun,sky};
}

function landscape(scene,circuit,grass,rock,trees,clock) {
  const rng=randomSource(),noise=new SimplexNoise({random:rng});
  const n=(x,z,s)=>noise.noise(x/s,z/s);
  function ground(x,z){
    const track=surfaceAt(circuit,x,z);
    const near=track.nearestSample;
    const dist=Math.hypot(x-near.x,z-near.z);
    const apronDistance=Math.hypot(Math.max(-105-x,x-70,0),Math.max(Math.abs(z)-209,0));
    const d=Math.min(dist,apronDistance*1.24);
    // Carry the camber to the edge, then blend into a continuous heightfield.
    const field=14+21*n(x,z,380)+5*n(x,z,110)+1.6*n(x,z,42);
    const shoulder=track.y*smoothstep(apronDistance,0,Math.max(1,dist-25))-.24+smoothstep(d,24,76)*(5+5*n(x,z,74));
    return {d,y:lerp(shoulder,field,smoothstep(d,34,91))};
  }
  const size=1780,steps=320;
  const g=new T.PlaneGeometry(size,size,steps,steps).rotateX(-Math.PI/2).translate(440,0,-60);
  const pos=g.attributes.position,colors=[];
  for(let i=0;i<pos.count;i++){
    const x=pos.getX(i),z=pos.getZ(i),{y,d}=ground(x,z);
    pos.setY(i,y-(d<18?.52:0));
    const canopy=standCover(x+5,z-3,n)*smoothstep(d,31,57);
    const gain=(.52+.2*n(x,z,55)+.11*n(x,z,14)+.07*n(x,z,9))*(1-.78*canopy);
    const shade=1-.57*smoothstep(Math.hypot(x-430,z+70)+16*n(x,z,96),610,870);
    colors.push(gain*.46*shade,gain*.73*shade,gain*.34*shade);
    g.attributes.uv.setXY(i,x/9+.7*n(x,z,58),z/9+.67*n(x+470,z,51));
  }
  g.setAttribute('color',new T.Float32BufferAttribute(colors,3));g.computeVertexNormals();
  const field=new T.Mesh(g,new T.MeshStandardMaterial({map:grass,vertexColors:true,roughness:.91}));
  field.material.onBeforeCompile=shader=>{
    shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>',`
      vec3 detail=texture2D(map,vMapUv).rgb;
      vec2 large=mat2(.62,.79,-.79,.62)*vMapUv*.097;
      vec3 macro=texture2D(map,large).rgb;
      diffuseColor.rgb*=mix(detail,macro,.44*smoothstep(32.,280.,length(vViewPosition)));
    `);
  };
  field.receiveShadow=true;scene.add(field);
  // A ridgeline has an actual silhouette and parallax even when orbiting in photo mode.
  const range=new T.PlaneGeometry(1,1,500,94);
  const v=range.attributes.position, tint=[];
  for(let i=0;i<v.count;i++){
    const a=2*Math.PI*(i%501)/500,f=Math.floor(i/501)/94,r=600+f*3120;
    const x=430+Math.cos(a)*r,z=-70+Math.sin(a)*r;
    const ridge=(1-Math.abs(n(x,z,1550)))*.34+.12*n(x,z,1480)+.04*n(x,z,390)+.008*n(x,z,130);
    const foothills=35*n(x,z,390)+17*n(x,z,125)+6*n(x,z,47);
    const y=-67+smoothstep(r,660,1050)*(115+foothills)
      +smoothstep(r,1000,2100)*(48+135*ridge)+smoothstep(r,1600,3200)*(64+90*ridge);
    v.setXYZ(i,x,y,z);
    const snow=smoothstep(y+65*n(x,z,120),865,1050);
    const color=new T.Color(0x506843).lerp(new T.Color(0x9d9e93),smoothstep(y,130,510)).lerp(new T.Color(0xfffaff),snow);
    color.lerp(new T.Color(0x233c35),.84*standCover(x,z,n)).multiplyScalar(1+.22*n(x,z,70));
    tint.push(color.r,color.g,color.b);range.attributes.uv.setXY(i,i%501/500*94,r/125);
  }
  range.setAttribute('color',new T.Float32BufferAttribute(tint,3));range.computeVertexNormals();
  scene.add(new T.Mesh(range,new T.MeshLambertMaterial({side:T.DoubleSide,vertexColors:true,map:rock,color:new T.Color(3.4,3.9,3.4)})));
  const forest=woodland(scene,trees,clock,rng,n,ground,range);
  const meadow=createMeadow(scene,circuit,ground,clock);
  return (level,points)=>{
    meadow(level,points);
    forest(level);
  };
}

export async function createValley(renderer,scene,circuit,road,onProgress) {
  const clock={value:0};
  const tasks=[new RGBELoader().loadAsync('/textures/alpine.hdr'),load('grass.jpg'),load('rock.jpg'),
    ...['fir_tree_01','tree_small_02','fir_sapling'].map(name=>load(name+'.png'))];
  const [hdr,grass,rock,...trees]=await Promise.all(tasks.map(t=>t.then(x=>{onProgress();return x;})));
  const {sun,sky}=atmosphere(scene,hdr,clock);
  const density=landscape(scene,circuit,grass,rock,trees,clock);
  const reflector=new Reflector(new T.PlaneGeometry(1,1),{textureWidth:768,textureHeight:432,multisample:0,clipBias:.0001});
  const normal=new T.Vector3(),axis=new T.Vector3(0,0,1);
  const worldToLocal=new T.Matrix4();
  const projection=new T.Matrix4();
  let level=2;
  // Optional skyline streams after the playable scene. Fall back to the HDR on smaller GPUs.
  let detailReady=false;
  const uniforms=sky.material.uniforms;
  const enhance=async quality=>{
    if(renderer.capabilities.maxTextureSize<8192||quality<2||detailReady)return;
    detailReady=true;
    try{
      const panorama=await load('peaks.jpg');
      panorama.minFilter=T.LinearFilter;panorama.generateMipmaps=false;
      renderer.initTexture(panorama);
      uniforms.panorama.value=panorama;
    }catch(e){console.warn('Using HDR skyline',e);}
  };
  return {
    enhance,
    // Static radiance probes exclude the moving cars. Reuse the filtered maps in split-screen and replays.
    captureProbes(){
      const target=new T.WebGLCubeRenderTarget(128,{type:T.HalfFloatType});
      const cube=new T.CubeCamera(.3,3600,target);
      const filter=new T.PMREMGenerator(renderer);
      const cars=[];
      scene.traverseVisible(o=>{if(o.userData.raceCar)cars.push(o);});
      cars.forEach(o=>o.visible=false);
      road.setReflection(null,projection);
      try {
        const maps=[0,.325,.72].map(f=>{
          const {x,y,z}=circuit.samples[Math.round(f*circuit.sampleCount)];
          cube.position.set(x,y+1.45,z);
          density(2,[cube.position]);
          cube.update(renderer,scene);
          return filter.fromCubemap(target.texture).texture;
        });
        scene.userData.reflections=t=>maps[t<.055||t>.95 ? 0 : t<.53 ? 1 : 2];
      } finally {
        cars.forEach(o=>o.visible=true);
        target.dispose();
        filter.dispose();
      }
    },
    update(t,q){
      if(uniforms.panorama.value!==hdr)uniforms.detail.value=Math.min(1,uniforms.detail.value+.035);
      level=q;clock.value=t;
      scene.userData.wetness=Math.max(.4,1-t/800);
      sky.material.uniforms.volume.value=q===3;
      sun.intensity=2.6+.4*Math.sin(t*.066+.8);
      road.update(t,scene.userData.wetness);
    },
    before(camera,point){
      density(level,[point,camera.position]);
      sun.target.position.copy(point);
      sun.position.copy(point).add(sunDirection);sun.target.updateMatrixWorld();
      renderer.shadowMap.needsUpdate=renderer.shadowMap.enabled;
      scene.userData.reflectGallery?.(renderer,camera,level);
      if(!road.road || level<2 || camera.position.distanceToSquared(point)>250*250){
        road.setReflection(null,projection);return;
      }
      // Fit the mirror to the local tangent plane, including banking. Fade to IBL beyond the patch.
      const {grade,bank,rightX:c,rightZ:s,y}=surfaceAt(circuit,point.x,point.z);
      normal.set(-grade*s-bank*c,1,grade*c-bank*s).normalize();
      reflector.position.set(point.x,y,point.z);
      if(camera.position.dot(normal)<=reflector.position.dot(normal)+.01){
        road.setReflection(null,projection);return;
      }
      reflector.quaternion.setFromUnitVectors(axis,normal);
      reflector.updateMatrixWorld();
      worldToLocal.copy(reflector.matrixWorld).invert();
      camera.updateMatrixWorld();
      const shadows=renderer.shadowMap.needsUpdate;
      renderer.shadowMap.needsUpdate=false;
      road.road.visible=false;
      try { reflector.onBeforeRender(renderer,scene,camera); }
      finally {
        road.road.visible=true;
        renderer.shadowMap.needsUpdate=shadows;
      }
      projection.multiplyMatrices(reflector.material.uniforms.textureMatrix.value,worldToLocal);
      road.setReflection(reflector.getRenderTarget().texture,projection);
    }
  };
}
