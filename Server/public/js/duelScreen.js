import {mapPoint} from './lobby.js';
import {Duel} from './duel.js';
import {DuelView} from './duelView.js';

const $=id=>document.getElementById(id);
const show=(id,visible)=>$(id).classList.toggle('hidden',!visible);
const text=(el,value)=>{if(el.textContent!==String(value)) el.textContent=value;};

function minimap(canvas,track,players,index) {
  const ctx=canvas.getContext('2d');
  const point=p=>mapPoint(track,p.x,p.z);
  ctx.clearRect(0,0,220,230);
  ctx.beginPath();
  track.samples.forEach((s,i)=>i?ctx.lineTo(...point(s)):ctx.moveTo(...point(s)));
  ctx.closePath();
  ctx.lineJoin='round';
  ctx.strokeStyle='#0c191edd';ctx.lineWidth=13;ctx.stroke();
  ctx.strokeStyle='#f4f3e9';ctx.lineWidth=4;ctx.stroke();
  ctx.fillStyle='#ddf86d';
  const [x,y]=point(track.startPose);
  ctx.fillRect(x-7,y-3,14,6);
  for (const i of [1-index,index]) {
    const car=players[i].car;
    ctx.save();ctx.translate(...point(car));ctx.rotate(car.heading);
    ctx.beginPath();
    if(i===index) {ctx.moveTo(0,-14);ctx.lineTo(9,9);ctx.lineTo(0,6);ctx.lineTo(-9,9);ctx.closePath();}
    else ctx.arc(0,0,8,0,2*Math.PI);
    ctx.lineWidth=3;ctx.strokeStyle='#fff';ctx.stroke();
    ctx.fillStyle=i?'#1874ff':'#f33b34';ctx.fill();ctx.restore();
  }
}

export class DuelScreen {
  constructor(options) {
    Object.assign(this,options);
    this.view=new DuelView(options);
    this.huds=[0,1].map(i=>{
      const el=$('driver-hud').content.firstElementChild.cloneNode(true);
      text(el.querySelector('.number'),'P'+(i+1));
      $('split').append(el);
      return selector=>el.querySelector(selector);
    });
    this.seats=document.querySelectorAll('.seats em');
    this.buttons=document.querySelectorAll('[data-laps]');
    for (const button of this.buttons) button.onclick=()=>{
      if (!this.race || this.race.phase!=='waiting' || this.race.begun) return;
      this.race.laps=Number(button.dataset.laps);
      this.grid();
    };
    $('pause').onclick=$('resume').onclick=()=>this.togglePause();
    $('restart').onclick=()=>{
      if (confirm('重新开始本局？当前进度将清空，本局不计胜场。')) this.rematch(false);
    };
    $('again').onclick=()=>this.rematch(true);
    $('leave').onclick=$('lobby').onclick=$('solo-mode').onclick=()=>{
      if(!this.race) return;
      if (this.race.phase==='results' || (!this.race.begun && !this.race.players.some(p=>p.online)) ||
          confirm('返回单人大厅？两台手机将断开，累计比分将清零。')) this.exit();
    };
  }

  setMode(enabled) {
    document.body.classList.toggle('duel',enabled);
    $('solo-mode').setAttribute('aria-pressed',!enabled);
    $('duel-mode').setAttribute('aria-pressed',enabled);
    text(document.querySelector('.card-title h2'),enabled?'扫码上赛道':'连接手柄');
    text(document.querySelector('.pair-copy'),enabled?'用两部手机的新版 App 先后扫描同一个二维码。':'手机与电脑连接同一网络，打开 APEX 扫码。');
    text(document.querySelector('.live-dot'),enabled?'0 / 2':'等待配对');
    text($('countdown'),'');
    if (enabled) {
      this.director.duel=[];this.race=new Duel(this.circuit);this.recordTime=0;this.saved=false;
      this.lastUI=this.lastSent=this.beep=0;
      this.count=this.previousPhase=null;
      this.view.enter();
      this.grid();
    } else {
      this.view.leave();
      this.race=null;
      document.body.classList.remove('settled');
      for (const id of ['split','pause','restart','lobby','intermission','results']) show(id,false);
      text($('track-length'),this.trackLabel);
    }
  }

