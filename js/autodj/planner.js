/*
 * Planificador de transiciones del Auto DJ (funciones puras, sin audio ni DOM).
 *
 * Decide:
 *  - dónde empieza a sonar la pista entrante (primer compás con sonido),
 *  - dónde empieza la mezcla en la pista saliente (inicio de frase de 8 compases
 *    lo más tarde posible antes del final con sonido),
 *  - el estilo: mezcla con cambio de graves, filtro, eco o fundido,
 *  - cuántos compases dura y si se sincroniza el tempo.
 */
import { keysCompatible, keyName, wheelCode } from '../core/utils.js';

export const STYLES = {
  auto: 'Automático',
  blend: 'Mezcla larga (cambio de graves)',
  filter: 'Filtro',
  echo: 'Salida con eco',
  fade: 'Fundido',
};

export const STYLE_SHORT = { blend: 'Cambio de graves', filter: 'Filtro', echo: 'Eco', fade: 'Fundido' };

const THR = 0.08 * 255;

/** Inicio y final del sonido real (ignora silencios) a partir de la forma de onda. */
export function soundBounds(track, wave) {
  const dur = track.duration || 0;
  if (!wave?.data) return { start: 0, end: dur };
  const d = wave.data, bps = wave.binsPerSec, n = d.length / 4;
  let a = 0, b = n - 1;
  while (a < n && d[a * 4] < THR) a++;
  while (b > a && d[b * 4] < THR) b--;
  return { start: a / bps, end: Math.min(dur, (b + 1) / bps) };
}

/** Multiplicador (½, 1, 2) y % de tempo que necesita la pista entrante. */
export function tempoMatch(targetBpm, inBpm) {
  let best = { mult: 1, pitch: Infinity };
  for (const mult of [0.5, 1, 2]) {
    const pitch = (targetBpm / (inBpm * mult) - 1) * 100;
    if (Math.abs(pitch) < Math.abs(best.pitch)) best = { mult, pitch };
  }
  return best;
}

const pow2Down = (bars) => [32, 16, 8, 4, 2, 1].find((b) => b <= bars) || 1;

/**
 * @param o { outTrack, outWave, outEffBpm, outPos, outKey (efectivo), inTrack, inWave,
 *            bars (8|16|32), style ('auto'|...), maxPitch (%), now (bool: mezclar ya) }
 */
