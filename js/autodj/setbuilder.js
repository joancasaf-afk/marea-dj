/*
 * Constructor de sesiones DJ.
 *  - smartOrder: ordena las canciones para que cada transición sea lo más limpia posible
 *    (tempo cercano y tonos compatibles), con un recorrido voraz + mejora 2-opt.
 *  - buildSet: planifica TODAS las transiciones de antemano (mismo planificador que el Auto DJ).
 *  - renderMix: exporta la sesión completa como una única mezcla continua (WAV), renderizada
 *    sin conexión con precisión de muestra: tempo igualado, cambio de graves, filtros, eco y crossfade.
 */
import { planTransition, tempoMatch, soundBounds, automation, bridgeTempo, STYLE_SHORT } from './planner.js';
import { keysCompatible, shiftKey } from '../core/utils.js';

// ---------- Orden ----------
export function pairCost(a, b) {
  let c = 0;
  if (a.bpm && b.bpm) c += Math.abs(tempoMatch(a.bpm, b.bpm).pitch);
  else c += 8;
  if (a.keyIndex >= 0 && b.keyIndex >= 0) c += keysCompatible(a.keyIndex, b.keyIndex) ? 0 : 3.5;
  return c;
}

export function smartOrder(tracks) {
  if (tracks.length < 3) return tracks.slice();
  const [first, ...rest] = tracks;
  const order = [first];
  const left = new Set(rest);
  while (left.size) {
    const last = order[order.length - 1];
    let best = null, bc = Infinity;
    for (const t of left) { const c = pairCost(last, t); if (c < bc) { bc = c; best = t; } }
    order.push(best);
    left.delete(best);
  }
  const total = (o) => { let s = 0; for (let i = 1; i < o.length; i++) s += pairCost(o[i - 1], o[i]); return s; };
  let cur = total(order), improved = true, guard = 0;
  while (improved && guard++ < 60) {
    improved = false;
    for (let i = 1; i < order.length - 1; i++) {
      for (let j = i + 1; j < order.length; j++) {
        const o2 = [...order.slice(0, i), ...order.slice(i, j + 1).reverse(), ...order.slice(j + 1)];
        const c2 = total(o2);
        if (c2 < cur - 1e-9) { order.splice(0, order.length, ...o2); cur = c2; improved = true; }
      }
    }
  }
  return order;
}

// ---------- Calidad de una transición ----------
export function quality(p) {
  let s = 5;
  const why = [];
  const ap = Math.abs(p.pitch || 0);
  if (p.style === 'fade') { s = 2; why.push('sin BPM fiable: fundido'); }
  else if (p.style === 'echo') { s = 3; why.push('tempos muy distintos: salida con eco'); }
  else if (p.bridge) { s -= 1; why.push(`tempos lejanos: puente de tempo (${p.bridge > 0 ? '+' : ''}${p.bridge} % y ${ap.toFixed(1)} %)`); }
  else if (ap > 6) { s -= 2; why.push(`mucho cambio de tempo (${ap.toFixed(1)} %)`); }
  else if (ap > 3) { s -= 1; why.push(`cambio de tempo moderado (${ap.toFixed(1)} %)`); }
  else why.push(ap < 0.5 ? 'mismo tempo' : `tempos casi iguales (${ap.toFixed(1)} %)`);
  if (p.compatible === false) { s -= 1; why.push('tonos poco compatibles'); }
  else if (p.compatible === true) why.push('tonos compatibles');
  return { stars: Math.max(1, Math.min(5, s)), why };
}

const startPoint = (t) => Math.max(0, t.cuePoint ?? (t.firstBeat > 0 ? t.firstBeat : 0));

/**
 * tracks: pistas analizadas en orden; waves: {id: forma de onda}
 * opts: { bars, style, songLen (s, 0 = entera), tempoReturn, overrides: {'a>b': {style, bars}} }
 */
