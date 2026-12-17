// Model in metres, with +X forward and Y up. Share garment meshes between
// bodies so the moving joints use the same instance buffers as the pit kit.
import * as T from 'three';
const V=(...args)=>new T.Vector3(...args);
const ink=0x161b23, piping=0xe6e9dd, safety=0xf7761b;
const cloth=new T.MeshStandardMaterial({roughness:.89,vertexColors:true});
const visor=new T.MeshStandardMaterial({roughness:.14,metalness:.79,envMapIntensity:1.7});
const shell=new T.MeshStandardMaterial({roughness:.24,metalness:.22});

// Swept elliptical sections with a drop at the outer shoulder, asymmetric
// creases at cuffs/knees and occlusion baked into the valleys of the cloth.
function cut(rings,segments,fold=0){
  const pos=[],colors=[],index=[];
  for(const [i,[y,rx,rz,shade=1,shift=0,drop=0]] of rings.entries()){
    for(let j=0;j<segments;j++){
      const a=j*2*Math.PI/segments,s=Math.sin(a),c=Math.cos(a);
      const ripple=fold*Math.sin(4*a+1.6*i)*Math.sin(i*1.31);
      pos.push(shift+rx*c*(1+ripple),y-drop*s*s+ripple*rx,rz*s*(1+ripple));
      const light=shade*(1+ripple*1.9);
      colors.push(light,light,light);
      if(!i)continue;
      const u=(i-1)*segments+j,v=(i-1)*segments+(j+1)%segments;
      index.push(u,u+segments,v,v,u+segments,v+segments);
    }
  }
  const geo=new T.BufferGeometry();
  geo.setAttribute('position',new T.Float32BufferAttribute(pos,3));
  geo.setAttribute('color',new T.Float32BufferAttribute(colors,3));
  geo.setIndex(index);geo.computeVertexNormals();
  return geo;
}
const jacket=cut([
  [-.024,.05,.09,.4],[.005,.137,.183,.6],[.038,.146,.192,.9],[.084,.128,.173,.6],
  [.099,.142,.184],[.125,.128,.176,.66],[.16,.137,.18],[.27,.15,.19],
  [.364,.16,.21,1,.013],[.454,.145,.224,1,.006,.035],[.518,.125,.227,1,0,.045],
  [.555,.105,.18,.94,0,.048],[.57,.075,.093,.69],[.57,0,0,.38]
],16,.05);
const sleeve=cut([
  [-.62,0,0,.48],[-.52,.36,.37,.77],[-.43,.42,.41],[-.37,.37,.4,.65],
  [-.31,.44,.43],[.02,.475,.48],[.26,.47,.49],[.42,.49,.48,.88],[.55,.38,.37],[.61,0,0,.48]
],9,.066);
const trouser=cut([
  [-.57,0,0],[-.53,.38,.39,.58],[-.45,.435,.4],[-.4,.38,.4,.68],[-.35,.46,.46],
  [-.26,.41,.41,.78],[.035,.46,.45],[.27,.5,.475],[.48,.5,.48,.86],[.57,.41,.42,.62],[.62,0,0]
],12,.062);
const kneePad=cut([[-.105,0,0],[-.08,.079,.078,.66],[-.045,.089,.087,.9],
  [.013,.097,.09],[.069,.092,.083,.84],[.103,0,0]],10,.042);
const helmet=cut([
  [-.137,0,0],[-.132,.116,.107,1,.034],[-.107,.147,.12,1,.026],
  [-.052,.147,.129,1,.008],[.035,.14,.128],[.087,.121,.111],[.122,.09,.086],[.14,.05,.051],[.146,0,0]
],18);
const face=cut([
  [-.114,.035,.038,.64,.049],[-.093,.076,.064,.84,.021],[-.042,.095,.081,1,.008],
  [.012,.098,.082,.9],[.048,.103,.085],[.091,.086,.073],[.121,0,0]
],10);
const up=V(0,1,0);
const darken=(color,f)=>new T.Color(color).multiplyScalar(f);

