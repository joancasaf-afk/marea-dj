/*
 * MAREA · DeckProcessor (AudioWorklet)
 * ------------------------------------
 * Reproductor de un deck que se ejecuta en el hilo de audio:
 *  - Lectura con velocidad variable e interpolación Hermite de 4 puntos.
 *  - Loops con precisión de muestra.
 *  - Key lock (mantener tono) mediante WSOLA (overlap-add con búsqueda de similitud).
 *  - Micro-fundidos de 4 ms al reproducir/pausar/saltar para evitar clics.
 * El hilo principal envía órdenes por el puerto y recibe la posición ~60 veces por segundo.
 */

const FADE_MS = 4;

function hermite(xm1, x0, x1, x2, t) {
  const c = (x1 - xm1) * 0.5;
  const v = x0 - x1;
  const w = c + v;
  const a = w + v + (x2 - x0) * 0.5;
  const b = w + a;
  return (((a * t) - b) * t + c) * t + x0;
}

class DeckProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.L = null;
    this.R = null;
    this.len = 0;
    this.pos = 0;            // posición en muestras (float)
    this.rate = 1;
    this.playing = false;
    this.keylock = false;
    this.loopOn = false;
    this.loopStart = 0;      // enteros (muestras)
    this.loopEnd = 0;
    this.env = 0;
    this.envStep = 1 / (sampleRate * FADE_MS / 1000);
    this.pendingSeek = -1;
    this.startAt = 0;
    this.pendingSeq = 0;
    this.ackSeq = 0;
    this.blocks = 0;

    // --- WSOLA ---
    const H = Math.max(256, Math.round(sampleRate * 0.02)); // salto de síntesis ≈ 20 ms
    this.H = H;
    this.tol = Math.round(sampleRate * 0.008);               // ventana de búsqueda ±8 ms
    this.fadeIn = new Float32Array(H);
    this.fadeOut = new Float32Array(H);
    for (let i = 0; i < H; i++) {
      const s = Math.sin(0.5 * Math.PI * (i + 0.5) / H);
      this.fadeIn[i] = s * s;
      this.fadeOut[i] = 1 - s * s;
    }
    this.refStep = 4;
    this.refVec = new Float32Array(Math.ceil(H / this.refStep));
    this.bufL = new Float32Array(H);
    this.bufR = new Float32Array(H);
    this.bufIdx = H;
    this.anaPos = 0;
    this.prevStart = 0;
    this.wsReady = false;
    this.olaActive = false;
    this.blockStart = 0;
    this.blockRate = 1;

    this.port.onmessage = (e) => this.onMessage(e.data);
  }

  onMessage(m) {
    switch (m.type) {
      case 'load':
        this.L = m.L;
        this.R = m.R || m.L;
        this.len = this.L.length;
        this.pos = 0;
        this.playing = false;
        this.env = 0;
        this.loopOn = false;
        this.olaActive = false;
        this.pendingSeek = -1;
        this.ackSeq = m.seq;
        break;
      case 'unload':
        this.L = this.R = null;
        this.len = 0;
        this.playing = false;
        this.env = 0;
        this.ackSeq = m.seq;
        break;
      case 'play':
        if (this.L) this.playing = true;
        this.ackSeq = m.seq;
        break;
      case 'pause':
        this.playing = false;
        this.startAt = 0;
        this.ackSeq = m.seq;
        break;
      case 'playAt': // arranque programado con precisión de muestra (Auto DJ)
        if (this.L) this.startAt = m.time;
        this.ackSeq = m.seq;
        break;
      case 'cancelStart':
        this.startAt = 0;
        this.ackSeq = m.seq;
        break;
      case 'seek': {
        const p = Math.max(0, Math.min(this.len - 1, m.pos));
        if (this.playing || this.env > 0) {
          this.pendingSeek = p;
          this.pendingSeq = m.seq;
        } else {
          this.applySeek(p);
          this.ackSeq = m.seq;
        }
        break;
      }
      case 'rate':
        this.rate = Math.max(0.05, Math.min(4, m.rate));
        this.ackSeq = m.seq;
        break;
      case 'keylock':
        this.keylock = !!m.on;
        this.ackSeq = m.seq;
        break;
      case 'loop':
        this.loopOn = !!m.on && m.end > m.start + 16;
        this.loopStart = Math.round(m.start);
        this.loopEnd = Math.round(m.end);
        this.ackSeq = m.seq;
        break;
    }
    this.report(true);
  }

  applySeek(p) {
    this.pos = p;
    this.olaActive = false;
  }

  idx(i) {
    if (this.loopOn && i >= this.loopEnd) {
      const len = this.loopEnd - this.loopStart;
      i = this.loopStart + ((i - this.loopStart) % len);
    }
    return i;
  }

  // ---- WSOLA ----
  search(ref, target) {
    const H = this.H, L = this.L, R = this.R, len = this.len, step = this.refStep;
    const refVec = this.refVec;
    let n = 0;
    for (let k = 0; k < H; k += step) {
      const a = this.idx(ref + k);
      refVec[n++] = (a >= 0 && a < len) ? (L[a] + R[a]) : 0;
    }
    const corr = (cand, kstep) => {
      let xy = 0, yy = 1e-9, j = 0;
      for (let k = 0; k < H; k += step * kstep, j += kstep) {
        const b = this.idx(cand + k);
        const y = (b >= 0 && b < len) ? (L[b] + R[b]) : 0;
        xy += refVec[j] * y;
        yy += y * y;
      }
      return xy / Math.sqrt(yy);
    };
    const tol = this.tol;
    let best = target, bestC = -Infinity;
    for (let d = -tol; d <= tol; d += 4) {
      const c = corr(target + d, 2);
      if (c > bestC) { bestC = c; best = target + d; }
    }
    const coarse = best;
    for (let d = -3; d <= 3; d++) {
      if (d === 0) continue;
      const c = corr(coarse + d, 1);
      if (c > bestC) { bestC = c; best = coarse + d; }
    }
    return best;
  }

  genBlock() {
    const H = this.H, L = this.L, R = this.R, len = this.len;
    const target = Math.round(this.anaPos);
    let best = target;
    if (this.wsReady) best = this.search(this.prevStart + H, target);
    else this.prevStart = target - H;
    const ref = this.prevStart + H;
    for (let i = 0; i < H; i++) {
      const a = this.idx(ref + i);
      const b = this.idx(best + i);
      const la = (a >= 0 && a < len) ? L[a] : 0, ra = (a >= 0 && a < len) ? R[a] : 0;
      const lb = (b >= 0 && b < len) ? L[b] : 0, rb = (b >= 0 && b < len) ? R[b] : 0;
      this.bufL[i] = la * this.fadeOut[i] + lb * this.fadeIn[i];
      this.bufR[i] = ra * this.fadeOut[i] + rb * this.fadeIn[i];
    }
    this.prevStart = best;
    this.blockStart = this.anaPos;
    this.blockRate = this.rate;
    this.anaPos += H * this.rate;
    if (this.loopOn && this.anaPos >= this.loopEnd) {
      this.anaPos = this.loopStart + ((this.anaPos - this.loopStart) % (this.loopEnd - this.loopStart));
    }
    this.bufIdx = 0;
    this.wsReady = true;
  }

  report(force) {
    this.blocks++;
    if (!force && (this.blocks % 6) !== 0) return;
    this.port.postMessage({ type: 'pos', pos: this.pos, playing: this.playing, time: currentTime, seq: this.ackSeq });
  }

  process(inputs, outputs) {
    const out = outputs[0];
    const oL = out[0];
    const oR = out[1] || out[0];
    const n = oL.length;
    let startIdx = -1;
    if (this.startAt > 0 && !this.playing && this.L) {
      const idx = Math.round((this.startAt - currentTime) * sampleRate);
      if (idx < n) startIdx = Math.max(0, idx);
    }
    if (!this.L || (startIdx < 0 && !this.playing && this.env <= 0 && this.pendingSeek < 0)) {
      oL.fill(0);
      if (oR !== oL) oR.fill(0);
      this.report(false);
      return true;
    }
    const L = this.L, R = this.R, len = this.len;
    let ended = false;
    for (let s = 0; s < n; s++) {
      if (s === startIdx) { this.playing = true; this.env = 1; this.startAt = 0; }
      const target = (this.playing && this.pendingSeek < 0) ? 1 : 0;
      if (this.env < target) this.env = Math.min(1, this.env + this.envStep);
      else if (this.env > target) this.env = Math.max(0, this.env - this.envStep);
      if (this.pendingSeek >= 0 && this.env <= 0) {
        this.applySeek(this.pendingSeek);
        this.pendingSeek = -1;
        this.ackSeq = this.pendingSeq;
      }
      if (this.env <= 0 && (!this.playing || this.pendingSeek >= 0)) {
        oL[s] = 0; oR[s] = 0;
        continue;
      }
      let l, r;
      const useOla = this.keylock && Math.abs(this.rate - 1) > 1e-4;
      if (useOla) {
        if (!this.olaActive) {
          this.olaActive = true;
          this.anaPos = this.pos;
          this.wsReady = false;
          this.bufIdx = this.H;
        }
        if (this.bufIdx >= this.H) this.genBlock();
        l = this.bufL[this.bufIdx];
        r = this.bufR[this.bufIdx];
        this.bufIdx++;
        let p = this.blockStart + this.bufIdx * this.blockRate;
        if (this.loopOn && p >= this.loopEnd) p = this.loopStart + ((p - this.loopStart) % (this.loopEnd - this.loopStart));
        this.pos = p;
      } else {
        this.olaActive = false;
        let p = this.pos;
        if (this.loopOn && p >= this.loopEnd) p = this.loopStart + ((p - this.loopStart) % (this.loopEnd - this.loopStart));
        const i = Math.floor(p);
        const f = p - i;
        if (!this.loopOn && i >= 1 && i + 2 < len) {
          l = hermite(L[i - 1], L[i], L[i + 1], L[i + 2], f);
          r = hermite(R[i - 1], R[i], R[i + 1], R[i + 2], f);
        } else {
          const i0 = this.idx(i - 1 < 0 ? 0 : i - 1), i1 = this.idx(i), i2 = this.idx(i + 1), i3 = this.idx(i + 2);
          const g = (A, k) => (k >= 0 && k < len) ? A[k] : 0;
          l = hermite(g(L, i0), g(L, i1), g(L, i2), g(L, i3), f);
          r = hermite(g(R, i0), g(R, i1), g(R, i2), g(R, i3), f);
        }
        this.pos = p + this.rate;
      }
      if (!this.loopOn && this.pos >= len - 1) {
        this.pos = len - 1;
        this.playing = false;
        this.env = 0;
        ended = true;
      }
      oL[s] = l * this.env;
      oR[s] = r * this.env;
    }
    if (ended) this.port.postMessage({ type: 'ended' });
    this.report(ended);
    return true;
  }
}

registerProcessor('deck-processor', DeckProcessor);