export function planTransition(o) {
  const { outTrack, inTrack } = o;
  const outB0 = soundBounds(outTrack, o.outWave);
  // «tiempo por canción»: adelantar el final útil de la saliente
  const outB = { start: outB0.start, end: Math.min(outB0.end, o.limitEnd ?? Infinity) };
  const inB = soundBounds(inTrack, o.inWave);
  const notes = [];
  const haveBpm = outTrack.bpm > 0 && inTrack.bpm > 0;
  const compatible = keysCompatible(o.outKey, inTrack.keyIndex);
  const keyKnown = o.outKey >= 0 && inTrack.keyIndex >= 0;

  let style = o.style || 'auto';
  let sync = haveBpm;
  let match = haveBpm ? tempoMatch(o.outEffBpm, inTrack.bpm) : { mult: 1, pitch: 0 };

  if (!haveBpm) {
    style = 'fade';
    sync = false;
    notes.push('Sin BPM fiable: fundido sin sincronizar.');
  } else if (Math.abs(match.pitch) > o.maxPitch) {
    if (style !== 'fade') style = 'echo';
    sync = false;
    notes.push(`Los tempos están muy lejos (${match.pitch.toFixed(1)} %): entrada limpia tras un eco, sin estirar la canción.`);
  } else if (style === 'auto') {
    if (!keyKnown || compatible) style = 'blend';
    else { style = 'filter'; notes.push('Tonos poco compatibles: mezcla corta con filtros para que no choquen.'); }
  }
  if (style === 'fade') sync = false;
  if (style === 'echo' && Math.abs(match.pitch) <= o.maxPitch) sync = true;

  // ---- duración en compases ----
  let bars = o.bars || 16;
  if (style === 'filter') bars = Math.min(bars, 8);
  if (style === 'echo') bars = 3; // 1 compás de eco + 2 de entrada
  const outBar = haveBpm ? 240 / outTrack.bpm : 0; // segundos de pista por compás
  const inBar = inTrack.bpm > 0 ? 240 / inTrack.bpm : 0;

  // ---- punto de entrada de la pista nueva ----
  let inPoint = 0;
  if (inBar) {
    const fb = inTrack.firstBeat || 0;
    inPoint = fb + Math.floor((inB.start - fb) / inBar + 1e-6) * inBar;
    while (inPoint < -0.02) inPoint += inBar;
    inPoint = Math.max(0, inPoint);
  } else inPoint = inB.start;

  // ---- inicio de la mezcla en la pista saliente ----
  const lead = 2.5; // segundos mínimos para preparar la entrada
  let mixStart, mixLen;
  if (style === 'fade' || !outBar) {
    mixLen = Math.min(10, Math.max(4, (outB.end - o.outPos) * 0.5));
    mixStart = o.now ? o.outPos + 1 : Math.max(o.outPos + lead, outB.end - mixLen);
  } else {
    const fb = outTrack.firstBeat || 0;
    // frases de 8 compases; si el «tiempo por canción» recorta, se afina a 4 compases
    const phrase = (outB.end < outB0.end - 0.5 ? 4 : 8) * outBar;
    mixLen = bars * outBar;
    if (o.maxMixSec && mixLen > o.maxMixSec && style !== 'echo') { bars = Math.max(4, pow2Down(Math.floor(o.maxMixSec / outBar))); mixLen = bars * outBar; }
    const inAvail = (inB.end - inPoint) * 0.6; // no usar más de la pista nueva de lo razonable
    if (mixLen > inAvail && style !== 'echo') { bars = pow2Down(Math.floor(inAvail / outBar)); mixLen = bars * outBar; }
    if (!o.now) {
      mixStart = fb + Math.floor((outB.end - mixLen - fb) / phrase) * phrase;
      if (mixStart < o.outPos + lead) mixStart = null;
    }
    if (o.now || mixStart == null) {
      // siguiente compás disponible y una duración que quepa
      mixStart = fb + Math.ceil((o.outPos + (o.now ? 1.2 : lead) - fb) / outBar) * outBar;
      const room = Math.floor((outB0.end - mixStart) / outBar);
      if (style !== 'echo') {
        bars = pow2Down(Math.min(bars, Math.max(1, room)));
        mixLen = bars * outBar;
      }
      if (!o.now && outB.end >= outB0.end) notes.push('Queda poco de la canción actual: mezcla más corta.');
    }
  }
  const startOffset = style === 'echo' ? outBar : 0; // la entrante arranca tras el compás de eco

  return {
    style,
    bars: style === 'fade' ? 0 : bars,
    sync,
    pitch: sync ? match.pitch : 0,
    mult: match.mult,
    mixStart,
    mixLen,
    inStartOut: mixStart + startOffset, // posición de la saliente cuando entra la nueva
    inPoint,
    compatible: keyKnown ? compatible : null,
    outKeyLabel: o.outKey >= 0 ? `${keyName(o.outKey)} (${wheelCode(o.outKey)})` : '—',
    inKeyLabel: inTrack.keyIndex >= 0 ? `${keyName(inTrack.keyIndex)} (${wheelCode(inTrack.keyIndex)})` : '—',
    notes,
  };
}

/** Puntuación para el orden inteligente: tempo cercano y tono compatible. */
export function compatScore(cur, effBpm, effKey, cand) {
  let s = 0;
  if (effBpm && cand.bpm) {
    const p = Math.abs(tempoMatch(effBpm, cand.bpm).pitch);
    s += Math.max(0, 10 - p * 1.25);
  }
  if (keysCompatible(effKey, cand.keyIndex)) s += 6;
  return s;
}
