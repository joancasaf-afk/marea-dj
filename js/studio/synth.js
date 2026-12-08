/*
 * MAREA Estudio · motor de síntesis y secuenciador (JavaScript puro).
 * Lo usan dos sitios con el mismo código:
 *  - studio-processor.js (AudioWorklet) para escuchar en directo,
 *  - export-worker.js (Web Worker) para exportar la canción a WAV.
 * Sin muestras externas: todos los sonidos se sintetizan aquí.
 */

export const STEPS = 16; // pasos por compás (semicorcheas)
export const BASIC_LANES = ['kick', 'snare', 'clap', 'hat', 'open', 'perc'];
export const LATIN_LANES = ['rim', 'timbal', 'timbalLo', 'guiro', 'shaker', 'clave', 'cowbell', 'bongo', 'conga', 'tom', 'snap', 'crash'];
export const LANES = [...BASIC_LANES, ...LATIN_LANES];
export const FX_LANES = ['fx_horn', 'fx_siren', 'fx_ey', 'fx_riser', 'fx_impact', 'fx_down', 'fx_reverse', 'fx_subdrop', 'fx_laser', 'fx_rewind', 'fx_scratch', 'fx_whoosh'];
export const LANE_NAMES = {
  kick: 'Bombo', snare: 'Caja', clap: 'Palmas', hat: 'Charles', open: 'Charles abierto', perc: 'Percusión',
  rim: 'Aro (rim)', timbal: 'Timbal agudo', timbalLo: 'Timbal grave', guiro: 'Güiro', shaker: 'Shaker / maracas', clave: 'Clave',
  cowbell: 'Cencerro', bongo: 'Bongó', conga: 'Conga', tom: 'Tom', snap: 'Chasquido', crash: 'Platillo',
  fx_horn: 'Bocina 📯', fx_siren: 'Sirena', fx_ey: '¡Ey! (voz)', fx_riser: 'Subida', fx_impact: 'Impacto', fx_down: 'Bajada',
  fx_reverse: 'Platillo al revés', fx_subdrop: 'Caída de sub', fx_laser: 'Láser', fx_rewind: 'Rebobinado', fx_scratch: 'Scratch', fx_whoosh: 'Barrido',
};

const TAU = Math.PI * 2;
export const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
export const cutoffHz = (c) => 60 * Math.pow(250, Math.max(0, Math.min(1, c)));

const KITS = {
  house: { kick: [165, 50, 0.032, 0.3, 0.3, 1.3], snare: [190, 0.11, 0.17, 2600], hat: 0.045, open: 0.28, perc: 'conga' },
  '808': { kick: [125, 44, 0.055, 0.55, 0.12, 1.7], snare: [230, 0.12, 0.12, 3200], hat: 0.05, open: 0.32, perc: 'rim' },
  techno: { kick: [210, 47, 0.02, 0.36, 0.4, 2.4], snare: [200, 0.08, 0.13, 3000], hat: 0.035, open: 0.22, perc: 'rim' },
  acoustic: { kick: [115, 54, 0.028, 0.24, 0.5, 1.1], snare: [185, 0.1, 0.2, 2200], hat: 0.04, open: 0.26, perc: 'rim' },
};
export const KIT_NAMES = { house: 'House (909)', '808': 'Urbano (808)', techno: 'Techno', acoustic: 'Acústico / Hip hop' };
const LANE_GAIN = {
  kick: 1, snare: 0.62, clap: 0.6, hat: 0.3, open: 0.26, perc: 0.42,
  rim: 0.45, timbal: 0.42, timbalLo: 0.45, guiro: 0.32, shaker: 0.28, clave: 0.4, cowbell: 0.18, bongo: 0.5, conga: 0.5, tom: 0.6, snap: 0.5, crash: 0.3,
  fx_horn: 0.45, fx_siren: 0.13, fx_ey: 0.35, fx_riser: 0.35, fx_impact: 0.9, fx_down: 0.35, fx_reverse: 0.35, fx_subdrop: 0.8, fx_laser: 0.3, fx_rewind: 0.4, fx_scratch: 0.45, fx_whoosh: 0.35,
};
const LANE_PAN = { kick: 0, snare: 0, clap: 0.05, hat: 0.22, open: 0.28, perc: -0.3, rim: -0.2, timbal: 0.35, timbalLo: -0.3, guiro: 0.4, shaker: -0.35, clave: 0.25, cowbell: -0.15, bongo: 0.3, conga: -0.25, tom: 0.1, snap: 0.05, crash: -0.1 };
const LANE_LEN = {
  snare: 0.9, clap: 0.8, hat: 0.4, open: 1.6, perc: 0.9, rim: 0.3, timbal: 1.2, timbalLo: 1.2, guiro: 0.4, shaker: 0.3, clave: 0.3, cowbell: 0.9, bongo: 0.6, conga: 0.9, tom: 1.2, snap: 0.3, crash: 3,
  fx_horn: 2.2, fx_siren: 2.6, fx_ey: 0.6, fx_riser: 4.2, fx_impact: 3, fx_down: 3, fx_reverse: 2.1, fx_subdrop: 2, fx_laser: 0.5, fx_rewind: 1.3, fx_scratch: 0.6, fx_whoosh: 1.3,
};

