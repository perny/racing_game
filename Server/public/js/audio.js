// Lightweight WebAudio synthesizer for engine RPM, countdown tones, and guardrail impacts

export class RaceAudioEngine {
  constructor() {
    this.ctx = null;
    this.engines = [];
    this.duel = false;
    this.muted = false;
  }

  ensureContext() {
    if (this.muted) return false;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return false;
      this.ctx = new AudioCtx();
      this.master = this.ctx.createGain();
      this.master.connect(this.ctx.destination);
      this.engines.push(this.createEngine());
      this.setDuel(this.duel);
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return Boolean(this.ctx && this.ctx.state === 'running');
  }

  createEngine() {
    const ctx = this.ctx;
    const main = ctx.createOscillator();
    const sub = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    const output = ctx.createStereoPanner?.() ?? ctx.createGain();
    main.type = 'sawtooth';
    sub.type = 'triangle';
    filter.type = 'lowpass';
    gain.gain.value = 0;
    main.connect(filter);
    sub.connect(filter);
    filter.connect(gain);
    gain.connect(output);
    output.connect(this.master);
    main.start();
    sub.start();
    return { main, sub, filter, gain, output };
  }

  setDuel(enabled) {
    this.duel = enabled;
    if (!this.ctx) return;
    if (enabled && !this.engines[1]) this.engines.push(this.createEngine());
    this.engines.forEach(({gain, output}, index) => {
      gain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.03);
      output.pan?.setTargetAtTime(enabled ? (index ? 0.72 : -0.72) : 0, this.ctx.currentTime, 0.03);
    });
  }

  updateEngine({ speedRatio, rpmRatio }, throttle, active, index = 0) {
    if (this.ctx?.state !== 'running' || !this.engines[index]) return;
    const {main, sub, filter, gain} = this.engines[index];
    const now = this.ctx.currentTime;
    if (this.muted || !active) {
      gain.gain.setTargetAtTime(0, now, 0.05);
      return;
    }

    // Offset the second engine so both are audible even at identical speeds.
    const baseFreq = (52 + speedRatio * 105 + rpmRatio * 48 + (throttle > 0 ? 14 : 0)) * (index ? 1.12 : 1);

    main.frequency.setTargetAtTime(baseFreq, now, 0.05);
    sub.frequency.setTargetAtTime(baseFreq * 0.5, now, 0.05);
    filter.frequency.setTargetAtTime(240 + baseFreq * 4.5 + (throttle > 0 ? 180 : 0), now, 0.06);

    const targetGain = 0.045 + speedRatio * 0.075 + (throttle > 0 ? 0.025 : 0);
    gain.gain.setTargetAtTime(targetGain * (this.duel ? 0.7 : 1), now, 0.06);
  }

  playTone(freq, durationSec = 0.16, gainLevel = 0.12, type = 'sine', index) {
    if (this.muted || !this.ensureContext()) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(gainLevel, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + durationSec);
    osc.connect(gain);
    gain.connect(this.engines[index]?.output ?? this.master);
    osc.start(now);
    osc.stop(now + durationSec);
  }

  playCountdownBeep(isGo) {
    this.playTone(isGo ? 880 : 440, isGo ? 0.34 : 0.15, 0.14, 'triangle');
  }

  playWallThud(intensity = 0.6, index) {
    this.playTone(92 + intensity * 40, 0.14, Math.min(0.22, 0.08 + intensity * 0.14), 'square', index);
  }

  playLapChime(isBest) {
    this.playTone(660, 0.14, 0.12, 'triangle');
    setTimeout(() => this.playTone(isBest ? 990 : 880, 0.24, 0.14, 'triangle'), 110);
  }

  toggleMute() {
    this.muted = !this.muted;
    if (!this.muted) this.ensureContext();
    if (this.ctx) this.master.gain.setTargetAtTime(this.muted ? 0 : 1, this.ctx.currentTime, 0.01);
    return this.muted;
  }
}
