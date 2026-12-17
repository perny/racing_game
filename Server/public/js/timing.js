// Personal records are scoped to the course geometry and fixed weather profile.
const key='apex:fw4322:drying-v1';
export class Timing {
  constructor(){
    this.recorded=null;
    try {
      const record=JSON.parse(localStorage.getItem(key));
      if(record && Number.isFinite(record.time) && record.time>0 &&
          Array.isArray(record.sectors) && record.sectors.length===3 &&
          record.sectors.every(s=>Number.isFinite(s)&&s>0) &&
          Array.isArray(record.trace)) this.recorded=record;
    } catch { /* Keep session timing available without browser storage. */ }
    this.history=[];
    this.sessionBest=Infinity;
  }
  restart(lap){
    if(this.recorded){
      lap.bestLapSec=this.recorded.time;
      lap.bestSectors=this.recorded.sectors;
    }
    this.trace=[0];this.keep=false;return lap;
  }
  record(lap) {
    const bin=Math.floor(lap.lastProgressT*512);
    this.trace[bin]??=lap.currentLapSec;
    if(!lap.justFinishedLap)return;
    this.history.push({lap:lap.lastLapSec,invalid:lap.lastLapInvalid,times:lap.lastSectors});
    this.keep=!lap.lastLapInvalid && lap.lastLapSec<this.sessionBest;
    if(this.keep)this.sessionBest=lap.lastLapSec;
    if(!lap.lastLapInvalid){
      this.recorded={time:lap.bestLapSec,sectors:lap.bestSectors,trace:lap.isNewBest?this.trace:this.recorded?.trace};
      try {localStorage.setItem(key,JSON.stringify(this.recorded));}catch{/* Private browsing. */}
    }
    this.trace=[0];
  }
  draw(lap){
    const bin=Math.floor(lap.lastProgressT*512);
    const reference=this.recorded?.trace?.[bin];
    const delta=Number.isFinite(reference)?this.trace[bin]-reference:NaN;
    document.getElementById('lap-notice').textContent=lap.invalid?'本圈越界 · 成绩无效':'S'+lap.sector+'　'+
      (Number.isFinite(delta)?(delta>0?'+':'')+delta.toFixed(3)+' s':'自由计时');
    document.getElementById('splits').textContent=lap.sectors.map((s,i)=>'S'+(i+1)+' '+(s?s.toFixed(3):'—')).join('   ');
  }
  table(fmt){
    const best=this.recorded?.sectors;
    const ideal=best?.every(x=>x!=null)?fmt(best.reduce((a,b)=>a+b,0)):'—';
    document.getElementById('ideal').textContent='理论最佳　'+ideal;
    const table=document.getElementById('history');
    table.replaceChildren();
    this.history.forEach((row,i)=>{
      const tr=table.insertRow(0);
      for(const value of [i+1,...row.times.map(s=>s?.toFixed(3)??'—'),row.invalid?'无效':fmt(row.lap)])tr.insertCell().textContent=value;
    });
  }
}
