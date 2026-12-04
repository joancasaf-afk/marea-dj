/*
 * Unidad de efectos (FX) en serie: Eco → Delay → Reverb → Filtro.
 * Cada efecto tiene activación, "cantidad" y un parámetro sincronizado al BPM cuando procede.
 * Eco, delay y reverb dejan sonar la cola al desactivarse (como en mesas profesionales).
 */

const BEAT_OPTIONS = [
  { label: '1/4', beats: 0.25 },
  { label: '1/2', beats: 0.5 },
  { label: '3/4', beats: 0.75 },
  { label: '1', beats: 1 },
  { label: '2', beats: 2 },
];
const LFO_OPTIONS = [
  { label: '1/2', beats: 0.5 },
  { label: '1', beats: 1 },
  { label: '2', beats: 2 },
  { label: '4', beats: 4 },
  { label: '8', beats: 8 },
];
const SIZE_OPTIONS = [
  { label: 'S', secs: 1.0 },
  { label: 'M', secs: 2.2 },
  { label: 'L', secs: 3.8 },
  { label: 'XL', secs: 6.0 },
];

class BaseFx {
  constructor(ctx) {
    this.ctx = ctx;
    this.input = ctx.createGain();
    this.output = ctx.createGain();
    this.dry = ctx.createGain();
    this.input.connect(this.dry).connect(this.output);
    this.enabled = false;
    this.amount = 0.5;
    this.paramIndex = 0;
    this.bpm = 120;
  }
  ramp(p, v, tc = 0.02) {
    p.cancelScheduledValues(this.ctx.currentTime);
    p.setTargetAtTime(v, this.ctx.currentTime, tc);
  }
  setEnabled(on) { this.enabled = on; this.update(); }
  setAmount(a) { this.amount = a; this.update(); }
  setParam(i) { this.paramIndex = Math.max(0, Math.min(this.options.length - 1, Math.round(i))); this.update(); }
  setBpm(bpm) { if (bpm && isFinite(bpm) && Math.abs(bpm - this.bpm) > 0.01) { this.bpm = bpm; this.update(); } }
  get paramLabel() { return this.options[this.paramIndex].label; }
  update() {}
}

class EchoFx extends BaseFx {
  constructor(ctx) {
    super(ctx);
    this.name = 'Eco';
    this.tip = 'Eco con repeticiones que se oscurecen. La cola sigue sonando al apagarlo. Parámetro: tiempo en beats.';
    this.options = BEAT_OPTIONS;
    this.paramIndex = 3;
    this.send = ctx.createGain(); this.send.gain.value = 0;
    this.delay = ctx.createDelay(6);
    this.fb = ctx.createGain();
    this.fbLP = ctx.createBiquadFilter(); this.fbLP.type = 'lowpass'; this.fbLP.frequency.value = 2800;
    this.fbHP = ctx.createBiquadFilter(); this.fbHP.type = 'highpass'; this.fbHP.frequency.value = 280;
    this.wet = ctx.createGain(); this.wet.gain.value = 0;
    this.input.connect(this.send).connect(this.delay).connect(this.wet).connect(this.output);
    this.delay.connect(this.fbHP).connect(this.fbLP).connect(this.fb).connect(this.delay);
    this.update();
  }
  update() {
    const t = Math.min(5.9, this.options[this.paramIndex].beats * 60 / this.bpm);
    this.ramp(this.delay.delayTime, t, 0.05);
    this.ramp(this.send.gain, this.enabled ? 1 : 0, 0.01);
    this.ramp(this.wet.gain, 0.35 + 0.65 * this.amount);
    this.ramp(this.fb.gain, 0.25 + 0.55 * this.amount);
  }
}