export const WAVES = {
  saw: 'Sierra', square: 'Cuadrada', sine: 'Senoidal', '808': 'Bajo 808', pluck: 'Pluck', pad: 'Pad ancho',
  keys: 'Piano eléctrico', bell: 'Campana', acid: 'Ácido',
  supersaw: 'Supersaw (lead reguetón)', guitar: 'Guitarra', brass: 'Metales', organ: 'Órgano', strings: 'Cuerdas',
  marimba: 'Marimba', flute: 'Flauta', vox: 'Voz cortada', reese: 'Bajo reese', piano: 'Piano',
};

class SVF {
  constructor() { this.ic1 = 0; this.ic2 = 0; this.a1 = 1; this.a2 = 0; this.a3 = 0; this.k = 1; this.band = 0; }
  set(fc, q, sr) {
    fc = Math.max(20, Math.min(fc, sr * 0.45));
    const g = Math.tan(Math.PI * fc / sr);
    this.k = 1 / Math.max(0.3, q);
    this.a1 = 1 / (1 + g * (g + this.k));
    this.a2 = g * this.a1;
    this.a3 = g * this.a2;
  }
  lp(x) {
    const v3 = x - this.ic2;
    const v1 = this.a1 * this.ic1 + this.a2 * v3;
    const v2 = this.ic2 + this.a2 * this.ic1 + this.a3 * v3;
    this.ic1 = 2 * v1 - this.ic1;
    this.ic2 = 2 * v2 - this.ic2;
    this.band = v1;
    return v2;
  }
  hp(x) { const lo = this.lp(x); return x - this.k * this.band - lo; }
  bp(x) { this.lp(x); return this.band; }
}

function blep(t, dt) {
  if (t < dt) { t /= dt; return t + t - t * t - 1; }
  if (t > 1 - dt) { t = (t - 1) / dt; return t * t + t + t + 1; }
  return 0;
}

