/*
 * Worker de análisis (no bloquea la interfaz ni el audio).
 * Entrada: { id, mono: Float32Array, sr }
 * Salida : { id, result: { duration, bpm, firstBeat, keyIndex, keyConfidence, loudnessDb, gainDb,
 *                          waveform: { binsPerSec, data: Uint8Array [peak, low, mid, high]* } } }
 */

const BINS_PER_SEC = 150;

self.onmessage = (e) => {
  const { id, mono, sr } = e.data;
  try {
    const result = analyze(mono, sr);
    self.postMessage({ id, result }, [result.waveform.data.buffer]);
  } catch (err) {
    self.postMessage({ id, error: String(err && err.message || err) });
  }
};

function analyze(x, sr) {
  const len = x.length;
  const duration = len / sr;

  // ---------- Bandas, forma de onda y envolvente de ataques ----------
  const aLo = 1 - Math.exp(-2 * Math.PI * 200 / sr);
  const aHi = 1 - Math.exp(-2 * Math.PI * 2500 / sr);
  const spb = sr / BINS_PER_SEC;
  const nBins = Math.ceil(len / spb);
  const peak = new Float32Array(nBins);
  const eLo = new Float32Array(nBins), eMid = new Float32Array(nBins), eHi = new Float32Array(nBins);
  const hop = Math.max(64, Math.round(sr / 172));
  const fps = sr / hop;
  const nFr = Math.ceil(len / hop);
  const frLo = new Float32Array(nFr), frHi = new Float32Array(nFr);

  let lo = 0, lp2 = 0;
  let sumSq = 0, gateSum = 0, gateN = 0;
  let bin = 0, binEnd = spb, binCount = 0;
  let bp = 0, bl = 0, bm = 0, bh = 0;
  for (let i = 0; i < len; i++) {
    const s = x[i];
    lo += aLo * (s - lo);
    lp2 += aHi * (s - lp2);
    const hi = s - lp2;
    const mid = lp2 - lo;
    const a = s < 0 ? -s : s;
    if (a > bp) bp = a;
    bl += lo * lo; bm += mid * mid; bh += hi * hi;
    binCount++;
    sumSq += s * s;
    const f = (i / hop) | 0;
    frLo[f] += lo * lo;
    frHi[f] += hi * hi;
    if (i + 1 >= binEnd || i === len - 1) {
      peak[bin] = bp;
      eLo[bin] = Math.sqrt(bl / binCount);
      eMid[bin] = Math.sqrt(bm / binCount);
      eHi[bin] = Math.sqrt(bh / binCount);
      const rms = Math.sqrt((bl + bm + bh) / binCount);
      if (rms > 0.003) { gateSum += (bl + bm + bh) / binCount; gateN++; }
      bin++; binEnd = (bin + 1) * spb; binCount = 0;
      bp = bl = bm = bh = 0;
    }
  }

  const maxOf = (arr) => { let m = 1e-9; for (let i = 0; i < arr.length; i++) if (arr[i] > m) m = arr[i]; return m; };
  const mp = maxOf(peak), ml = maxOf(eLo), mm = maxOf(eMid), mh = maxOf(eHi);
  const data = new Uint8Array(nBins * 4);
  for (let i = 0; i < nBins; i++) {
    data[i * 4] = Math.min(255, Math.round(peak[i] / mp * 255));
    data[i * 4 + 1] = Math.min(255, Math.round(eLo[i] / ml * 255));
    data[i * 4 + 2] = Math.min(255, Math.round(eMid[i] / mm * 255));
    data[i * 4 + 3] = Math.min(255, Math.round(eHi[i] / mh * 255));
  }

  const loudnessDb = gateN ? 10 * Math.log10(gateSum / gateN) : -60;
  // la ganancia automática nunca lleva los picos por encima de -1 dBFS
  const peakDb = 20 * Math.log10(Math.max(1e-6, mp));
  const gainDb = Math.max(-12, Math.min(12, -12 - loudnessDb, -1 - peakDb));

  // ---------- BPM ----------
  const onset = new Float32Array(nFr);
  const onsetLo = new Float32Array(nFr); // solo graves: los bombos marcan dónde cae el beat
  const C = 1000;
  for (let i = 1; i < nFr; i++) {
    const dl = Math.log(1 + C * frLo[i]) - Math.log(1 + C * frLo[i - 1]);
    const dh = Math.log(1 + C * frHi[i]) - Math.log(1 + C * frHi[i - 1]);
    onset[i] = (dl > 0 ? dl : 0) + 0.6 * (dh > 0 ? dh : 0);
    onsetLo[i] = dl > 0 ? dl : 0;
  }
  // quitar media local
  const W = Math.round(fps * 0.4);
  const o = new Float32Array(nFr);
  let acc = 0;
  for (let i = 0; i < nFr; i++) {
    acc += onset[i];
    if (i >= W) acc -= onset[i - W];
    const mean = acc / Math.min(i + 1, W);
    const v = onset[i] - mean;
    o[i] = v > 0 ? v : 0;
  }

  let bpm = 0, firstBeat = 0, bpmConfidence = 0;
  if (duration > 8) {
    // Peine de pulsos con fase óptima: un tempo correcto alinea a la vez los golpes de cada
    // beat y los de medio beat (corcheas). Los tempos falsos ×2/3 o ×4/3 no lo consiguen.
    const seg0 = Math.max(0, Math.floor(nFr / 2 - fps * 75)), seg1 = Math.min(nFr - 2, Math.floor(nFr / 2 + fps * 75));
    const oAt0 = (t) => { const i = Math.floor(t), f = t - i; return o[i] * (1 - f) + o[i + 1] * f; };
    const comb = (b) => {
      const T = fps * 60 / b;
      let bestS = 0;
      for (let ph = 0; ph < T; ph += 0.5) {
        let s = 0, h = 0, n = 0;
        for (let t = seg0 + ph; t + T / 2 < seg1; t += T) { s += oAt0(t); h += oAt0(t + T / 2); n++; }
        if (n) { const v = (s + 0.5 * h) / n; if (v > bestS) bestS = v; }
      }
      return bestS;
    };
    let best = 0, bestS = -Infinity, sum = 0, cnt = 0;
    for (let b = 60; b <= 190; b += 0.5) {
      const sc = comb(b);
      sum += sc; cnt++;
      if (sc > bestS) { bestS = sc; best = b; }
    }
    // octava habitual para pinchar: entre 78 y 160 BPM
    while (best < 78) best *= 2;
    while (best >= 160) best /= 2;
    // refinamiento con correlación a largo plazo (8, 16, 32 beats)
    const corrAt = (lag) => {
      const li = Math.floor(lag), lf = lag - li;
      let s = 0;
      for (let i = li + 1; i < nFr; i++) {
        s += o[i] * (o[i - li] * (1 - lf) + o[i - li - 1] * lf);
      }
      return s;
    };
    let fine = best, fineS = -Infinity;
    const mults = [8, 16, 32].filter((m) => m * fps * 60 / best < nFr * 0.6);
    if (mults.length) {
      for (let b = best - 1.2; b <= best + 1.2; b += 0.01) {
        const L = fps * 60 / b;
        let s = 0;
        for (const m of mults) s += corrAt(m * L);
        if (s > fineS) { fineS = s; fine = b; }
      }
    }
    bpm = fine;
    if (Math.abs(bpm - Math.round(bpm)) < 0.08) bpm = Math.round(bpm);
    else bpm = Math.round(bpm * 100) / 100;

    // fase de la cuadrícula
    const P = fps * 60 / bpm;
    let bestPh = 0, bestPs = -Infinity;
    const mixO = (i) => onsetLo[i] + 0.15 * o[i];
    const oAt = (t) => { const i = Math.floor(t), f = t - i; return i + 1 < nFr ? mixO(i) * (1 - f) + mixO(i + 1) * f : 0; };
    for (let ph = 0; ph < P; ph += 0.25) {
      let s = 0;
      for (let t = ph; t < nFr - 1; t += P) s += oAt(t);
      if (s > bestPs) { bestPs = s; bestPh = ph; }
    }
    // ¿beat o contratiempo? Los bombos concentran energía grave justo en el beat:
    // comparamos la energía grave media en la fase elegida y medio beat después.
    const lowE = (ph) => {
      let s = 0, n = 0;
      const w = Math.max(1, Math.round(fps * 0.04));
      for (let t = ph; t < nFr - w; t += P) { const i = Math.round(t); for (let k = 0; k < w; k++) s += frLo[i + k]; n++; }
      return n ? s / n : 0;
    };
    const alt = (bestPh + P / 2) % P;
    if (lowE(alt) > lowE(bestPh) * 1.12) bestPh = alt;
    const beatLen = 60 / bpm;
    firstBeat = (bestPh * hop) / sr;
    firstBeat = ((firstBeat % beatLen) + beatLen) % beatLen;
    // un beat justo antes de 0 (p. ej. -3 ms) es en realidad el primer golpe de la pista
    if (firstBeat > beatLen - 0.02) firstBeat -= beatLen;
  }

  // ---------- Tonalidad ----------
  const key = detectKey(x, sr);

  return {
    duration,
    bpm,
    bpmConfidence,
    firstBeat,
    keyIndex: key.index,
    keyConfidence: key.confidence,
    loudnessDb,
    gainDb,
    waveform: { binsPerSec: BINS_PER_SEC, data },
  };
}

