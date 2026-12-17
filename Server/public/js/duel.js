import {createCarState,stepCarPhysics,CAR_SPECS} from './carPhysics.js';
import {CHECKPOINT_GATES,createLapTracker,resolveTrackCollision,updateLapProgress} from './track.js';

const STEP = 10; // ms, one shared clock for both cars
const TIMEOUT = 30000;
const neutral = () => ({steer:0,throttle:0,brake:0});


function pose(track,progress,offset) {
  const s = track.samples[(track.startSampleIndex + Math.round(progress*track.sampleCount)) % track.sampleCount];
  return createCarState({y:s.y+s.bank*offset,grade:s.grade,bank:s.bank,line:s.line,trackHeading:s.heading,offset,progressT:s.t,x:s.x+offset*s.rightX,z:s.z+offset*s.rightZ,heading:s.heading});
}

// The v4 splitter and rear wing extend 2.40 m forward and 2.36 m aft.
// Fit the body between the mirrors, using the same frame as stepCarPhysics.
const halfLength=2.38, halfWidth=1.08;
function chassis(car){
  const s=Math.sin(car.heading),c=Math.cos(car.heading);
  return {s,c,x:car.x+.02*s,z:car.z-.02*c,
    vx:car.speed*s+(car.lateralSpeed||0)*c,vz:-car.speed*c+(car.lateralSpeed||0)*s};
}
function radius(body,x,z){
  return halfLength*Math.abs(body.s*x-body.c*z)+halfWidth*Math.abs(body.c*x+body.s*z);
}
function redirect(car,body,x,z){
  const forward=x*body.s-z*body.c, lateral=x*body.c+z*body.s;
  // Let the steering assist follow a glancing blow without snapping a T-boned car through 90°.
  const turn=Math.max(-.16,Math.min(.16,Math.atan2(lateral,Math.max(5,Math.abs(forward)))))*Math.sign(forward);
  car.heading+=turn;
  const speed=forward*Math.cos(turn)+lateral*Math.sin(turn);
  car.speed=Math.max(CAR_SPECS.maxReverseSpeed,Math.min(CAR_SPECS.maxForwardSpeed,speed));
  car.lateralSpeed=lateral*Math.cos(turn)-forward*Math.sin(turn);
}

// Separating axes for two oriented chassis. Tie-break geometrically, independent of player index.
export function separateCars(a,b,point){
  if((a.x-b.x)**2+(a.z-b.z)**2>28)return 0;
  if(a.x>b.x || (a.x===b.x && (a.z>b.z || (a.z===b.z && a.heading>b.heading))))
    return separateCars(b,a,point);
  const A=chassis(a),B=chassis(b);
  const dx=B.x-A.x,dz=B.z-A.z;
  let depth=Infinity,nx=0,nz=0;
  for(const [x,z] of [[A.c,A.s],[A.s,-A.c],[B.c,B.s],[B.s,-B.c]]){
    const d=dx*x+dz*z;
    const overlap=radius(A,x,z)+radius(B,x,z)-Math.abs(d);
    if(overlap<=0)return 0;
    if(overlap<depth-1e-9){
      depth=overlap;
      nx=d<0?-x:x;
      nz=d<0?-z:z;
    }
  }
  const closing=(A.vx-B.vx)*nx+(A.vz-B.vz)*nz;
  if(closing>0){
    // Equal masses, low restitution. Preserve velocity tangential to the contact.
    const impulse=.5*closing*(closing>1?1.12:1);
    redirect(a,A,A.vx-impulse*nx,A.vz-impulse*nz);
    redirect(b,B,B.vx+impulse*nx,B.vz+impulse*nz);
  }
  // Redirecting changes the projected length. Refit along the original axis
  // before separating, without applying a second impulse on the following tick.
  const left=chassis(a),right=chassis(b);
  const ra=radius(left,nx,nz),rb=radius(right,nx,nz);
  const distance=(right.x-left.x)*nx+(right.z-left.z)*nz;
  const correction=Math.max(0,(ra+rb-distance+.001)/2);
  a.x-=nx*correction; a.z-=nz*correction;
  b.x+=nx*correction; b.z+=nz*correction;
  if(point){
    point.x=(left.x+right.x+(ra-rb)*nx)/2;
    point.z=(left.z+right.z+(ra-rb)*nz)/2;
  }
  return closing<.55?0:Math.min(1,closing/18);
}

function driver(track,lane) {
  return {car:pose(track,0,lane),lane,lap:createLapTracker(),input:neutral(),lastHit:-500,
    finishMs:null,holdUntil:0,distance:0,lapStart:0,online:false,last:-Infinity,rtt:null,offlineSince:null};
}

export class Duel {
  constructor(track,laps=3) {
    this.track=track;
    this.laps=laps;
    this.score=[0,0];
    this.events=[];
    this.players=[];
    this.grid=1;
    this.locked=false;
    this.restart(false);
  }

