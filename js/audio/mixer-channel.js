/*
 * Canal del mezclador:
 * deck → autoGain → trim → EQ graves/medios/agudos → filtro (LP/HP) → [inserción FX]
 *      → (medidor pre-fader, envío CUE) → fader → crossfader → bus master
 */
import { dbToGain } from '../core/utils.js';

export class InsertPoint {
  constructor(ctx) {
    this.pre = ctx.createGain();
    this.post = ctx.createGain();
    this.unit = null;
    this.pre.connect(this.post);
  }
  setUnit(unit) {
    if (unit === this.unit) return;
    try { this.pre.disconnect(); } catch {}
    if (this.unit) { try { this.unit.output.disconnect(this.post); } catch {} }
    this.unit = unit;
    if (unit) {
      this.pre.connect(unit.input);
      unit.output.connect(this.post);
    } else {
      this.pre.connect(this.post);
    }
  }
}

export class StereoMeter {
  constructor(ctx, source) {
    this.split = ctx.createChannelSplitter(2);
    this.aL = ctx.createAnalyser();
    this.aR = ctx.createAnalyser();
    this.aL.fftSize = this.aR.fftSize = 1024;
    source.connect(this.split);
    this.split.connect(this.aL, 0);
    this.split.connect(this.aR, 1);
    this.buf = new Float32Array(1024);
    this.peakL = 0; this.peakR = 0;
    this.clipUntil = 0;
  }
  _peak(an) {
    an.getFloatTimeDomainData(this.buf);
    let m = 0;
    for (let i = 0; i < this.buf.length; i++) { const v = Math.abs(this.buf[i]); if (v > m) m = v; }
    return m;
  }
  /** Devuelve {l, r, clip} con caída suave. */
  read(now) {
    const l = this._peak(this.aL), r = this._peak(this.aR);
    this.peakL = Math.max(l, this.peakL * 0.86);
    this.peakR = Math.max(r, this.peakR * 0.86);
    if (l >= 0.995 || r >= 0.995) this.clipUntil = now + 1500;
    return { l: this.peakL, r: this.peakR, clip: now < this.clipUntil };
  }
}

export class MixerChannel {
  constructor(ctx, { masterBus, cueBus }) {
    this.ctx = ctx;
    this.input = ctx.createGain();
    this.autoGain = ctx.createGain();
    this.trim = ctx.createGain();
    this.low = ctx.createBiquadFilter();
    this.low.type = 'lowshelf';
    this.low.frequency.value = 200;
    this.mid = ctx.createBiquadFilter();
    this.mid.type = 'peaking';
    this.mid.frequency.value = 1000;
    this.mid.Q.value = 0.7;
    this.high = ctx.createBiquadFilter();
    this.high.type = 'highshelf';
    this.high.frequency.value = 3500;
    this.lp = ctx.createBiquadFilter();
    this.lp.type = 'lowpass';
    this.lp.frequency.value = ctx.sampleRate / 2 - 100;
    this.lp.Q.value = 0.9;
    this.hp = ctx.createBiquadFilter();
    this.hp.type = 'highpass';
    this.hp.frequency.value = 10;
    this.hp.Q.value = 0.9;
    this.insert = new InsertPoint(ctx);
    this.fader = ctx.createGain();
    this.xf = ctx.createGain();
    this.cueSend = ctx.createGain();
    this.cueSend.gain.value = 0;

    this.input.connect(this.autoGain).connect(this.trim).connect(this.low).connect(this.mid)
      .connect(this.high).connect(this.lp).connect(this.hp).connect(this.insert.pre);
    this.insert.post.connect(this.fader).connect(this.xf).connect(masterBus);
    this.insert.post.connect(this.cueSend).connect(cueBus);
    this.meter = new StereoMeter(ctx, this.insert.post);
  }

  _ramp(param, v, tc = 0.015) {
    param.cancelScheduledValues(this.ctx.currentTime);
    param.setTargetAtTime(v, this.ctx.currentTime, tc);
  }

  setTrimDb(db) { this._ramp(this.trim.gain, dbToGain(db)); }
  setAutoGainDb(db) { this._ramp(this.autoGain.gain, dbToGain(db), 0.05); }

  /** v en [-1, 1]: negativo atenúa hasta corte total, positivo realza hasta +6 dB. */
  setEq(band, v) {
    let db;
    if (v <= -0.98) db = -60;
    else if (v < 0) db = v * 26;
    else db = v * 6;
    const node = band === 'low' ? this.low : band === 'mid' ? this.mid : this.high;
    this._ramp(node.gain, db);
  }

  /** v en [-1, 1]: izquierda = paso bajo, derecha = paso alto, centro = sin filtro. */
  setFilter(v) {
    const nyq = this.ctx.sampleRate / 2 - 100;
    if (v < -0.02) {
      const t = (Math.abs(v) - 0.02) / 0.98;
      this._ramp(this.lp.frequency, Math.min(nyq, 20000 * Math.pow(70 / 20000, t)));
      this._ramp(this.hp.frequency, 10);
    } else if (v > 0.02) {
      const t = (v - 0.02) / 0.98;
      this._ramp(this.hp.frequency, 20 * Math.pow(9000 / 20, t));
      this._ramp(this.lp.frequency, nyq);
    } else {
      this._ramp(this.lp.frequency, nyq);
      this._ramp(this.hp.frequency, 10);
    }
  }

  setFader(v) { this._ramp(this.fader.gain, v <= 0 ? 0 : Math.pow(v, 1.6), 0.01); }
  setXfGain(g) { this._ramp(this.xf.gain, g, 0.006); }
  setCue(on) { this._ramp(this.cueSend.gain, on ? 1 : 0, 0.01); }
}