export function buildSet(tracks, waves, opts) {
  const items = [];
  let rateIn = 1;
  let entry = tracks.length ? startPoint(tracks[0]) : 0;
  let prev = null; // {plan, rateOut}
  for (let i = 0; i < tracks.length; i++) {
    const t = tracks[i], next = tracks[i + 1];
    // posición de la pista cuando termina su mezcla de entrada (para saber si da tiempo a volver al tempo)
    const inEndPos = prev ? entry + ((prev.plan.mixStart + prev.plan.mixLen) - prev.plan.inStartOut) / prev.rateOut * rateIn : entry;
    const item = { track: t, entry, rateIn, inEndPos };
    if (next) {
      const ov = opts.overrides?.[`${t.id}>${next.id}`] || {};
      const mk = (rOut) => planTransition({
        outTrack: t, outWave: waves[t.id], outEffBpm: (t.bpm || 0) * rOut, outPos: inEndPos,
        outKey: t.keyIndex >= 0 ? shiftKey(t.keyIndex, 12 * Math.log2(rOut)) : -1,
        inTrack: next, inWave: waves[next.id],
        bars: ov.bars || opts.bars, style: ov.style || opts.style, maxPitch: 8, now: false,
        limitEnd: opts.songLen ? entry + opts.songLen * rOut : Infinity,
        maxMixSec: opts.songLen ? opts.songLen * 0.45 * rOut : 0,
      });
      let rateOut = i > 0 && opts.tempoReturn ? 1 : rateIn;
      let plan = mk(rateOut);
      // si no queda sitio para volver al tempo original antes de la siguiente mezcla, se mantiene
      if (rateOut !== rateIn && plan.mixStart - inEndPos < 8 * 240 / (t.bpm || 120)) { rateOut = rateIn; plan = mk(rateOut); }
      // tempos demasiado lejos: en vez de cortar con eco, la saliente se acerca poco a poco al tempo
      // de la nueva antes de la mezcla («puente de tempo») y la mezcla larga sigue siendo posible
      const st = ov.style || opts.style;
      if (plan.style === 'echo' && st !== 'echo' && st !== 'fade') {
        const br = bridgeTempo(t.bpm, next.bpm, 8);
        if (br) {
          const r2 = br.target / t.bpm;
          const p2 = mk(r2);
          if (p2.sync && p2.style !== 'echo' && p2.mixStart - inEndPos >= 12 * 240 / t.bpm) {
            rateOut = r2; plan = p2;
            plan.bridge = Math.round(br.outPitch * 10) / 10;
            plan.notes.push(`Tempos lejanos: la canción que sale se acerca poco a poco (${plan.bridge > 0 ? '+' : ''}${plan.bridge} %) antes de mezclar.`);
          }
        }
      }
      item.rateOut = rateOut;
      item.plan = plan;
      item.quality = quality(plan);
      item.override = ov;
      prev = { plan, rateOut };
      rateIn = plan.sync ? ((t.bpm * rateOut) / (next.bpm * plan.mult)) : 1;
      entry = plan.inPoint;
    } else {
      item.rateOut = i > 0 && opts.tempoReturn ? 1 : rateIn;
    }
    items.push(item);
  }
  return { items };
}

