/*
 * Pistas de demostración generadas por síntesis dentro del navegador.
 * Son originales de esta aplicación (sin muestras externas), por lo que se pueden
 * usar y distribuir libremente (dominio público / CC0).
 */

const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);

const SONGS = [
  {
    title: 'Amanecer',
    bpm: 122,
    bars: 48,
    bass: [33, 29, 36, 31],
    chords: [[57, 60, 64], [57, 60, 65], [55, 60, 64], [55, 59, 62]],
    clap: false,
  },
  {
    title: 'Corriente',
    bpm: 126,
    bars: 48,
    bass: [28, 36, 31, 38],
    chords: [[55, 59, 64], [55, 60, 64], [55, 59, 62], [54, 57, 62]],
    clap: true,
  },
];

/* Síntesis directa en JavaScript (más rápida y predecible que miles de nodos en OfflineAudioContext). */
function renderSong(song, sr = 44100) {
  const beat = 60 / song.bpm;
  const bar = beat * 4;
  const dur = song.bars * bar + 2;
  const N = Math.ceil(dur * sr);
  const L = new Float32Array(N), R = new Float32Array(N);
  let seed = 12345;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2147483648 - 1; };
  const add = (i, v, pan = 0) => { if (i >= 0 && i < N) { L[i] += v * (1 - Math.max(0, pan)); R[i] += v * (1 + Math.min(0, pan)); } };

  const kick = (t) => {
    const i0 = Math.round(t * sr), n = Math.round(0.4 * sr);
    let ph = 0;
    for (let k = 0; k < n; k++) {
      const x = k / sr;
      const f = 46 + 104 * Math.exp(-x / 0.028);
      ph += 2 * Math.PI * f / sr;
      const env = Math.min(1, x / 0.002) * Math.exp(-x / 0.11);
      add(i0 + k, Math.sin(ph) * env * 0.95);
    }
  };
  const hat = (t, open, level) => {
    const i0 = Math.round(t * sr), d = open ? 0.2 : 0.045, n = Math.round(d * sr * 1.3);
    let lp = 0;
    const pan = open ? 0.2 : -0.15;
    for (let k = 0; k < n; k++) {
      const w = rnd();
      lp += 0.55 * (w - lp);
      const hp = w - lp;
      add(i0 + k, hp * level * Math.exp(-k / sr / (d / 4.6)), pan);
    }
  };
  const svf = () => ({ low: 0, band: 0 });
  const svfStep = (s, x, fc, q) => {
    const f = 2 * Math.sin(Math.PI * Math.min(fc, sr / 6) / sr);
    s.low += f * s.band;
    const high = x - s.low - q * s.band;
    s.band += f * high;
    return s;
  };
  const clap = (t) => {
    const i0 = Math.round(t * sr), n = Math.round(0.22 * sr);
    const s = svf();
    for (let k = 0; k < n; k++) {
      const x = k / sr;
      let env = Math.exp(-x / 0.05);
      if (x < 0.033) env = Math.exp(-((x % 0.011)) / 0.003);
      svfStep(s, rnd(), 1400, 1.1);
      add(i0 + k, s.band * env * 0.55);
    }
  };
  const bass = (t, m, d) => {
    const i0 = Math.round(t * sr), n = Math.round(d * sr);
    const f = mtof(m + 12);
    const s = svf();
    let ph = 0;
    for (let k = 0; k < n; k++) {
      const x = k / sr;
      ph += f / sr; if (ph >= 1) ph -= 1;
      const saw = 2 * ph - 1;
      const sine = Math.sin(2 * Math.PI * ph);
      const fc = 220 + 680 * Math.exp(-x / (d * 0.35));
      svfStep(s, saw * 0.6 + sine * 0.5, fc, 0.35);
      const env = Math.min(1, x / 0.006) * Math.exp(-x / (d * 0.5));
      add(i0 + k, s.low * env * 0.42);
    }
  };
  const stab = (t, notes, d, level, cutoff, attack) => {
    const i0 = Math.round(t * sr), n = Math.round((d + 0.05) * sr);
    const phs = [];
    for (const nt of notes) for (const det of [-7, 7]) phs.push({ f: mtof(nt) * Math.pow(2, det / 1200), p: rnd() * 0.5 + 0.5 });
    const sl = svf(), sr2 = svf();
    for (let k = 0; k < n; k++) {
      const x = k / sr;
      let a = 0, b = 0;
      phs.forEach((o, j) => {
        o.p += o.f / sr; if (o.p >= 1) o.p -= 1;
        const v = 2 * o.p - 1;
        if (j % 2) b += v; else a += v;
      });
      svfStep(sl, a, cutoff, 0.7);
      svfStep(sr2, b, cutoff, 0.7);
      const env = Math.min(1, x / attack) * Math.exp(-Math.max(0, x - attack) / (d * 0.35));
      if (i0 + k < N) { L[i0 + k] += sl.low * env * level; R[i0 + k] += sr2.low * env * level; }
    }
  };

  for (let b = 0; b < song.bars; b++) {
    const t0 = b * bar;
    const ci = b % 4;
    const breakdown = b >= 24 && b < 32;
    const hasBass = b >= 8 && !breakdown && b < 44;
    const hasChords = b >= 16 && b < 44;
    for (let k = 0; k < 4; k++) {
      const t = t0 + k * beat;
      if (!breakdown) kick(t);
      hat(t + beat / 2, b >= 16 && !breakdown && k % 2 === 1, breakdown ? 0.1 : 0.2);
      if (b >= 4 && !breakdown) { hat(t + beat / 4, false, 0.07); hat(t + beat * 3 / 4, false, 0.07); }
      if (song.clap && (k === 1 || k === 3) && b >= 8 && !breakdown) clap(t);
      if (hasBass) bass(t + beat / 2, song.bass[ci], beat * 0.45);
    }
    if (hasChords && !breakdown) {
      stab(t0 + beat * 0.5, song.chords[ci], beat * 0.4, 0.09, 2200, 0.005);
      stab(t0 + beat * 2.5, song.chords[ci], beat * 0.4, 0.09, 2200, 0.005);
    }
    if (breakdown) stab(t0, song.chords[ci], bar * 1.05, 0.07, 1400, 0.4);
  }

  // normalizar a -1 dBFS
  let peak = 0;
  for (let i = 0; i < N; i++) { const a = Math.max(Math.abs(L[i]), Math.abs(R[i])); if (a > peak) peak = a; }
  const k = peak > 0 ? 0.89 / peak : 1;
  for (let i = 0; i < N; i++) { L[i] *= k; R[i] *= k; }
  return { numberOfChannels: 2, sampleRate: sr, length: N, getChannelData: (c) => (c ? R : L) };
}