export function person(k,x,y,z,shirt,pose=0,dir=1){
  const {box,put,rod,round,rubber,head}=k;
  const seated=pose===3,fan=seated&&x>0,marshal=shirt===safety;
  const crew=!seated&&y<1&&!marshal, radio=pose===1;
  const phase=z*1.82+x*.3;
  const seed=Math.abs(Math.round(3219*Math.sin(phase)));
  const skin=[0xb77e5a,0xd59873,0x7e4b34,0xe3af8a,0x9c684b][seed%5];
  const hair=[0x2c211c,0x603a28,0xb18558,0x252124,0x50443c][seed%5];
  const X=u=>x+dir*u;
  const ball=(c,u,h,v,w,l,d,m=rubber)=>put(head,m,c,X(u),y+h,z+v,w,l,d);
  const panel=(c,u,h,v,w,l,d,m=rubber,angle=0)=>box(c,X(u),y+h,z+v,w,l,d,m,dir*angle);
  function tube(c,a,b,r,d=r,geo=sleeve,mat=cloth){
    rod(c,X(a[0]),y+a[1],z+a[2],X(b[0]),y+b[1],z+b[2],r,mat,geo,d);
  }
  const bar=(c,a,b,r)=>tube(c,a,b,r,r,round,rubber);
  const hip=seated?.501:.923+.027*Math.sin(phase);
  const lean=fan?.09+.074*Math.cos(phase):pose===2?.092:.049;
  const build=1+.09*Math.sin(phase*5);
  const height=1+.076*Math.cos(phase*3);
  const top=hip+.55*height;
  const pants=marshal?0xd95b17:fan?[0x404c5a,0x20232c,0x685e50][seed%3]:0x232934;
  const base=crew?darken(shirt,.32):shirt;
  const listen=t=>T.MathUtils.smoothstep(Math.cos(t*.76+phase),.28,.95);
  const phone=fan&&seed%7===1;
  const folded=fan&&seed%3===0&&!phone;
  const tablet=!seated&&pose===2;
  const torso=new T.Quaternion().setFromUnitVectors(up,V(dir*lean,.55*height,0).normalize());
  put(jacket,cloth,base,x,y+hip,z,build,height,build,torso);
  if(!seated)ball(pants,0,hip-.01,0,.287,.169,.383*build);
  if(!fan){
    put(round,rubber,ink,X(lean*.13),y+hip+.071,z,.285*build,.051,.39*build);
    put(round,rubber,ink,X(lean),y+top+.02,z,.201,.085,.207);
    panel(0x575d63,.145*build,hip+.072,0,.016,.043,.065);
    if(!seated){
      const front=h=>lean*h/.55+.148*build;
      for(const s of [-1,1]){
        const v=s*.113*build;
        bar(crew?shirt:ink,[front(.147)-.038,hip+.147,v],[front(.368)-.022,hip+.368,v],.012);
        bar(piping,[front(.368)-.022,hip+.368,v],[front(.445)-.026,hip+.445,v],.011);
      }
      // Zipper, chest tape, radio pocket and laminated pass.
      bar(ink,[front(.11),hip+.11,0],[front(.39)+.022,hip+.39,0],.011);
      panel(ink,front(.378),hip+.378,.084,.026,.059,.095);
      panel(piping,front(.378)+.014,hip+.385,.084,.004,.011,.069);
      panel(piping,front(.378),hip+.378,-.089,.022,.049,.064);
      panel(shirt,front(.378)+.012,hip+.38,-.089,.005,.014,.056);
      panel(ink,-.06,hip+.083,-.193*build,.094,.155,.052);
      bar(ink,[-.07,hip+.15,-.206],[-.08,hip+.24,-.206],.01);
      if(marshal){
        for(const h of [.185,.26])put(round,rubber,piping,X(h*lean/.55),y+hip+h,z,.314,.039,.411);
      }
    }
  }else if(seed%3===1)ball(darken(shirt,.56),lean-.097,top-.017,0,.24,.177,.388);
  for(const side of [-1,1]){
    const s=side,step=.1*Math.cos(phase)+.06;
    const foot=seated?.377+.055*s:s*step;
    const spread=seated?.125:.145+.035*Math.sin(phase);
    const knee=[seated?.396:.041+s*step*.64,seated?.459:.491,.131*s];
    const ankle=[foot,.102,spread*s];
    tube(pants,ankle,knee,.18,.174,trouser);
    tube(pants,knee,[0,hip,.092*s],.208,.194,trouser);
    if(seated)ball(pants,...knee,.172,.174,.162);
    else put(kneePad,cloth,darken(pants,.81),X(knee[0]+.012),y+knee[1],z+knee[2],1,1,1);
    ball(ink,foot+.066,.073,spread*s,.283,.132,.131);
    if(!fan){
      ball(ink,foot+.064,.029,spread*s,.291,.051,.143);
      ball(ink,foot,.126,spread*s,.154,.159,.141);
      ball(0x697078,foot+.075,.12,spread*s,.062,.024,.102);
      panel(darken(pants,.72),knee[0]*.6,hip-.209,.199*s,.131,.157,.028);
      panel(ink,knee[0]*.6,hip-.155,.216*s,.136,.034,.018);
      const shin=f=>ankle.map((v,i)=>v+(knee[i]-v)*f);
      tube(marshal?piping:ink,shin(.19),shin(.31),.173,.169,round,rubber);
      tube(marshal?piping:shirt,shin(.26),shin(.29),.175,.171,round,rubber);
      for(let i=0;i<3;i++)bar(0x62656b,[foot+.06+.016*i,.14-.006*i,spread*s-.038],
        [foot+.06+.016*i,.14-.006*i,spread*s+.038],.008);
      k.ao(X(foot+.05),y+.008,z+spread*s,.48,.29);
    }
    const shoulder=[lean*.9,top-.054,.188*build*s];
    const elbow=[fan?.146+.091*Math.cos(phase):.068,hip+.214+.036*Math.cos(phase+s),.246*build*s];
    const hand=seated?(phone?[.342,top+.085,.073*s]:folded?[lean+.14,hip+.25+.058*s,-.105*s]:
      [.34+.049*Math.sin(phase),hip+.069,.102*s]):
      tablet?[.356,hip+.305,.139*s]:radio?[.225,hip+.576,.137*s]:[.172,hip-.039,.191*s];
    tube(shirt,elbow,shoulder,.158,.157);
    ball(shirt,...shoulder,.15,.148,.154);
    if(!fan){
      const band=h=>elbow.map((v,i)=>v+(shoulder[i]-v)*h);
      tube(marshal?piping:ink,band(.49),band(.63),.163,.16,round,rubber);
      tube(piping,band(.65),band(.69),.164,.16,round,rubber);
      ball(shirt,...elbow,.139,.153,.14);
    }
    if(radio){
      k.bind(V(X(elbow[0]),y+elbow[1],z+elbow[2]),(t,r)=>{
        const lift=s===1?listen(t):.37+.09*Math.cos(t+phase);
        r.set(0,0,dir*(-1.21+1.58*lift));
      });
    }
    tube(fan&&seed%2?skin:shirt,hand,elbow,.121,.122);
    const glove=crew||marshal?ink:skin;
    ball(glove,...hand,.106,.132,.084);
    if(!fan){
      const wrist=f=>hand.map((v,i)=>v+(elbow[i]-v)*f);
      tube(ink,wrist(.035),wrist(.24),.115,.115,round,rubber);
      tube(piping,wrist(.2),wrist(.225),.116,.116,round,rubber);
      ball(glove,hand[0]+.019,hand[1]+.023,hand[2]-.038*s,.049,.076,.041);
      if(radio&&s===-1){
        panel(ink,.229,hip+.625,-.128,.055,.159,.08);
        panel(ink,.227,hip+.747,-.155,.012,.101,.012);
      }
    }
    k.bind(null);
  }
  if(phone)panel(ink,.363,top+.104,0,.021,.085,.163);
  if(tablet){
    panel(ink,.381,hip+.303,0,.026,.19,.296,rubber,-.36);
    panel(0x43474b,.397,hip+.303,0,.01,.173,.273,rubber,-.36);
    panel(0xb8c3c5,.403,hip+.311,0,.012,.021,.07,rubber,-.36);
  }
  bar(crew?ink:skin,[lean,top,0],[lean,top+.144,0],.134);
  const h=top+.158;
  k.bind(V(X(lean),y+top+.07,z),(t,r)=>{
    const turn=.43*Math.sin(phase+.52*t);
    const nod=tablet?-.28-.32*listen(t):phone?-.12:.045*Math.sin(phase+t*1.3);
    r.set(.06*Math.sin(phase),turn,dir*nod,'YZX');
  });
  if(crew){
    const rot=new T.Quaternion().setFromAxisAngle(up,dir<0?Math.PI:0);
    put(helmet,shell,ink,X(lean+.012),y+h,z,1,1,1,rot);
    ball(0x57748f,lean+.077,h+.01,0,.209,.14,.268,visor);
    ball(shirt,lean+.018,h+.067,0,.285,.047,.254,shell);
    ball(piping,lean+.014,h+.084,0,.267,.017,.243,shell);
    ball(shirt,lean+.096,h-.09,0,.2,.068,.202,shell);
    for(const s of [-1,1])ball(0x636971,lean+.025,h+.012,.126*s,.034,.034,.011,shell);
    for(let i=-2;i<=2;i++)panel(ink,lean+.195,h-.091,i*.014,.009,.021,.006);
  }else{
    put(face,cloth,skin,X(lean+.016),y+h,z,1,1,1,new T.Quaternion().setFromAxisAngle(up,dir<0?Math.PI:0));
    ball(hair,lean-.011,h+.046,0,.209,.168,.196);
    ball(skin,lean+.112,h-.018,0,.029,.047,.029);
    panel(0x754731,lean+.113,h-.056,0,.007,.006,.043);
    if(!fan||seed%3===0){
      ball(marshal?ink:shirt,lean+.007,h+.087,0,.225,.116,.204);
      ball(shirt,lean+.1,h+.058,0,.202,.02,.178);
    }else if(seed%3===1)ball(hair,lean-.068,h-.031,0,.132,.278,.198);
    for(const s of [-1,1]){
      if(fan&&seed%4!==0){
        ball(hair,lean+.107,h+.005,.035*s,.012,.011,.019);
        ball(hair,lean+.105,h+.019,.036*s,.011,.009,.041);
      }else ball(ink,lean+.105,h+.01,.039*s,.032,.043,.079,visor);
      if(!fan){
        ball(ink,lean,h,.098*s,.097,.127,.061);
        bar(ink,[lean,h,.121*s],[lean,h+.132,.058*s],.026);
      }
    }
    if(!fan)bar(ink,[lean,h,-.118],[lean+.136,h-.062,-.024],.012);
  }
  k.bind(null);
  if(!seated)k.ao(x,y+.009,z,.98,.82);
}