class DrumVoice {
  constructor(lane, vel, kitName, sr, seed, trackId) {
    this.lane = lane; this.vel = vel; this.sr = sr; this.trackId = trackId;
    this.kit = KITS[kitName] || KITS.house;
    this.t = 0; this.ph = 0; this.done = false; this.n = (seed * 2654435761) >>> 0 || 1;
    this.f = new SVF(); this.f2 = new SVF(); this.f3 = new SVF();
    this.gain = (LANE_GAIN[lane] ?? 0.4) * vel;
    this.pan = LANE_PAN[lane] ?? 0;
    this.ph2 = 0; this.ph3 = 0; this.ph4 = 0; this.cnt = 0;
    const k = this.kit;
    if (lane === 'snare') this.f.set(k.snare[3], 0.8, sr);
    if (lane === 'clap') this.f.set(1250, 1.4, sr);
    if (lane === 'hat' || lane === 'open') { this.f.set(7200, 0.7, sr); this.f2.set(10500, 1.2, sr); }
    if (lane === 'perc' || lane === 'rim') this.f.set(3200, 1.5, sr);
    if (lane === 'timbal' || lane === 'timbalLo') this.f.set(4500, 1, sr);
    if (lane === 'guiro') this.f.set(3800, 2.5, sr);
    if (lane === 'shaker') this.f.set(6500, 0.8, sr);
    if (lane === 'cowbell') this.f.set(900, 2.2, sr);
    if (lane === 'snap') this.f.set(2200, 1.3, sr);
    if (lane === 'crash') { this.f.set(5000, 0.7, sr); this.f2.set(9000, 1, sr); }
    if (lane === 'fx_horn') this.f.set(1400, 1.2, sr);
    if (lane === 'fx_ey') { this.f.set(600, 6, sr); this.f2.set(1900, 8, sr); }
    if (lane === 'fx_scratch') this.f.set(1500, 3, sr);
    if (lane === 'fx_reverse') this.f.set(5500, 0.7, sr);
    this.max = sr * (lane === 'kick' ? k.kick[3] * 7 : (LANE_LEN[lane] ?? 1));
  }
  noise() { let x = this.n; x ^= x << 13; x ^= x >>> 17; x ^= x << 5; this.n = x >>> 0; return this.n / 2147483648 - 1; }
  next() {
    const tt = this.t / this.sr;
    let o = 0;
    const k = this.kit;
    switch (this.lane) {
      case 'kick': {
        const [f0, f1, pd, ad, click, drive] = k.kick;
        const f = f1 + (f0 - f1) * Math.exp(-tt / pd);
        this.ph += f / this.sr;
        const s = Math.sin(TAU * this.ph) * Math.exp(-tt / ad);
        o = Math.tanh(s * drive) / Math.tanh(drive) + this.noise() * click * Math.exp(-tt / 0.0025);
        break;
      }
      case 'snare': {
        const [tone, td, nd] = k.snare;
        this.ph += tone * (1 + 0.4 * Math.exp(-tt / 0.012)) / this.sr;
        o = Math.sin(TAU * this.ph) * Math.exp(-tt / td) * 0.7 + this.f.bp(this.noise()) * 1.6 * Math.exp(-tt / nd);
        break;
      }
      case 'clap': {
        const env = tt < 0.03 ? Math.exp(-(tt % 0.0105) / 0.0022) : 0.85 * Math.exp(-(tt - 0.03) / 0.11);
        o = this.f.bp(this.noise()) * env * 2.4;
        break;
      }
      case 'hat': case 'open': {
        const d = this.lane === 'hat' ? k.hat : k.open;
        const nz = this.noise();
        o = (this.f.hp(nz) * 0.7 + this.f2.bp(nz) * 0.8) * Math.exp(-tt / d);
        break;
      }
      case 'perc': {
        if (k.perc === 'conga') {
          this.ph += 330 * (1 + 0.25 * Math.exp(-tt / 0.01)) / this.sr;
          o = Math.sin(TAU * this.ph) * Math.exp(-tt / 0.17);
        } else {
          this.ph += 1750 / this.sr;
          o = Math.sin(TAU * this.ph) * Math.exp(-tt / 0.018) * 0.8 + this.f.bp(this.noise()) * Math.exp(-tt / 0.012) * 1.4;
        }
        break;
      }
      case 'rim':
        this.ph += 1750 / this.sr;
        o = Math.sin(TAU * this.ph) * Math.exp(-tt / 0.018) * 0.8 + this.f.bp(this.noise()) * Math.exp(-tt / 0.012) * 1.4;
        break;
      case 'timbal': case 'timbalLo': {
        // timbal: parche metálico brillante con armónicos inarmónicos
        const f0 = this.lane === 'timbal' ? 560 : 400;
        this.ph += f0 * (1 + 0.08 * Math.exp(-tt / 0.01)) / this.sr;
        this.ph2 += f0 * 2.31 / this.sr;
        this.ph3 += f0 * 3.7 / this.sr;
        o = Math.sin(TAU * this.ph) * Math.exp(-tt / 0.22) + 0.45 * Math.sin(TAU * this.ph2) * Math.exp(-tt / 0.12)
          + 0.25 * Math.sin(TAU * this.ph3) * Math.exp(-tt / 0.07) + this.f.bp(this.noise()) * Math.exp(-tt / 0.008) * 1.5;
        break;
      }
      case 'guiro': {
        // raspado: ruido filtrado modulado por las estrías (≈45 Hz), en dos tiempos
        const env = tt < 0.13 ? Math.min(1, tt / 0.01) * (1 - tt / 0.16) : tt < 0.17 ? 0 : Math.max(0, 1 - (tt - 0.17) / 0.06);
        const rid = 0.5 + 0.5 * Math.sin(TAU * 46 * tt);
        o = this.f.bp(this.noise()) * env * rid * 2.2;
        break;
      }
      case 'shaker': {
        const env = Math.min(1, tt / 0.012) * Math.exp(-tt / 0.06);
        o = this.f.hp(this.noise()) * env * 1.2;
        break;
      }
      case 'clave':
        this.ph += 2500 / this.sr;
        o = Math.sin(TAU * this.ph) * Math.exp(-tt / 0.03);
        break;
      case 'cowbell': {
        this.ph += 540 / this.sr; this.ph2 += 800 / this.sr;
        const sq = (this.ph % 1 < 0.5 ? 1 : -1) + (this.ph2 % 1 < 0.5 ? 1 : -1);
        o = this.f.bp(sq) * (tt < 0.02 ? 1 : 0.6 * Math.exp(-(tt - 0.02) / 0.2) + 0.4 * Math.exp(-(tt - 0.02) / 0.03)) * 1.8;
        break;
      }
      case 'bongo':
        this.ph += 420 * (1 + 0.15 * Math.exp(-tt / 0.008)) / this.sr;
        o = Math.sin(TAU * this.ph) * Math.exp(-tt / 0.09);
        break;
      case 'conga':
        this.ph += 300 * (1 + 0.25 * Math.exp(-tt / 0.01)) / this.sr;
        o = Math.sin(TAU * this.ph) * Math.exp(-tt / 0.18);
        break;
      case 'tom':
        this.ph += (105 + 45 * Math.exp(-tt / 0.06)) / this.sr;
        o = Math.sin(TAU * this.ph) * Math.exp(-tt / 0.26) + this.noise() * Math.exp(-tt / 0.004) * 0.3;
        break;
      case 'snap': {
        const env = tt < 0.012 ? Math.exp(-(tt % 0.006) / 0.0015) : Math.exp(-(tt - 0.012) / 0.03);
        o = this.f.bp(this.noise()) * env * 2.5;
        break;
      }
      case 'crash': {
        const nz = this.noise();
        o = (this.f.hp(nz) * 0.6 + this.f2.bp(nz) * 0.6) * Math.exp(-tt / 0.7);
        break;
      }
      // ---------- efectos de DJ ----------
      case 'fx_horn': {
        // bocina: acorde de sierras con tres golpes cortos y uno largo
        const segs = [[0, 0.11], [0.16, 0.27], [0.32, 0.43], [0.48, 1.9]];
        let env = 0;
        for (const [a, b] of segs) if (tt >= a && tt < b) env = Math.min(1, (tt - a) / 0.006) * Math.min(1, (b - tt) / 0.03);
        const bend = 1 - 0.04 * Math.exp(-((tt - 0.48 > 0 ? tt - 0.48 : tt)) / 0.05);
        this.ph += 370 * bend / this.sr; this.ph2 += 466 * bend / this.sr; this.ph3 += 554 * bend / this.sr;
        const saw = (p) => 2 * (p % 1) - 1;
        o = Math.tanh(this.f.lp(saw(this.ph) + saw(this.ph2) + 0.8 * saw(this.ph3)) * 1.6) * env;
        break;
      }
      case 'fx_siren': {
        const f = 750 + 450 * Math.sin(TAU * 1.6 * tt - Math.PI / 2);
        this.ph += f / this.sr;
        o = Math.tanh(Math.sin(TAU * this.ph) * 2) * Math.min(1, tt / 0.05) * Math.min(1, (2.5 - tt) / 0.3);
        break;
      }
      case 'fx_ey': {
        // voz sintética «¡ey!»: pulsos glotales con formantes que van de /e/ a /i/
        const f0 = 210 - 30 * tt;
        this.ph += f0 / this.sr;
        const pulse = (this.ph % 1) < 0.08 ? 1 : 0;
        if ((this.cnt++ & 31) === 0) { this.f.set(560 - 250 * Math.min(1, tt / 0.3), 7, this.sr); this.f2.set(1800 + 500 * Math.min(1, tt / 0.3), 9, this.sr); }
        const env = Math.min(1, tt / 0.015) * Math.max(0, 1 - tt / 0.42);
        o = (this.f.bp(pulse) * 3 + this.f2.bp(pulse) * 2 + this.noise() * 0.05) * env * 2;
        break;
      }
      case 'fx_riser': {
        const d = 4, x = Math.min(1, tt / d);
        if ((this.cnt++ & 31) === 0) this.f.set(300 + 9000 * x * x, 2.5, this.sr);
        this.ph += (200 + 900 * x * x) / this.sr;
        o = (this.f.bp(this.noise()) * 1.4 + 0.3 * (2 * (this.ph % 1) - 1)) * x * x * (tt < d ? 1 : 0);
        break;
      }
      case 'fx_impact': {
        this.ph += (35 + 70 * Math.exp(-tt / 0.08)) / this.sr;
        if ((this.cnt++ & 31) === 0) this.f.set(4000 * Math.exp(-tt / 0.5) + 200, 0.7, this.sr);
        o = Math.tanh(Math.sin(TAU * this.ph) * 2.5) * Math.exp(-tt / 0.9) + this.f.lp(this.noise()) * Math.exp(-tt / 0.6) * 0.6;
        break;
      }
      case 'fx_down': {
        const x = Math.min(1, tt / 2.6);
        if ((this.cnt++ & 31) === 0) this.f.set(9000 * (1 - x) * (1 - x) + 150, 2, this.sr);
        o = this.f.bp(this.noise()) * 1.4 * (1 - x);
        break;
      }
      case 'fx_reverse': {
        const d = 2, x = Math.min(1, tt / d);
        o = this.f.hp(this.noise()) * Math.pow(x, 3) * (tt < d ? 1 : 0) * 1.2;
        break;
      }
      case 'fx_subdrop':
        this.ph += (28 + 70 * Math.exp(-tt / 0.35)) / this.sr;
        o = Math.tanh(Math.sin(TAU * this.ph) * 1.5) * Math.min(1, tt / 0.01) * Math.exp(-tt / 0.8);
        break;
      case 'fx_laser':
        this.ph += (120 + 2600 * Math.exp(-tt / 0.06)) / this.sr;
        o = ((this.ph % 1) < 0.5 ? 1 : -1) * Math.exp(-tt / 0.15) * 0.7;
        break;
      case 'fx_rewind': {
        // rebobinado: el sonido acelera hacia atrás y se frena
        const sp = Math.sin(Math.PI * Math.min(1, tt / 1.2));
        this.ph += (80 + 900 * sp) / this.sr;
        this.ph2 += 23 * sp / this.sr;
        o = (2 * (this.ph % 1) - 1) * (0.5 + 0.5 * Math.sin(TAU * this.ph2 * 3)) * sp * 0.6 + this.noise() * sp * 0.15;
        break;
      }
      case 'fx_scratch': {
        const w = Math.sin(TAU * 4.5 * tt);
        if ((this.cnt++ & 15) === 0) this.f.set(800 + 1800 * Math.abs(w), 3, this.sr);
        o = this.f.bp(this.noise()) * Math.abs(w) * 2.5 * Math.max(0, 1 - tt / 0.55);
        break;
      }
      case 'fx_whoosh': {
        const x = tt / 1.2;
        if ((this.cnt++ & 31) === 0) this.f.set(400 + 5000 * Math.sin(Math.PI * Math.min(1, x)), 1.5, this.sr);
        o = this.f.bp(this.noise()) * Math.sin(Math.PI * Math.min(1, x)) * 1.3;
        break;
      }
    }
    this.t++;
    if (this.t > this.max) this.done = true;
    return o * this.gain;
  }
  choke() { this.max = Math.min(this.max, this.t + this.sr * 0.01); this.gain *= 0.5; }
}