  restart(swap) {
    if (swap) this.grid*=-1;
    this.players=[-2.3,2.3].map((offset,i)=>{
      const next=driver(this.track,offset*this.grid), prev=this.players[i];
      if (prev) Object.assign(next,{online:prev.online,last:prev.last,rtt:prev.rtt,input:prev.input});
      return next;
    });
    this.phase='waiting';
    this.begun=false;
    this.manual=false;
    this.now=0;
    this.elapsed=0;
    this.countdown=0;
    this.startAt=null;
    this.cutoff=null;
    this.winner=null;
    this.reason='';
    this.events=[];
    this.goUntil=0;
  }

  connected(i,now) {
    Object.assign(this.players[i],{online:true,input:neutral(),rtt:null,last:-Infinity,joined:now});
  }

  control(i,msg,now) {
    const p=this.players[i];
    if (!p.online) return;
    this.update(now);
    p.input={steer:msg.steer,throttle:msg.throttle,brake:msg.brake};
    p.last=now;
    p.offlineSince=null;
    if (Number.isFinite(msg.rttMs) && msg.rttMs>=0) p.rtt=msg.rttMs;
  }

  disconnected(i,now,quit=false) {
    const p=this.players[i];
    p.online=false;
    p.input=neutral();
    p.offlineSince ??= now;
    if (quit && !this.begun) p.offlineSince=now-TIMEOUT;
    if (!this.begun) this.manual=false;
    if (this.phase==='results') return;
    if (this.cutoff!==null) {
      if (p.finishMs===null) this.finish(1-i,'未完赛');
    } else if (quit && this.begun) this.finish(1-i,'对手弃权');
    this.update(now);
  }

  pause(on,now) {
    if (this.phase==='results' || this.phase==='reconnecting') return;
    if (!this.begun && !['countdown','paused'].includes(this.phase)) return;
    this.manual=on;
    this.update(now);
  }

  reset(i) {
    const p=this.players[i];
    if (this.phase!=='racing' || p.finishMs!==null || p.holdUntil>this.elapsed) return;
    const gate=CHECKPOINT_GATES[p.lap.passedCheckpoints.filter(Boolean).length-1] || 0;
    p.car=pose(this.track,gate,p.lane);
    p.lap.lastProgressT=p.car.progressT;
    p.lap.invalid=true;
    p.distance=(p.lap.completedLaps+gate)*this.track.totalLength;
    p.holdUntil=this.elapsed+2000;
    this.events.push({type:'snap',i});
  }

  get poorNetwork() {
    const [a,b]=this.players.map(p=>p.rtt);
    return Math.max(a,b)>150 || (a!==null && b!==null && Math.abs(a-b)>80);
  }

  update(time) {
    const now=this.now=Math.max(time,this.now);
    if (this.phase==='results') return;
    const missing=[];
    this.players.forEach((p,i)=>{
      if (p.finishMs!==null) return;
      if (p.online && now-p.last<=350) return;
      missing.push(i);
      if (p.online && now-(Number.isFinite(p.last)?p.last:p.joined)>350) p.offlineSince ??= now;
      if (!this.locked && !p.online && p.offlineSince!==null && now-p.offlineSince>=TIMEOUT) {
        this.events.push({type:'release',i});
        p.offlineSince=null;
      }
    });
    if (missing.length && this.cutoff!==null) return this.finish(1-missing[0],'未完赛');
    if (missing.length && this.begun) {
      this.phase='reconnecting';
      this.countdown=0;
      for (const i of missing) this.players[i].offlineSince ??= now;
      this.remaining=Math.ceil((TIMEOUT-Math.min(...missing.map(i=>now-this.players[i].offlineSince)))/1000);
      if (missing.every(i=>now-this.players[i].offlineSince>=TIMEOUT)) {
        if (missing.length===2) this.finish(null,'双方掉线');
        else this.finish(1-missing[0],'重连超时');
      }
      return;
    }
    if (this.manual || missing.length || (!this.begun && this.poorNetwork)) {
      this.phase=this.manual?'paused':'waiting';
      this.countdown=0;
      return;
    }
    if (!['countdown','racing'].includes(this.phase)) {
      this.phase='countdown';
      this.startAt=now+3000;
    }
    if (this.phase==='countdown') {
      this.countdown=Math.max(0,Math.ceil((this.startAt-now)/1000));
      if (this.countdown) return;
      this.phase='racing';
      this.begun=true;
      this.locked=true;
      this.clock=this.startAt;
      this.goUntil=now+800;
      this.events.push({type:'go'});
    }
    while (this.phase==='racing' && this.clock+STEP<=now) {
      this.clock+=STEP;
      this.step();
    }
  }

  get wetness() {return Math.max(.4,1-this.elapsed/800000);}