class DelayFx extends BaseFx {
  constructor(ctx) {
    super(ctx);
    this.name = 'Delay';
    this.tip = 'Retardo estéreo ping-pong limpio, sincronizado al BPM. Parámetro: tiempo en beats.';
    this.options = BEAT_OPTIONS;
    this.paramIndex = 1;
    this.send = ctx.createGain(); this.send.gain.value = 0;
    this.send.channelCount = 1;
    this.send.channelCountMode = 'explicit';
    this.dL = ctx.createDelay(6);
    this.dR = ctx.createDelay(6);
    this.fb = ctx.createGain();
    this.merge = ctx.createChannelMerger(2);
    this.wet = ctx.createGain(); this.wet.gain.value = 0;
    this.input.connect(this.send).connect(this.dL);
    this.dL.connect(this.dR);
    this.dR.connect(this.fb).connect(this.dL);
    this.dL.connect(this.merge, 0, 0);
    this.dR.connect(this.merge, 0, 1);
    this.merge.connect(this.wet).connect(this.output);
    this.update();
  }
  update() {
    const t = Math.min(5.9, this.options[this.paramIndex].beats * 60 / this.bpm);
    this.ramp(this.dL.delayTime, t, 0.05);
    this.ramp(this.dR.delayTime, t, 0.05);
    this.ramp(this.send.gain, this.enabled ? 1 : 0, 0.01);
    this.ramp(this.wet.gain, 0.3 + 0.6 * this.amount);
    this.ramp(this.fb.gain, 0.2 + 0.5 * this.amount);
  }
}

class ReverbFx extends BaseFx {
  constructor(ctx) {
    super(ctx);
    this.name = 'Reverb';
    this.tip = 'Reverberación de sala generada por la app. Parámetro: tamaño de la sala.';
    this.options = SIZE_OPTIONS;
    this.paramIndex = 1;
    this.send = ctx.createGain(); this.send.gain.value = 0;
    this.pre = ctx.createBiquadFilter(); this.pre.type = 'highpass'; this.pre.frequency.value = 220;
    this.conv = ctx.createConvolver();
    this.wet = ctx.createGain(); this.wet.gain.value = 0;
    this.input.connect(this.send).connect(this.pre).connect(this.conv).connect(this.wet).connect(this.output);
    this._irSize = -1;
    this.update();
  }
  _buildIR(secs) {
    const sr = this.ctx.sampleRate;
    const len = Math.floor(sr * secs);
    const ir = this.ctx.createBuffer(2, len, sr);
    for (let c = 0; c < 2; c++) {
      const d = ir.getChannelData(c);
      let lp = 0;
      for (let i = 0; i < len; i++) {
        const t = i / len;
        const n = Math.random() * 2 - 1;
        lp += (n - lp) * (0.6 - 0.45 * t); // se oscurece con el tiempo
        d[i] = lp * Math.pow(1 - t, 3.2) * (i < sr * 0.012 ? i / (sr * 0.012) : 1);
      }
    }
    this.conv.buffer = ir;
  }
  update() {
    if (this._irSize !== this.paramIndex) {
      this._irSize = this.paramIndex;
      this._buildIR(this.options[this.paramIndex].secs);
    }
    this.ramp(this.send.gain, this.enabled ? 1 : 0, 0.01);
    this.ramp(this.wet.gain, 1.6 * this.amount);
  }
}

class AutoFilterFx extends BaseFx {
  constructor(ctx) {
    super(ctx);
    this.name = 'Filtro';
    this.tip = 'Filtro resonante que barre solo al ritmo de la música. Parámetro: duración del barrido en beats.';
    this.options = LFO_OPTIONS;
    this.paramIndex = 2;
    this.filt = ctx.createBiquadFilter();
    this.filt.type = 'lowpass';
    this.filt.frequency.value = 1100;
    this.filt.Q.value = 7;
    this.lfo = ctx.createOscillator();
    this.lfo.type = 'sine';
    this.depth = ctx.createGain();
    this.depth.gain.value = 950;
    this.lfo.connect(this.depth).connect(this.filt.frequency);
    this.lfo.start();
    this.wet = ctx.createGain(); this.wet.gain.value = 0;
    this.input.connect(this.filt).connect(this.wet).connect(this.output);
    this.update();
  }
  update() {
    this.ramp(this.lfo.frequency, this.bpm / 60 / this.options[this.paramIndex].beats, 0.05);
    const a = this.enabled ? this.amount : 0;
    this.ramp(this.wet.gain, a);
    this.ramp(this.dry.gain, 1 - a);
  }
}

export class FxRack {
  constructor(ctx) {
    this.ctx = ctx;
    this.input = ctx.createGain();
    this.output = ctx.createGain();
    this.effects = {
      echo: new EchoFx(ctx),
      delay: new DelayFx(ctx),
      reverb: new ReverbFx(ctx),
      filter: new AutoFilterFx(ctx),
    };
    let prev = this.input;
    for (const fx of Object.values(this.effects)) { prev.connect(fx.input); prev = fx.output; }
    prev.connect(this.output);
  }
  setBpm(bpm) { for (const fx of Object.values(this.effects)) fx.setBpm(bpm); }
}