// ---------- Línea de tiempo real (para exportar) ----------
/** Calcula, en segundos reales, cuándo empieza cada canción, sus rampas de tempo y sus mezclas. */
export function timeline(set, waves) {
  const its = set.items;
  const T = [];
  let start = 0;
  for (let i = 0; i < its.length; i++) {
    const it = its[i];
    const prevT = T[i - 1];
    const rIn = it.rateIn, rOut = it.rateOut;
    const bar = 240 / (it.track.bpm || 120);
    // fin de la mezcla de entrada (en tiempo real) y rampa de tempo
    const inEnd = prevT ? prevT.E : start;
    const posAtInEnd = it.entry + (inEnd - start) * rIn;
    let R = 0;
    const target = it.plan ? it.plan.mixStart : null;
    if (rIn !== rOut) {
      const D = (target ?? posAtInEnd + 32 * bar) - posAtInEnd;
      R = Math.max(0, Math.min(32 * bar / ((rIn + rOut) / 2), (D / ((rIn + rOut) / 2)) * 0.7));
    }
    const rampDist = R * (rIn + rOut) / 2;
    const s0 = start;
    const timeAtPos = (pos) => {
      if (pos <= posAtInEnd) return s0 + (pos - it.entry) / rIn;
      if (pos <= posAtInEnd + rampDist && R > 0) {
        // resolver pos = posAtInEnd + rIn*τ + (rOut-rIn)/(2R)*τ²
        const a = (rOut - rIn) / (2 * R), b = rIn, c = posAtInEnd - pos;
        const tau = Math.abs(a) < 1e-12 ? -c / b : (-b + Math.sqrt(Math.max(0, b * b - 4 * a * c))) / (2 * a);
        return inEnd + tau;
      }
      return inEnd + R + (pos - posAtInEnd - rampDist) / rOut;
    };
    const entryT = { start, entry: it.entry, rIn, rOut, inEnd, R, posAtInEnd, rampDist, timeAtPos };
    if (it.plan) {
      entryT.M = timeAtPos(it.plan.mixStart);
      entryT.E = entryT.M + it.plan.mixLen / rOut;
      entryT.nextStart = timeAtPos(it.plan.inStartOut);
      entryT.stop = entryT.E;
    } else {
      const b = soundBounds(it.track, waves[it.track.id]);
      let endPos = b.end;
      if (set.opts?.songLen) endPos = Math.min(endPos, it.entry + set.opts.songLen * rOut + 8 * bar);
      entryT.stop = timeAtPos(endPos);
      entryT.fadeOut = Math.min(6, (entryT.stop - start) * 0.2);
    }
    T.push(entryT);
    if (it.plan) start = entryT.nextStart;
  }
  return T;
}

/** posición de pista en el instante real τ */
function posAt(t, tau) {
  const dt = tau - t.start;
  if (tau <= t.inEnd) return t.entry + dt * t.rIn;
  const u = tau - t.inEnd;
  if (t.R > 0 && u <= t.R) return t.posAtInEnd + t.rIn * u + (t.rOut - t.rIn) / (2 * t.R) * u * u;
  return t.posAtInEnd + t.rampDist + (u - t.R) * t.rOut;
}
function rateAt(t, tau) {
  if (tau <= t.inEnd) return t.rIn;
  const u = tau - t.inEnd;
  if (t.R > 0 && u <= t.R) return t.rIn + (t.rOut - t.rIn) * u / t.R;
  return t.rOut;
}

const eqDb = (v) => (v <= -0.98 ? -60 : v < 0 ? v * 26 : v * 6);
const lpHz = (v, nyq) => (v < -0.02 ? 20000 * Math.pow(70 / 20000, (Math.abs(v) - 0.02) / 0.98) : nyq);
const hpHz = (v) => (v > 0.02 ? 20 * Math.pow(9000 / 20, (v - 0.02) / 0.98) : 10);

/**
 * Exporta la sesión como un único WAV estéreo de 16 bits.
 * getBuffer(trackId) → Promise<AudioBuffer>; onProgress(0..1)
 */