class SynthVoice {
  constructor(note, gate, vel, prm, sr, trackId, fromFreq) {
    this.sr = sr; this.trackId = trackId; this.note = note;
    this.p = prm; this.vel = vel;
    this.freq = mtof(note);
    this.cur = fromFreq && prm.glide > 0 ? fromFreq : this.freq;
    this.glideK = prm.glide > 0 ? 1 - Math.exp(-1 / (sr * prm.glide * 0.12)) : 1;
    this.gate = gate; this.t = 0; this.env = 0; this.done = false; this.released = false;
    this.ph1 = 0; this.ph2 = Math.random(); this.ph3 = 0; this.pm = 0;
    this.f = new SVF(); this.f2 = new SVF();
    this.atk = Math.max(0.001, prm.attack ?? 0.005) * sr;
    this.dk = Math.exp(-1 / (Math.max(0.01, prm.decay ?? 0.3) * sr));
    this.rk = Math.exp(-1 / (Math.max(0.005, prm.release ?? 0.1) * sr));
    this.sus = prm.sustain ?? 0.5;
    this.fdk = Math.exp(-1 / (Math.max(0.02, (prm.decay ?? 0.3) * 0.6) * sr));
    this.fenv = 1;
    this.base = cutoffHz(prm.cutoff ?? 0.5);
    this.q = 0.6 + (prm.reso ?? 0.8);
    this.wave = prm.wave || 'saw';
    this.cnt = 0;
    this.lvl = 0; // nivel de decaimiento
  }
  kill() { this.rk = Math.exp(-1 / (0.006 * this.sr)); this.gate = Math.min(this.gate, this.t); }
  next() {
    const sr = this.sr;
    // envolvente ADSR
    if (this.t < this.gate) {
      if (this.t < this.atk) this.env = this.t / this.atk;
      else { this.env = this.sus + (this.env - this.sus) * this.dk; }
    } else {
      this.env *= this.rk;
      if (this.env < 1e-4) this.done = true;
    }
    this.fenv *= this.fdk;
    if ((this.cnt++ & 15) === 0) {
      const fc = this.base * (1 + (this.p.envAmt ?? 1) * this.fenv);
      this.f.set(fc, this.q, sr);
      this.f2.set(fc * 1.01, this.q, sr);
    }
    this.cur += (this.freq - this.cur) * this.glideK;
    const f = this.cur;
    const dt = f / sr;
    const tt = this.t / sr;
    let l = 0, r = 0;
    switch (this.wave) {
      case 'saw': case 'acid': case 'pluck': {
        this.ph1 += dt; if (this.ph1 >= 1) this.ph1 -= 1;
        let s = 2 * this.ph1 - 1 - blep(this.ph1, dt);
        if (this.wave === 'saw') { this.ph2 += dt * 1.004; if (this.ph2 >= 1) this.ph2 -= 1; s = 0.6 * s + 0.4 * (2 * this.ph2 - 1 - blep(this.ph2, dt * 1.004)); }
        l = r = this.f.lp(s);
        if (this.wave === 'acid') l = r = Math.tanh(l * 1.8);
        break;
      }
      case 'square': {
        this.ph1 += dt; if (this.ph1 >= 1) this.ph1 -= 1;
        let s = this.ph1 < 0.5 ? 1 : -1;
        s += blep(this.ph1, dt);
        let p2 = this.ph1 + 0.5; if (p2 >= 1) p2 -= 1;
        s -= blep(p2, dt);
        l = r = this.f.lp(s * 0.8);
        break;
      }
      case 'sine': {
        this.ph1 += dt; if (this.ph1 >= 1) this.ph1 -= 1;
        l = r = Math.sin(TAU * this.ph1);
        break;
      }
      case '808': {
        this.ph1 += dt * (1 + 0.6 * Math.exp(-tt / 0.025)); if (this.ph1 >= 1) this.ph1 -= 1;
        l = r = Math.tanh(Math.sin(TAU * this.ph1) * (1.2 + 2.5 * (this.p.cutoff ?? 0.5))) * 0.9;
        break;
      }
      case 'pad': {
        this.ph1 += dt * 0.996; if (this.ph1 >= 1) this.ph1 -= 1;
        this.ph2 += dt * 1.004; if (this.ph2 >= 1) this.ph2 -= 1;
        this.ph3 += dt * 0.5; if (this.ph3 >= 1) this.ph3 -= 1;
        const a = 2 * this.ph1 - 1 - blep(this.ph1, dt * 0.996);
        const b = 2 * this.ph2 - 1 - blep(this.ph2, dt * 1.004);
        const sub = Math.sin(TAU * this.ph3) * 0.3;
        l = this.f.lp(a + sub);
        r = this.f2.lp(b + sub);
        break;
      }
      case 'keys': {
        this.ph1 += dt; if (this.ph1 >= 1) this.ph1 -= 1;
        const x = TAU * this.ph1;
        l = r = Math.sin(x + 0.9 * Math.exp(-tt / 0.35) * Math.sin(x)) * 0.8 + Math.sin(2 * x) * 0.18 * Math.exp(-tt / 0.25);
        break;
      }
      case 'supersaw': {
        if (!this.sp) { this.sp = [0.13, 0.41, 0.77, 0.29, 0.58]; this.sd = [-0.011, -0.005, 0, 0.005, 0.011]; }
        let a = 0, b = 0;
        for (let k = 0; k < 5; k++) {
          const d = dt * (1 + this.sd[k]);
          this.sp[k] += d; if (this.sp[k] >= 1) this.sp[k] -= 1;
          const v = 2 * this.sp[k] - 1 - blep(this.sp[k], d);
          if (k % 2) a += v; else b += v;
          if (k === 2) { a += v * 0.5; b -= v * 0.5; }
        }
        l = this.f.lp(a * 0.35); r = this.f2.lp(b * 0.35);
        break;
      }
      case 'reese': {
        this.ph1 += dt * 0.993; if (this.ph1 >= 1) this.ph1 -= 1;
        this.ph2 += dt * 1.007; if (this.ph2 >= 1) this.ph2 -= 1;
        const v = (2 * this.ph1 - 1) + (2 * this.ph2 - 1);
        l = r = Math.tanh(this.f.lp(v * 0.6) * 1.5);
        break;
      }
      case 'guitar': case 'piano': {
        // guitarra: cuerda pulsada Karplus-Strong; piano: dos cuerdas y martillo más brillante
        if (!this.ks) {
          const n = Math.max(2, Math.round(sr / f));
          this.ks = new Float32Array(n); this.kn = n; this.ki = 0;
          let lp = 0;
          for (let i = 0; i < n; i++) { const z = Math.random() * 2 - 1; lp += (this.wave === 'piano' ? 0.8 : 0.5) * (z - lp); this.ks[i] = lp; }
          this.kd = this.wave === 'piano' ? 0.9985 : 0.996;
        }
        const i0 = this.ki, i1 = (this.ki + 1) % this.kn;
        const out = this.ks[i0];
        this.ks[i0] = (this.ks[i0] + this.ks[i1]) * 0.5 * this.kd;
        this.ki = i1;
        let v = out * 1.6;
        if (this.wave === 'piano') { this.ph1 += dt; if (this.ph1 >= 1) this.ph1 -= 1; v = v * 0.7 + Math.sin(TAU * this.ph1) * 0.35 * Math.exp(-tt / 1.2); }
        l = r = v;
        break;
      }
      case 'brass': {
        const vib = 1 + 0.004 * Math.sin(TAU * 5.5 * tt) * Math.min(1, tt / 0.3);
        this.ph1 += dt * vib; if (this.ph1 >= 1) this.ph1 -= 1;
        this.ph2 += dt * vib * 1.003; if (this.ph2 >= 1) this.ph2 -= 1;
        const v = (2 * this.ph1 - 1 - blep(this.ph1, dt)) + 0.7 * (2 * this.ph2 - 1 - blep(this.ph2, dt));
        l = r = Math.tanh(this.f.lp(v * 0.6) * 1.3);
        break;
      }
      case 'organ': {
        const vib = 1 + 0.003 * Math.sin(TAU * 6.5 * tt);
        this.ph1 += dt * vib; if (this.ph1 >= 1) this.ph1 -= 1;
        const x = TAU * this.ph1;
        l = r = (Math.sin(x) + 0.6 * Math.sin(2 * x) + 0.4 * Math.sin(3 * x) + 0.25 * Math.sin(4 * x) + 0.15 * Math.sin(6 * x)) * 0.4;
        break;
      }
      case 'strings': {
        const vib = 1 + 0.004 * Math.sin(TAU * 5 * tt);
        this.ph1 += dt * vib * 0.997; if (this.ph1 >= 1) this.ph1 -= 1;
        this.ph2 += dt * vib * 1.003; if (this.ph2 >= 1) this.ph2 -= 1;
        this.ph3 += dt * vib; if (this.ph3 >= 1) this.ph3 -= 1;
        const a = 2 * this.ph1 - 1, b = 2 * this.ph2 - 1, c = 2 * this.ph3 - 1;
        l = this.f.lp((a + c * 0.6) * 0.5); r = this.f2.lp((b + c * 0.6) * 0.5);
        break;
      }
      case 'marimba': {
        this.ph1 += dt; if (this.ph1 >= 1) this.ph1 -= 1;
        l = r = Math.sin(TAU * this.ph1) * Math.exp(-tt / 0.5) + 0.35 * Math.sin(TAU * this.ph1 * 4) * Math.exp(-tt / 0.06);
        break;
      }
      case 'flute': {
        const vib = 1 + 0.005 * Math.sin(TAU * 5 * tt) * Math.min(1, tt / 0.4);
        this.ph1 += dt * vib; if (this.ph1 >= 1) this.ph1 -= 1;
        if (!this.fl) { this.fl = new SVF(); this.fl.set(f * 2, 4, sr); }
        l = r = Math.sin(TAU * this.ph1) * 0.8 + Math.sin(2 * TAU * this.ph1) * 0.08 + this.fl.bp(Math.random() * 2 - 1) * 0.25;
        break;
      }
      case 'vox': {
        // voz cortada: pulso glotal con formantes «a-o» (típico de los vocal chops)
        this.ph1 += dt; if (this.ph1 >= 1) this.ph1 -= 1;
        const pulse = 2 * this.ph1 - 1;
        if (!this.vf) { this.vf = [new SVF(), new SVF(), new SVF()]; this.vf[0].set(780, 7, sr); this.vf[1].set(1180, 9, sr); this.vf[2].set(2600, 10, sr); }
        if ((this.cnt & 63) === 1) { const m = Math.min(1, tt / 0.25); this.vf[0].set(780 - 260 * m, 7, sr); this.vf[1].set(1180 - 330 * m, 9, sr); }
        l = r = (this.vf[0].bp(pulse) * 1.2 + this.vf[1].bp(pulse) * 0.8 + this.vf[2].bp(pulse) * 0.3) * 0.45;
        break;
      }
      case 'bell': {
        this.ph1 += dt; if (this.ph1 >= 1) this.ph1 -= 1;
        this.pm += dt * 3.5; if (this.pm >= 1) this.pm -= 1;
        l = r = Math.sin(TAU * this.ph1 + 2.2 * Math.exp(-tt / 0.5) * Math.sin(TAU * this.pm)) * 0.8;
        break;
      }
    }
    this.t++;
    const g = this.env * this.vel;
    this.ol = l * g;
    this.or = r * g;
  }
}

