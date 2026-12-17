import * as THREE from 'three';
import {CAMERA_MODES,CAMERA_LABELS,updateRaceCar,chaseCamera,renderDriver} from './raceCar.js';
import {Photo,parameters} from './photo.js';

const fields = ['x','y','z','speed','heading','bodyRoll','wheelSpin','steerCurrent'];
const clone = ({car,input,finishMs})=>({
  car:Object.fromEntries(fields.map(key=>[key,car[key] || 0])),
  input:{brake:input?.brake || 0,throttle:input?.throttle || 0},
  finished:finishMs!=null,
});

export function sampleTape(tape,t) {
  let lo = 0, hi = tape.length-1;
  while (lo+1<hi) {
    const mid = (lo+hi)>>1;
    if (tape[mid].time<=t) lo = mid;
    else hi = mid;
  }
  const a = tape[lo], b = tape[hi];
  if (t>=b.time) return b.players;
  if (t<=a.time) return a.players;
  const f = (t-a.time)/(b.time-a.time);
  return a.players.map((player,i)=>{
    const p = player.car, q = b.players[i].car;
    // Do not fly across the circuit when a player resets.
    if (Math.hypot(p.x-q.x,p.z-q.z)>8) return player;
    const car = {};
    for (const field of fields) car[field] = THREE.MathUtils.lerp(p[field],q[field],f);
    const turn = q.heading-p.heading;
    car.heading = p.heading+Math.atan2(Math.sin(turn),Math.cos(turn))*f;
    return {...player,car};
  });
}

function time(seconds) {
  const mins = Math.floor(seconds/60);
  return String(mins).padStart(2,'0')+':'+(seconds%60).toFixed(2).padStart(5,'0');
}

const markup = `
  <canvas class="capture" aria-label="16 比 9 摄影预览"></canvas>
  <div class="studio-top"><strong></strong><button data-act="exit">退出　Esc</button></div>
  <div class="playback">
    <div class="transport"><button data-act="run" class="primary"></button>
      <select aria-label="回放速度">${[.25,.5,1,2,4].map(n=>`<option value="${n}">${n}×</option>`).join('')}</select>
      <b class="clock"></b>
      <button data-act="driver"></button><button data-act="cam"></button>
      <button data-act="photo">摄影　P</button>
    </div>
    <input aria-label="回放进度" class="timeline" type="range" min="0" step="0.001">
  </div>
  <div class="lens">
    <h2>镜头设置</h2>
    ${Object.entries(parameters).map(([key,[label,min,max,step]])=>`<label>${label}<output></output><input aria-label="${label}" data-key="${key}" type="range" min="${min}" max="${max}" step="${step}"></label>`).join('')}
    <button data-act="lock">对准赛车</button><button data-act="home">重置机位</button>
    <button data-act="save" class="primary">导出 4K 照片</button>
  </div>
  <div class="lens-help">拖动环绕 · 右键转向 · 滚轮变焦 · WASD 移动 · Q / E 升降 · H 隐藏界面</div>`;

export class Director {
  constructor(options) {
    Object.assign(this,options);
    this.reset();
    this.best = [];
    this.duel = [];
    this.active = false;
    this.drivers = [];
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = '/director.css';
    document.head.append(link);
    const panel = this.panel = document.createElement('section');
    panel.id = 'director';
    panel.hidden = true;
    panel.innerHTML = markup;
    document.body.append(panel);
    const query = this.query = selector=>panel.querySelector(selector);
    this.button = name=>query('[data-act="'+name+'"]');
    panel.onclick = e=>this.action(e.target.dataset.act);
    query('select').onchange = e=>{this.rate=Number(e.target.value);};
    query('.timeline').oninput = e=>this.seek(Number(e.target.value));
    for (const input of panel.querySelectorAll('[data-key]')) {
      input.oninput = ()=>{
        if (this.lens.output) return;
        this.lens.params[input.dataset.key] = Number(input.value);
        this.refresh(this.lens.params);
        this.lens.dirty();
      };
    }
    const canvas = query('.capture');
    canvas.oncontextmenu = e=>e.preventDefault();
    canvas.onpointerdown = e=>canvas.setPointerCapture(e.pointerId);
    canvas.onpointermove = e=>{
      if (!canvas.hasPointerCapture(e.pointerId) || this.lens.output) return;
      this.lens.drag(e.movementX,e.movementY,e.buttons===1);
    };
    canvas.onwheel = e=>{
      if (this.lens.output) return;
      e.preventDefault();
      const p = this.lens.params;
      p.focal = THREE.MathUtils.clamp(p.focal-Math.sign(e.deltaY)*2,18,135);
      this.refresh(p);
      this.lens.dirty();
    };
    for (const event of ['keydown','keyup']) window.addEventListener(event,e=>this.key(e),true);
    window.addEventListener('blur',()=>{this.lens?.keys.clear();});
  }