// ---------- FFT radix-2 ----------
function makeFFT(n) {
  const cos = new Float32Array(n / 2), sin = new Float32Array(n / 2);
  for (let i = 0; i < n / 2; i++) { cos[i] = Math.cos(-2 * Math.PI * i / n); sin[i] = Math.sin(-2 * Math.PI * i / n); }
  const rev = new Uint32Array(n);
  const bits = Math.log2(n);
  for (let i = 0; i < n; i++) {
    let r = 0;
    for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b);
    rev[i] = r;
  }
  return (re, im) => {
    for (let i = 0; i < n; i++) {
      const j = rev[i];
      if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
    }
    for (let size = 2; size <= n; size <<= 1) {
      const half = size >> 1, step = n / size;
      for (let i = 0; i < n; i += size) {
        for (let j = 0, k = 0; j < half; j++, k += step) {
          const a = i + j, b = a + half;
          const tr = re[b] * cos[k] - im[b] * sin[k];
          const ti = re[b] * sin[k] + im[b] * cos[k];
          re[b] = re[a] - tr; im[b] = im[a] - ti;
          re[a] += tr; im[a] += ti;
        }
      }
    }
  };
}

const KK_MAJOR = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const KK_MINOR = [6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

function pearson(a, b) {
  const n = a.length;
  let ma = 0, mb = 0;
  for (let i = 0; i < n; i++) { ma += a[i]; mb += b[i]; }
  ma /= n; mb /= n;
  let num = 0, da = 0, db = 0;
  for (let i = 0; i < n; i++) { const x = a[i] - ma, y = b[i] - mb; num += x * y; da += x * x; db += y * y; }
  return num / Math.sqrt(da * db + 1e-12);
}

function detectKey(x, sr) {
  const D = Math.max(1, Math.round(sr / 11025));
  const dsr = sr / D;
  const dl = Math.floor(x.length / D);
  const N = 8192;
  if (dl < N * 2) return { index: -1, confidence: 0 };
  const y = new Float32Array(dl);
  for (let i = 0; i < dl; i++) {
    let s = 0;
    for (let k = 0; k < D; k++) s += x[i * D + k];
    y[i] = s / D;
  }
  const fft = makeFFT(N);
  const re = new Float32Array(N), im = new Float32Array(N);
  const win = new Float32Array(N);
  for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (N - 1));
  // mapa bin → clase de altura y peso
  const binPc = new Int8Array(N / 2).fill(-1);
  const binW = new Float32Array(N / 2);
  for (let k = 1; k < N / 2; k++) {
    const f = k * dsr / N;
    if (f < 55 || f > 1800) continue;
    const p = 12 * Math.log2(f / 440) + 69;
    const r = Math.round(p);
    const d = Math.abs(p - r);
    if (d > 0.4) continue;
    binPc[k] = ((r % 12) + 12) % 12;
    binW[k] = 1 - d * 2.2;
  }
  const chroma = new Float64Array(12);
  const frame = new Float64Array(12);
  const totalFrames = Math.floor((dl - N) / N);
  const maxFrames = 260;
  const stride = Math.max(1, Math.floor(totalFrames / maxFrames));
  for (let fi = 0; fi < totalFrames; fi += stride) {
    const off = fi * N;
    let energy = 0;
    for (let i = 0; i < N; i++) { const v = y[off + i] * win[i]; re[i] = v; im[i] = 0; energy += v * v; }
    if (energy < 1e-4) continue;
    fft(re, im);
    frame.fill(0);
    for (let k = 1; k < N / 2; k++) {
      const pc = binPc[k];
      if (pc < 0) continue;
      const mag = Math.sqrt(re[k] * re[k] + im[k] * im[k]);
      frame[pc] += mag * binW[k];
    }
    let mx = 1e-12;
    for (let i = 0; i < 12; i++) if (frame[i] > mx) mx = frame[i];
    for (let i = 0; i < 12; i++) chroma[i] += frame[i] / mx;
  }
  const scores = [];
  for (let t = 0; t < 12; t++) {
    const rot = new Array(12);
    for (let i = 0; i < 12; i++) rot[i] = chroma[(i + t) % 12];
    scores.push({ index: t, s: pearson(rot, KK_MAJOR) });
    scores.push({ index: 12 + t, s: pearson(rot, KK_MINOR) });
  }
  scores.sort((a, b) => b.s - a.s);
  return { index: scores[0].index, confidence: Math.max(0, scores[0].s - scores[1].s) };
}