const VEL = { X: 1, x: 0.8, o: 0.45 };
export const velFromChar = (c) => VEL[c] || 0;

/**
 * Proyecto:
 * { bpm, swing, root, scale, kit,
 *   tracks: [{id, type: 'drums'|'bass'|'chords'|'lead', name, vol, mute, solo, inst:{wave,cutoff,...}}],
 *   clips: { [trackId]: Array(nScenes) of null | clip },
 *     clip batería: { bars, steps: { kick: number[], ... } }   (0 = nada, 0-1 = velocidad)
 *     clip melódico: { bars, notes: [{ s, n, l, v }] }          (paso, nota MIDI, duración en pasos)
 *   scenes: [{ name }], arrangement: [{ scene, bars }] }
 */
export class StudioEngine {
  constructor(sr) {
    this.sr = sr;
    this.p = null;
    this.voices = [];
    this.playing = false;
    this.mode = 'session';
    this.step = 0;
    this.gridT = 0;
    this.t = 0;
    this.nextT = 0;
    this.active = {};
    this.queued = {};
    this.launchStep = {};
    this.lastFreq = {};
    this.arrBlock = -1;
    this.ended = false;
    this.seed = 1;
    this.gains = {};
    this.peak = 0;
  }

  setProject(p) {
    this.p = p;
    this._gains();
  }