  step() {
    const active=this.players.map(p=>p.finishMs===null && p.holdUntil<=this.elapsed);
    this.elapsed+=STEP;
    this.players.forEach((p,i)=>{
      if (active[i]) p.car=stepCarPhysics(p.car,p.input,STEP/1000,this.wetness);
      else if (p.finishMs!==null) {
        p.car=stepCarPhysics(p.car,{steer:0,throttle:1,brake:1},STEP/1000,this.wetness);
        p.car=resolveTrackCollision(this.track,p.car).car;
      }
    });
    const point={};
    const contact=active.every(Boolean)?separateCars(this.players[0].car,this.players[1].car,point):0;
    const hadLeader=this.cutoff!==null;
    this.players.forEach((p,i)=>{
      if (!active[i]) {
        // Checkpoint recovery is a two second penalty on both race and lap clocks.
        if(p.finishMs===null) p.lap.currentLapSec+=STEP/1000;
        return;
      }
      const hit=resolveTrackCollision(this.track,p.car);
      p.car=hit.car;
      const intensity=Math.max(contact,hit.wallHitIntensity);
      if (intensity>0 && this.elapsed-p.lastHit>240) {
        p.lastHit=this.elapsed;
        this.events.push({type:'hit',i,intensity,point:contact ? point : undefined});
      }
      const progress=hit.progressT;
      const prev=p.lap.lastProgressT;
      p.lap=updateLapProgress(p.lap,progress,STEP/1000,true,hit.invalid);
      if (p.lap.justFinishedLap) {
        const crossing=this.elapsed-Math.round(STEP*progress/(1-prev+progress));
        const lapSec=(crossing-p.lapStart)/1000;
        p.lap.lastLapSec=lapSec;
        if(!p.lap.lastLapInvalid) p.best=Math.min(p.best??Infinity,lapSec);
        p.lap.bestLapSec=p.best??null;
        p.lapStart=crossing;
        if (p.lap.completedLaps===this.laps) {
          p.finishMs=crossing;
          this.cutoff=Math.min(this.cutoff??Infinity,crossing+TIMEOUT);
        }
        this.events.push({type:'lap',i});
      }
      // Accumulate signed travel across the line. Reversing over the line
      // must never put a driver nearly a whole lap ahead.
      const delta=progress-prev;
      p.distance+=(delta-Math.round(delta))*this.track.totalLength;
      if (p.lap.justFinishedLap) p.distance=(p.lap.completedLaps+progress)*this.track.totalLength;
    });
    if (this.cutoff===null) return;
    const [a,b]=this.players.map(p=>p.finishMs);
    if (a!==null && b!==null) this.finish(a===b?null:a<b?0:1,a===b?'平局':'全部完赛');
    else if (this.elapsed>=this.cutoff) this.finish(a===null?1:0,'未完赛');
    else if (!hadLeader) this.events.push({type:'champion',i:a===null?1:0});
  }

  finish(winner,reason) {
    if (this.phase==='results') return;
    this.phase='results';
    this.winner=winner;
    this.reason=reason;
    if (winner!==null) this.score[winner]++;
    this.events.push({type:'results'});
  }

  telemetry(i) {
    const p=this.players[i],other=this.players[1-i];
    const gap=p.distance-other.distance;
    const done=this.phase==='results';
    const rank=done ? (this.winner===null || this.winner===i?1:2)
      : p.finishMs!==null ? 1 : other.finishMs!==null || gap<-.001 ? 2 : 1;
    let status,result='';
    if (done) {
      result=this.winner===null?(this.reason==='平局'?'tie':'void'):rank===1?'win':'lose';
      status={win:'比赛胜利',lose:'比赛失利',tie:'平局',void:'本局作废'}[result]+' · '+this.reason;
    } else if (this.phase==='waiting') status=!other.online?'等待对手加入':this.poorNetwork?'网络延迟过高，等待恢复':'正在检查连接';
    else if (this.phase==='countdown') status=String(this.countdown);
    else if (this.phase==='paused') status='比赛暂停';
    else if (this.phase==='reconnecting') status='等待重连 · '+this.remaining+' 秒';
    else if (p.finishMs!==null) status='冠军 · 等待对手完赛';
    else if (this.cutoff!==null) status='完赛倒计时 · '+Math.ceil((this.cutoff-this.elapsed)/1000)+' 秒';
    else if (p.holdUntil>this.elapsed) status='复位 · '+Math.ceil((p.holdUntil-this.elapsed)/1000)+' 秒';
    else if (this.now<this.goUntil) status='GO!';
    else status=Math.abs(gap)<.5?'并驾齐驱':(gap>0?'领先 ':'落后 ')+Math.round(Math.abs(gap))+' m';
    return {type:'telemetry',player:i+1,speedKmh:Math.round(Math.abs(p.car.speed)*3.6),
      lap:Math.min(p.lap.currentLap,this.laps),laps:this.laps,rank,countdown:this.countdown,
      phase:p.finishMs!==null && !done?'finished':this.phase,status,result,score:this.score.join(' : ')};
  }
}
