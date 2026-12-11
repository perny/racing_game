// Lightweight WebAudio synthesizer for engine RPM, countdown tones, and guardrail impacts

export class RaceAudioEngine {
  constructor() {
    this.ctx = null;
    this.engineOsc = null;
    this.subOsc = null;
    this.engineGain = null;
    this.filter = null;
    this.muted = false;
    this.started = false;
  }

  ensureContext() {
    if (this.muted) return false;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return false;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    if (!this.started && this.ctx) {
      this.startEngineLoop();
    }
    return Boolean(this.ctx && this.ctx.state === 'running');
  }

  startEngineLoop() {
    if (!this.ctx || this.started) return;
    this.started = true;

    this.engineOsc = this.ctx.createOscillator();
    this.engineOsc.type = 'sawtooth';
    this.engineOsc.frequency.value = 58;

    this.subOsc = this.ctx.createOscillator();
    this.subOsc.type = 'triangle';
    this.subOsc.frequency.value = 29;

    this.filter = this.ctx.createBiquadFilter();
    this.filter.type = 'lowpass';
    this.filter.frequency.value = 260;

    this.engineGain = this.ctx.createGain();
    this.engineGain.gain.value = 0.0;

    this.engineOsc.connect(this.filter);
    this.subOsc.connect(this.filter);
    this.filter.connect(this.engineGain);
    this.engineGain.connect(this.ctx.destination);

    this.engineOsc.start();
    this.subOsc.start();
  }

  updateEngine(speedMs, throttle, active) {
    if (!this.started || !this.ctx || !this.engineGain) return;
    const now = this.ctx.currentTime;
    if (this.muted || !active) {
      this.engineGain.gain.setTargetAtTime(0.0, now, 0.08);
      return;
    }

    const absSpeed = Math.abs(speedMs);
    // Simulate 5-speed gearbox RPM sawtooth feel
    const normalized = Math.min(1, absSpeed / 58);
    const gearSaw = (normalized * 4.2) % 1;
    const baseFreq = 52 + normalized * 105 + gearSaw * 48 + (throttle > 0 ? 14 : 0);

    this.engineOsc.frequency.setTargetAtTime(baseFreq, now, 0.05);
    this.subOsc.frequency.setTargetAtTime(baseFreq * 0.5, now, 0.05);
    this.filter.frequency.setTargetAtTime(240 + baseFreq * 4.5 + (throttle > 0 ? 180 : 0), now, 0.06);

    const targetGain = 0.045 + Math.min(0.075, absSpeed * 0.0012) + (throttle > 0 ? 0.025 : 0);
    this.engineGain.gain.setTargetAtTime(targetGain, now, 0.06);
  }

  playTone(freq, durationSec = 0.16, gainLevel = 0.12, type = 'sine') {
    if (this.muted || !this.ensureContext()) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(gainLevel, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + durationSec);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + durationSec);
  }

  playCountdownBeep(isGo) {
    this.playTone(isGo ? 880 : 440, isGo ? 0.34 : 0.15, 0.14, 'triangle');
  }

  playWallThud(intensity = 0.6) {
    this.playTone(92 + intensity * 40, 0.14, Math.min(0.22, 0.08 + intensity * 0.14), 'square');
  }

  playLapChime(isBest) {
    this.playTone(660, 0.14, 0.12, 'triangle');
    setTimeout(() => this.playTone(isBest ? 990 : 880, 0.24, 0.14, 'triangle'), 110);
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.muted && this.engineGain && this.ctx) {
      this.engineGain.gain.setTargetAtTime(0.0, this.ctx.currentTime, 0.04);
    } else if (!this.muted) {
      this.ensureContext();
    }
    return this.muted;
  }
}