  _gains() {
    const p = this.p;
    const anySolo = p.tracks.some((t) => t.solo);
    const base = { drums: 0.9, perc: 0.9, fx: 0.8, bass: 0.75, chords: 0.28, lead: 0.36 };
    for (const t of p.tracks) {
      const audible = !t.mute && (!anySolo || t.solo);
      this.gains[t.id] = audible ? (t.vol ?? 0.8) ** 2 * 1.4 * (base[t.type] || 0.5) : 0;
    }
    this.gains.__sfx = this.sfxGain ?? 1;
  }

  stepLen() { return this.sr * 60 / this.p.bpm / 4; }

  clip(trackId, idx) { return idx == null ? null : this.p.clips[trackId]?.[idx] || null; }

  start(mode = 'session', opts = {}) {
    if (!this.p) return;
    this.mode = mode;
    this.playing = true;
    this.ended = false;
    this.step = opts.fromBar ? opts.fromBar * STEPS : 0;
    this.t = 0;
    this.gridT = 0;
    this.nextT = 0;
    this.queued = {};
    this.launchStep = {};
    this.arrBlock = -1;
    if (mode === 'session') {
      this.active = {};
      if (opts.scene != null) for (const t of this.p.tracks) this.active[t.id] = this.clip(t.id, opts.scene) ? opts.scene : null;
      if (opts.clip) this.active[opts.clip.track] = opts.clip.idx;
      for (const k of Object.keys(this.active)) this.launchStep[k] = this.step;
    } else this.active = {};
  }