export function encodeWav(buf) {
  const ch = buf.numberOfChannels, sr = buf.sampleRate, n = buf.length;
  const bytes = 44 + n * ch * 2;
  const ab = new ArrayBuffer(bytes);
  const dv = new DataView(ab);
  const w = (o, s) => { for (let i = 0; i < s.length; i++) dv.setUint8(o + i, s.charCodeAt(i)); };
  w(0, 'RIFF'); dv.setUint32(4, bytes - 8, true); w(8, 'WAVE');
  w(12, 'fmt '); dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, ch, true);
  dv.setUint32(24, sr, true); dv.setUint32(28, sr * ch * 2, true); dv.setUint16(32, ch * 2, true); dv.setUint16(34, 16, true);
  w(36, 'data'); dv.setUint32(40, n * ch * 2, true);
  const chans = []; for (let c = 0; c < ch; c++) chans.push(buf.getChannelData(c));
  let o = 44;
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < ch; c++) {
      const s = Math.max(-1, Math.min(1, chans[c][i]));
      dv.setInt16(o, s < 0 ? s * 0x8000 : s * 0x7fff, true);
      o += 2;
    }
  }
  return new Blob([ab], { type: 'audio/wav' });
}

/** Genera las pistas demo como objetos File listos para importar. */
export async function generateDemoFiles() {
  const files = [];
  for (const s of SONGS) {
    const buf = renderSong(s);
    await new Promise((r) => setTimeout(r, 0)); // dejar respirar a la interfaz
    const blob = encodeWav(buf);
    const f = new File([blob], `MAREA Demo - ${s.title} (${s.bpm} BPM).wav`, { type: 'audio/wav' });
    f.demo = true;
    files.push(f);
  }
  return files;
}
