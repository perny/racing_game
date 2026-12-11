export class RaceSession {
  mode = 'pairing';
  source = null;
  startAt = 0;
  lastControl = -Infinity;
  controls = {steer:0,throttle:0,brake:0};
  pair(now) { this.source='controller'; this.mode='countdown'; this.startAt=now+3000; this.lastControl=-Infinity; }
  keyboard(now) { this.source='keyboard'; this.mode='countdown'; this.startAt=now+3000; }
  disconnect() { this.mode='pairing'; this.source=null; this.controls={steer:0,throttle:0,brake:0}; }
  tick(now) { if(this.mode==='countdown' && now>=this.startAt) this.mode='racing'; }
  control(frame,now) { this.controls={steer:frame.steer,throttle:frame.throttle,brake:frame.brake}; this.lastControl=now; }
  safeStop(now) { return this.mode!=='racing' || (this.source==='controller' && now-this.lastControl>350); }
  input(now) { return this.safeStop(now) ? {steer:0,throttle:0,brake:1} : this.controls; }
}