  stop() {
    this.playing = false;
    this.active = {};
    this.queued = {};
    for (const v of this.voices) if (v.kill) v.kill();
  }

  launchClip(track, idx) {
    if (!this.playing) { this.start('session', { clip: { track, idx } }); return; }
    if (this.mode !== 'session') { this.mode = 'session'; }
    this.queued[track] = idx;
  }

  launchScene(i) {
    if (!this.playing || this.mode !== 'session') { this.start('session', { scene: i }); return; }
    for (const t of this.p.tracks) this.queued[t.id] = this.clip(t.id, i) ? i : null;
  }

  /** Disparo directo (botonera de la cabina): no depende del proyecto. */
  oneshot(lane, vel = 0.9) {
    this.voices.push(new DrumVoice(lane, vel, this.p?.kit || 'house', this.sr, this.seed++, '__sfx'));
  }

  preview(track, what) {
    const tr = this.p?.tracks.find((t) => t.id === track);
    if (!tr) return;
    if (tr.type === 'drums' || tr.type === 'fx') this._drum(tr, what, 0.9);
    else this._note(tr, what, Math.round(this.stepLen() * 2), 0.9);
  }

  /** bloque del arreglo que contiene el compás */
  blockAt(bar) {
    let acc = 0;
    const arr = this.p.arrangement || [];
    for (let i = 0; i < arr.length; i++) {
      if (bar < acc + arr[i].bars) return { index: i, startBar: acc, scene: arr[i].scene };
      acc += arr[i].bars;
    }
    return null;
  }