  grid() {
    const {race}=this;
    for (const button of this.buttons) button.setAttribute('aria-pressed',Number(button.dataset.laps)===race.laps);
    text($('track-length'),(this.circuit.totalLength/1000).toFixed(2)+' km · '+race.laps+' 圈 · 双人竞速');
  }

  togglePause() {
    this.race?.pause(!this.race.manual,performance.now());
  }

  rematch(swap) {
    if (swap && !this.race.players.every(p=>p.online)) return;
    this.director.reset();this.recordTime=0;this.saved=false;
    this.director.duel=[];this.race.restart(swap);
    this.view.snap();
    this.beep=0;
  }

  message(msg,now) {
    const i=msg.player-1, r=this.race;
    if(msg.type==='upgrade_required') this.notify('旧版手机仅支持单人模式，请更新至 2.0');
    if(i!==0 && i!==1) return;
    switch(msg.type) {
      case 'controller_connected': r.connected(i,now); break;
      case 'controller_disconnected': r.disconnected(i,now); break;
      case 'control': r.control(i,msg,now); break;
      case 'action':
        if(msg.action==='reset_car') r.reset(i);
        if(msg.action==='quit') r.disconnected(i,now,true);
        break;
    }
  }

  effects() {
    const r=this.race;
    const buzz=(i,kind,intensity=1)=>this.send({type:'haptic',player:i+1,kind,intensity});
    for (const {type,i,intensity,point} of r.events.splice(0)) {
      switch(type) {
        case 'hit': this.view.hit(i,intensity,point);buzz(i,'wall_hit',intensity);break;
        case 'snap': this.view.snap(i);break;
        case 'release': this.send({type:'release',player:i+1});break;
        case 'lap': (r.players[i].history??=[]).push(r.players[i].lap.lastLapInvalid?'无效':this.fmtTime(r.players[i].lap.lastLapSec));this.audio.playLapChime(false);buzz(i,'lap_complete');break;
        case 'go': this.send({type:'lock_grid'});this.audio.playCountdownBeep(true);buzz(0,'go');buzz(1,'go');break;
        case 'champion': this.view.celebrate(i);break;
        case 'results':
          this.audio.playLapChime(true);
          if (r.winner!==null) {
            this.view.celebrate(r.winner);
            buzz(r.winner,'win');buzz(1-r.winner,'lose');
          }
          this.results();
          break;
      }
    }
    if(this.beep!==r.countdown && r.countdown) this.audio.playCountdownBeep(false);
    this.beep=r.countdown;
  }

  results() {
    const r=this.race;
    const [a,b]=r.players.map(p=>p.finishMs);
    const complete=a!==null && b!==null;
    const total=(p,i)=>p.finishMs===null?(i===r.winner?'—':'DNF'):this.fmtTime(p.finishMs/1000);
    const gap=p=>!complete || a===b || p.finishMs===Math.min(a,b)?'—':'+'+(Math.abs(a-b)/1000).toFixed(3)+' s';
    text(document.querySelector('#results h2'),r.winner===null?(r.reason==='平局'?'平局':'本局作废'):'P'+(r.winner+1)+' 获胜');
    text(document.querySelector('#results p'),r.laps+' 圈 · '+r.reason+'　/　累计比分 '+r.score.join(' : '));
    const head=document.querySelectorAll('#results th');
    r.score.forEach((score,i)=>text(head[i+1],'P'+(i+1)+'　'+score));
    const table=document.querySelector('#results tbody');
    table.replaceChildren();
    for(const [label,value] of [
      ['排名',(_,i)=>r.winner===null?'—':r.winner===i?'第 1 名':'第 2 名'],
      ...Array.from({length:r.laps},(_,i)=>['第 '+(i+1)+' 圈',p=>p.history?.[i]??'—']),
      ['总用时',total],['最佳圈速',p=>this.fmtTime(p.lap.bestLapSec)],['落后时间',gap],
    ]) {
      const row=table.insertRow();
      for(const v of [label,...r.players.map(value)]) text(row.insertCell(),v);
    }
  }