export async function renderMix(set, waves, getBuffer, { sampleRate = 44100, onProgress } = {}) {
  const its = set.items;
  const T = timeline(set, waves);
  const total = T[T.length - 1].stop;
  // ventanas: de una mezcla a la siguiente
  const cuts = [0, ...T.filter((t) => t.M != null).map((t) => t.M), total];
  const parts = [];
  let samplesWritten = 0;
  const cache = new Map();
  const need = async (id) => { if (!cache.has(id)) cache.set(id, await getBuffer(id)); return cache.get(id); };
  const RES = 0.01; // resolución de la automatización (10 ms)

  for (let w = 0; w < cuts.length - 1; w++) {
    const W0 = cuts[w], W1 = cuts[w + 1];
    const len = Math.round((W1 - W0) * sampleRate);
    if (len <= 0) continue;
    const ctx = new OfflineAudioContext(2, len, sampleRate);
    const nyq = sampleRate / 2 - 100;
    const bus = ctx.createGain();
    const lim = ctx.createDynamicsCompressor();
    lim.threshold.value = -1.5; lim.knee.value = 0; lim.ratio.value = 20; lim.attack.value = 0.002; lim.release.value = 0.12;
    bus.connect(lim).connect(ctx.destination);
    const nPts = Math.max(2, Math.ceil((W1 - W0) / RES) + 1);
    const curve = (fn) => { const a = new Float32Array(nPts); for (let k = 0; k < nPts; k++) a[k] = fn(W0 + Math.min(W1 - W0, k * RES)); return a; };

    for (let i = 0; i < its.length; i++) {
      const t = T[i];
      const a = Math.max(W0, t.start), b = Math.min(W1, t.stop);
      if (b <= a) continue;
      const it = its[i];
      const buf = await need(it.track.id);
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const ag = ctx.createGain(); ag.gain.value = Math.pow(10, (it.track.gainDb || 0) / 20);
      const low = ctx.createBiquadFilter(); low.type = 'lowshelf'; low.frequency.value = 200;
      const mid = ctx.createBiquadFilter(); mid.type = 'peaking'; mid.frequency.value = 1000; mid.Q.value = 0.7;
      const high = ctx.createBiquadFilter(); high.type = 'highshelf'; high.frequency.value = 3500;
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 0.9;
      const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.Q.value = 0.9;
      const xg = ctx.createGain();
      src.connect(ag).connect(low).connect(mid).connect(high).connect(lp).connect(hp).connect(xg).connect(bus);
      // papel de la canción en cada instante: entrante de la mezcla anterior o saliente de la suya
      const role = (tau) => {
        const pt = T[i - 1];
        if (pt && pt.M != null && tau >= pt.M && tau <= pt.E) {
          const pr = its[i - 1].plan;
          return { side: 'in', o: automation(pr, (tau - pt.M) / (pt.E - pt.M)) };
        }
        if (t.M != null && tau >= t.M) {
          const pr = it.plan;
          return { side: 'out', o: automation(pr, Math.min(1, (tau - t.M) / (t.E - t.M))), style: pr.style };
        }
        return null;
      };
      const val = (key, tau) => {
        const r = role(tau);
        if (!r) return 0;
        const o = r.o;
        if (key === 'gain') return r.side === 'in' ? Math.sin(o.x * Math.PI / 2) : Math.cos(o.x * Math.PI / 2);
        if (key === 'low') return r.side === 'in' ? o.inLow : (o.kill ? -1 : o.outLow);
        if (key === 'mid') return r.side === 'in' ? o.inMid : (o.kill ? -1 : o.outMid);
        if (key === 'high') return r.side === 'in' ? o.inHigh : (o.kill ? -1 : o.outHigh);
        if (key === 'filter') return r.side === 'in' ? o.inFilter : o.outFilter;
        return 0;
      };
      const fadeOut = (tau) => (t.fadeOut && tau > t.stop - t.fadeOut ? Math.max(0, (t.stop - tau) / t.fadeOut) : 1);
      xg.gain.setValueCurveAtTime(curve((tau) => (role(tau) ? val('gain', tau) : 1) * fadeOut(tau)), 0, W1 - W0);
      low.gain.setValueCurveAtTime(curve((tau) => eqDb(val('low', tau))), 0, W1 - W0);
      mid.gain.setValueCurveAtTime(curve((tau) => eqDb(val('mid', tau))), 0, W1 - W0);
      high.gain.setValueCurveAtTime(curve((tau) => eqDb(val('high', tau))), 0, W1 - W0);
      lp.frequency.setValueCurveAtTime(curve((tau) => Math.min(nyq, lpHz(val('filter', tau), nyq))), 0, W1 - W0);
      hp.frequency.setValueCurveAtTime(curve((tau) => hpHz(val('filter', tau))), 0, W1 - W0);
      // eco de salida (estilo «echo»): envío post-EQ, la cola sigue al cortar la canción
      if (it.plan?.style === 'echo' && t.M != null && t.M < W1) {
        const send = ctx.createGain(), dl = ctx.createDelay(4), fb = ctx.createGain(), fhp = ctx.createBiquadFilter(), flp = ctx.createBiquadFilter(), wet = ctx.createGain();
        fhp.type = 'highpass'; fhp.frequency.value = 280; flp.type = 'lowpass'; flp.frequency.value = 2800;
        dl.delayTime.value = Math.min(3.9, 0.5 * 60 / (it.track.bpm * t.rOut || 120));
        fb.gain.value = 0.55; wet.gain.value = 0.75;
        hp.connect(send).connect(dl).connect(wet).connect(xg);
        dl.connect(fhp).connect(flp).connect(fb).connect(dl);
        send.gain.setValueCurveAtTime(curve((tau) => { const r = role(tau); return r && r.side === 'out' && r.o.echo ? 1 : 0; }), 0, W1 - W0);
      }
      // velocidad: exacta, con eventos (constantes y rampas lineales)
      const when = a - W0;
      const offset = posAt(t, a);
      src.playbackRate.setValueAtTime(rateAt(t, a), when);
      if (t.R > 0 && t.inEnd + t.R > a) {
        if (t.inEnd > a) src.playbackRate.setValueAtTime(t.rIn, t.inEnd - W0);
        src.playbackRate.linearRampToValueAtTime(t.rOut, t.inEnd + t.R - W0);
      }
      src.start(when, Math.max(0, offset));
      src.stop(b - W0 + 0.005);
    }
    const out = await ctx.startRendering();
    const L = out.getChannelData(0), Rc = out.getChannelData(1);
    const pcm = new Int16Array(len * 2);
    for (let k = 0; k < len; k++) {
      const l = Math.max(-1, Math.min(1, L[k])), r = Math.max(-1, Math.min(1, Rc[k]));
      pcm[2 * k] = l < 0 ? l * 0x8000 : l * 0x7fff;
      pcm[2 * k + 1] = r < 0 ? r * 0x8000 : r * 0x7fff;
    }
    parts.push(pcm);
    samplesWritten += len;
    // liberar las pistas que ya no se usan
    for (const [id] of cache) {
      const idx = its.findIndex((x) => x.track.id === id);
      if (idx >= 0 && T[idx].stop < W1) cache.delete(id);
    }
    onProgress?.((w + 1) / (cuts.length - 1));
  }
  const header = new ArrayBuffer(44);
  const dv = new DataView(header);
  const ws = (o, s) => { for (let i = 0; i < s.length; i++) dv.setUint8(o + i, s.charCodeAt(i)); };
  const dataBytes = samplesWritten * 4;
  ws(0, 'RIFF'); dv.setUint32(4, 36 + dataBytes, true); ws(8, 'WAVE');
  ws(12, 'fmt '); dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 2, true);
  dv.setUint32(24, sampleRate, true); dv.setUint32(28, sampleRate * 4, true); dv.setUint16(32, 4, true); dv.setUint16(34, 16, true);
  ws(36, 'data'); dv.setUint32(40, dataBytes, true);
  return { blob: new Blob([header, ...parts], { type: 'audio/wav' }), seconds: samplesWritten / sampleRate, timeline: T };
}

export function describe(item, next) {
  const p = item.plan;
  return `${STYLE_SHORT[p.style]}${p.bars ? ` · ${p.bars} compases` : ''}`;
}