  totalBars() { return (this.p.arrangement || []).reduce((a, b) => a + b.bars, 0); }

  _drum(tr, lane, v) {
    if (lane === 'hat') for (const x of this.voices) if (x.lane === 'open' && x.trackId === tr.id) x.choke();
    if (lane === 'crash' || lane.startsWith('fx_')) for (const x of this.voices) if (x.lane === lane && x.trackId === tr.id) x.choke();
    this.voices.push(new DrumVoice(lane, v, this.p.kit, this.sr, this.seed++, tr.id));
  }

  _note(tr, n, gate, v) {
    const mono = tr.type === 'bass' || (tr.type === 'lead' && tr.inst?.mono !== false);
    let from = null;
    if (mono) {
      for (const x of this.voices) if (x.trackId === tr.id && !x.done && x.kill) { from = x.cur; x.kill(); }
    }
    const voice = new SynthVoice(n, gate, v, tr.inst || {}, this.sr, tr.id, from);
    this.voices.push(voice);
  }

  _step() {
    const p = this.p;
    const st = this.step;
    if (st % STEPS === 0) {
      const bar = st / STEPS;
      if (this.mode === 'session') {
        for (const k of Object.keys(this.queued)) { this.active[k] = this.queued[k]; this.launchStep[k] = st; }
        this.queued = {};
      } else {
        const blk = this.blockAt(bar);
        if (!blk) { this.stop(); this.ended = true; return; }
        if (blk.startBar === bar) {
          for (const t of p.tracks) { this.active[t.id] = this.clip(t.id, blk.scene) ? blk.scene : null; this.launchStep[t.id] = st; }
        }
        this.arrBlock = blk.index;
      }
    }
    const sl = this.stepLen();
    for (const tr of p.tracks) {
      const c = this.clip(tr.id, this.active[tr.id]);
      if (!c || !this.gains[tr.id]) continue;
      const len = c.bars * STEPS;
      const local = ((st - (this.launchStep[tr.id] || 0)) % len + len) % len;
      if (tr.type === 'drums' || tr.type === 'fx') {
        for (const lane in c.steps) { const v = c.steps[lane]?.[local]; if (v) this._drum(tr, lane, v); }
      } else {
        for (const n of c.notes) if (n.s === local) this._note(tr, n.n, Math.max(1, Math.round(n.l * sl * 0.92)), n.v ?? 0.8);
      }
    }
    this.gridT += sl;
    this.step++;
    this.nextT = this.gridT + (this.step % 2 === 1 ? (p.swing || 0) * sl : 0);
  }

  render(L, R, n, off = 0) {
    if (!this.p) { for (let i = 0; i < n; i++) { L[off + i] = 0; R[off + i] = 0; } return; }
    this._gains();
    const g = this.gains;
    let peak = 0;
    for (let i = 0; i < n; i++) {
      if (this.playing && this.t >= this.nextT) this._step();
      let l = 0, r = 0;
      for (let k = 0; k < this.voices.length; k++) {
        const v = this.voices[k];
        const gain = g[v.trackId] ?? 0;
        if (v.lane) {
          const s = v.next() * gain;
          l += s * (1 - Math.max(0, v.pan));
          r += s * (1 + Math.min(0, v.pan));
        } else {
          v.next();
          l += v.ol * gain; r += v.or * gain;
        }
      }
      l = Math.tanh(l * 0.9);
      r = Math.tanh(r * 0.9);
      L[off + i] = l; R[off + i] = r;
      const a = Math.abs(l); if (a > peak) peak = a;
      if (this.playing) this.t++;
    }
    this.peak = peak;
    // limpiar voces terminadas
    let w = 0;
    for (let k = 0; k < this.voices.length; k++) if (!this.voices[k].done) this.voices[w++] = this.voices[k];
    this.voices.length = w;
    if (this.voices.length > 128) this.voices.splice(0, this.voices.length - 128);
  }
}