  reset() {
    this.current = [];
    this.elapsed = 0;
  }

  record(players,dt,weatherTime) {
    if (this.active) return;
    if (this.current.length && players.length!==this.current[0].players.length) this.reset();
    if (!this.current.length) this.weatherStart = weatherTime ?? 0;
    this.elapsed += dt;
    const last = this.current.at(-1);
    if (last && this.elapsed-last.time<1/30-.0001) return;
    this.current.push({time:last?this.elapsed:0,weatherStart:this.weatherStart,players:players.map(clone)});
    // Decimate old data instead of dropping the start of an unusually long race.
    if (this.current.length>=54000) this.current = this.current.filter((_,i)=>i%2===0);
  }

  finish(keep=true) {
    if (keep && this.current.length>1) {
      if (this.current[0].players.length===2) this.duel = this.current;
      else this.best = this.current;
    }
    this.reset();
  }

  play(tape=this.current) {
    if (this.active || !tape || tape.length<2) return false;
    this.tape = tape;
    this.duration = tape.at(-1).time;
    this.time = 0;
    this.rate = 1;
    this.running = true;
    this.query('select').value = '1';
    this.query('.timeline').max = this.duration;
    this.enter(tape[0].players);
    return true;
  }

  photo(players=this.players) {
    if (!players?.length || this.lens) return false;
    if (!this.active) this.enter(players.map(clone));
    this.drivers[this.index].rear = false;
    this.lens = new Photo(this.query('.capture'),this.circuit,players[this.index].car,p=>this.refresh(p));
    this.panel.classList.add('photography');
    this.query('strong').textContent = '摄影模式　 /　16 ∶ 9';
    this.button('exit').textContent = this.tape ? '返回回放　Esc' : '退出　Esc';
    return true;
  }

  enter(players) {
    this.active = true;
    this.players = players;
    this.index = 0;
    this.hidden = this.getHidden?.() || [];
    this.scene.traverseVisible(o=>{if (o.userData.raceCar) this.hidden.push(o);});
    this.hidden = this.hidden.filter(Boolean).filter(o=>o.visible);
    this.hidden.forEach(o=>{o.visible=false;});
    const renderer = this.renderer;
    this.viewport = renderer.getViewport(new THREE.Vector4());
    this.size = renderer.getSize(new THREE.Vector2());
    this.scissor = renderer.getScissorTest();
    renderer.setScissorTest(false);
    players.forEach((p,i)=>{
      const d = this.drivers[i] ||= {
        mesh:this.createCar(i+1),circuit:this.circuit,camera:new THREE.PerspectiveCamera(53,1,.1,6000),
        target:new THREE.Vector3(),yaw:0,offset:0,shake:0,
      };
      Object.assign(d,{snap:true,mode:'tv',rear:false});
      this.scene.add(d.mesh.root);
    });
    this.panel.hidden = false;
    document.body.classList.add('directing');
    this.button('driver').hidden = players.length<2;
    this.playbackControls();
  }

  playbackControls() {
    this.panel.classList.remove('photography','clean','saving');
    this.button('exit').textContent = '退出　Esc';
    this.query('strong').textContent = this.tape===this.best ? '最佳圈回放' : this.players.length===2 ? '双人竞速回放' : '单人回放';
  }

  close() {
    if (!this.active) return;
    this.active = false;
    this.tape = this.lens = this.players = null;
    this.drivers.forEach(d=>this.scene.remove(d.mesh.root));
    this.hidden.forEach(o=>{o.visible=true;});
    this.panel.hidden = true;
    document.body.classList.remove('directing');
    const size = this.renderer.getSize(new THREE.Vector2());
    if (size.equals(this.size)) this.renderer.setViewport(this.viewport);
    else this.renderer.setViewport(0,0,size.x,size.y);
    this.renderer.setScissorTest(this.scissor);
    this.renderer.shadowMap.needsUpdate = true;
    this.onExit?.();
  }