  hud(i,data) {
    const r=this.race,p=r.players[i], el=this.huds[i];
    const rank=el('.place'), next='第 '+data.rank+' 名';
    if(rank.textContent!==next && rank.textContent && !this.reduced)
      rank.animate([{color:'#ddf86d',transform:'scale(1.22)'},{}],{duration:480});
    text(rank,next);
    text(el('.lap-count'),data.lap+' / '+data.laps+' 圈');
    text(el('.duel-time'),this.fmtTime((p.finishMs??r.elapsed)/1000));
    text(el('.gap'),r.phase==='countdown'?'准备发车':data.status);
    text(el('.duel-speed b'),data.speedKmh);
    text(el('.sector'),p.lap.invalid?'本圈无效':'S'+p.lap.sector+'   '+this.fmtTime(p.lap.currentLapSec));
    text(el('.duel-input span'),(p.input.brake?'制动':p.input.throttle?'加速':'滑行')+'　'+(p.rtt??'—')+' ms');
    el('meter').value=p.input.steer;
    text(el('.flag'),p.finishMs!==null?'冠军':p.holdUntil>r.elapsed?'复位中':'');
    minimap(el('canvas'),this.circuit,r.players,i);
  }

  updateUI(now,data) {
    const r=this.race, done=r.phase==='results', waiting=r.phase==='waiting';
    const lost=r.phase==='reconnecting', paused=r.phase==='paused', count=r.players.filter(p=>p.online).length;
    document.body.classList.toggle('settled',done);
    show('pairing',waiting);show('footer',waiting);
    show('split',!waiting && !done);
    show('intermission',lost||paused);show('results',done);
    show('lobby',!done && (!waiting || count>0));
    show('pause',!waiting && !lost && !done);
    show('restart',!waiting && !lost && !done);
    show('resume',paused);
    text($('pause'),paused?'继续 Esc':'暂停 Esc');
    text($('countdown'),r.countdown || (r.phase==='racing' && now<r.goUntil?'GO!':''));
    if (this.count!==count) {
      this.count=count;
      this.setConnection('手机已连接 '+count+' / 2',count===2);
    }
    if(waiting) {
      text(document.querySelector('.live-dot'),count+' / 2');
      r.players.forEach((p,i)=>text(this.seats[i],p.online?'已连接':p.offlineSince===null?'等待扫码':'等待重连'));
      text($('grid-hint'),count===2?data[0].status:'两台手机连齐后自动倒计时');
    } else if(done) {
      $('again').disabled=count!==2;
      text($('again'),count===2?'再来一局　→':'等待双方连接');
    } else {
      if(paused||lost) {
        text(document.querySelector('#intermission h2'),paused?'比赛暂停':'等待重连 · '+r.remaining+' 秒');
        text(document.querySelector('#intermission p'),paused?'按 Esc 继续，倒计时后恢复驾驶':'请用原手机重连，或重新扫描下方二维码');
        const qr=document.querySelector('#intermission img');
        qr.classList.toggle('hidden',!lost);
        if(lost && qr.src!==$('qr').src) qr.src=$('qr').src;
      }
      data.forEach((d,i)=>this.hud(i,d));
    }
  }

  frame(now,dt) {
    const r=this.race;
    r.update(now);
    this.effects();
    if(now-this.lastUI>=50 || r.phase!==this.previousPhase) {
      const data=r.players.map((_,i)=>r.telemetry(i));
      this.updateUI(now,data);
      if (now-this.lastSent>=100 || this.previousPhase!==r.phase) {
        data.forEach(this.send);
        this.lastSent=now;
      }
      this.previousPhase=r.phase;
      this.lastUI=now;
    }
    const step=r.elapsed-(this.recordTime||0);
    if(step>0) this.director.record(r.players,step/1000);
    this.recordTime=r.elapsed;
    if(r.phase==='results' && !this.saved){this.director.finish();this.saved=true;$('duel-watch').disabled=this.director.duel.length<2;}
    if(r.phase!=='results') this.saved=false;
    this.scene.userData.weather(r.elapsed/1000,this.view.level);
    this.view.render(r.players,dt,r.phase,r.countdown);
  }
}