  seek(t) {
    this.time = THREE.MathUtils.clamp(t,0,this.duration);
    this.drivers.forEach(d=>{d.snap=true;});
  }

  refresh(params) {
    for (const input of this.panel.querySelectorAll('[data-key]')) {
      const key = input.dataset.key;
      input.value = params[key];
      input.previousElementSibling.textContent = (key==='aperture'?'ƒ/':'')+input.value+' '+parameters[key][4];
    }
  }

  key(e) {
    if (!this.active || e.metaKey || e.ctrlKey || e.altKey) return;
    e.stopImmediatePropagation();
    const key = e.key.toLowerCase();
    if (key==='tab') return;
    if (key==='b' && !this.lens) this.drivers[this.index].rear = e.type==='keydown';
    if (e.type==='keyup') { this.lens?.keys.delete(key); return; }
    if (['enter',' ','arrowleft','arrowright'].includes(key) && e.target.closest?.('#director button, #director input, #director select')) return;
    e.preventDefault();
    if (e.repeat) return;
    if (key==='escape') this.action('exit');
    else if (key==='h') this.panel.classList.toggle('clean');
    else if (this.lens) this.lens.keys.add(key);
    else if (key==='arrowleft' || key==='arrowright') this.seek(this.time+(key==='arrowright'?5:-5));
    else this.action(({' ':'run',c:'cam',p:'photo',v:'driver'})[key]);
  }

  action(act) {
    if (act==='exit') {
      if (this.lens && this.tape) {
        this.lens = null;
        this.playbackControls();
      } else this.close();
      return;
    }
    const d = this.drivers[this.index];
    if (this.lens) {
      if (this.lens.output) return;
      if (act==='lock') {this.lens.orient();this.lens.dirty();}
      if (act==='home') this.lens.reset(this.players[this.index].car);
      if (act==='save') this.lens.export();
      return;
    }
    if (act==='run') {
      if (this.time>=this.duration) {this.seek(0);this.running=true;}
      else this.running=!this.running;
    }
    if (act==='driver' && this.players.length===2) {
      d.rear = false;
      this.index = 1-this.index;
      Object.assign(this.drivers[this.index],{mode:d.mode,snap:true});
    }
    if (act==='cam') d.mode = CAMERA_MODES[(CAMERA_MODES.indexOf(d.mode)+1)%CAMERA_MODES.length];
    if (act==='photo') this.photo();
  }

  frame(dt) {
    if (!this.active) return false;
    const {scene,renderer,lens,circuit,index} = this;
    const d = this.drivers[index];
    const step = this.running && !lens ? dt*this.rate : 0;
    if (this.tape && !lens) {
      this.time = Math.min(this.duration,this.time+step);
      if (this.time===this.duration) this.running = false;
      this.players = sampleTape(this.tape,this.time);
    }
    this.players.forEach((p,i)=>{
      const driver = this.drivers[i];
      updateRaceCar(driver.mesh,p.car,p.input,step,{circuit,reduced:this.reduced,snap:driver.snap,finished:p.finished});
      if (i!==index) driver.snap = false;
    });
    const car = this.players[index].car;
    const weather = camera=>{
      this.onWeather?.(this.tape ? (this.tape[0].weatherStart??0)+this.time : null,car,camera);
      renderer.shadowMap.needsUpdate = renderer.shadowMap.enabled;
    };
    if (lens) {
      if (!lens.output) lens.move(dt);
      lens.render(renderer,scene,weather);
      this.panel.classList.toggle('saving',!!lens.output);
      this.button('save').textContent = lens.output ? '正在采样　'+lens.sample+' / 24' : '导出 4K 照片';
    } else {
      const {x:w,y:h} = renderer.getSize(new THREE.Vector2());
      renderer.setViewport(0,0,w,h);
      chaseCamera(d,car,w/h,step,this.reduced);
      weather(d.camera);
      renderDriver(renderer,scene,d);
      this.button('cam').textContent = CAMERA_LABELS[d.mode]+'　C';
      this.button('driver').textContent = 'P'+(index+1)+'　V';
      this.query('.timeline').value = this.time;
      this.query('.clock').textContent = time(this.time)+' / '+time(this.duration);
      this.button('run').textContent = this.running ? '暂停' : this.time===this.duration ? '重播' : '播放';
    }
    return true;
  }
}
