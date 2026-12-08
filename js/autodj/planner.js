/*
 * Planificador de transiciones del Auto DJ (funciones puras, sin audio ni DOM).
 *
 * Mezcla como lo haría un DJ:
 *  - Lee la estructura de las dos canciones (structure.js): dónde cae el «1» de cada compás,
 *    dónde empiezan las frases de 8 compases y cuánto dura la intro de la canción nueva.
 *  - La canción nueva entra en un «1» y su arranque fuerte («drop») cae justo en el cambio
 *    de graves, que a su vez coincide con el inicio de una frase de la canción que sale.
 *  - Si la canción nueva tiene intro larga → mezcla larga; si empieza a tope (pop, reggaetón,
 *    con voz desde el principio) → mezcla corta de 2 compases, para que no se pisen las voces.
 *  - Tempos muy distintos → salida con eco y entrada limpia; sin BPM → fundido.
 * La automatización (automation) es la misma en directo y en la exportación a WAV.
 */
import { keysCompatible, keyName, wheelCode } from '../core/utils.js';
import { soundBounds } from './bounds.js';
import { trackStructure } from './structure.js';

export { soundBounds };

export const STYLES = {
  auto: 'Automático',
  blend: 'Mezcla larga (cambio de graves)',
  filter: 'Filtro',
  echo: 'Salida con eco',
  fade: 'Fundido',
};

export const STYLE_SHORT = { blend: 'Cambio de graves', filter: 'Filtro', echo: 'Eco', fade: 'Fundido' };

/** Multiplicador (½, 1, 2) y % de tempo que necesita la pista entrante. */
export function tempoMatch(targetBpm, inBpm) {
  let best = { mult: 1, pitch: Infinity };
  for (const mult of [0.5, 1, 2]) {
    const pitch = (targetBpm / (inBpm * mult) - 1) * 100;
    if (Math.abs(pitch) < Math.abs(best.pitch)) best = { mult, pitch };
  }
  return best;
}

/**
 * «Puente de tempo»: si dos canciones están demasiado lejos de tempo para igualarlas solo con la
 * entrante, la saliente se acerca poco a poco antes de la mezcla y la entrante recorre el resto.
 * Devuelve el BPM de encuentro (cada una se mueve como mucho el 90 % del rango) o null si no es posible.
 */
export function bridgeTempo(outBpm, inBpm, maxPitch = 8) {
  if (!(outBpm > 0 && inBpm > 0)) return null;
  const lim = (maxPitch * 0.9) / 100;
  let best = null;
  for (const mult of [0.5, 1, 2]) {
    const b = inBpm * mult;
    const target = Math.sqrt(outBpm * b);
    const dev = Math.max(Math.abs(target / outBpm - 1), Math.abs(target / b - 1));
    if (dev <= lim && (!best || dev < best.dev)) best = { target, dev, mult, outPitch: (target / outBpm - 1) * 100 };
  }
  return best;
}

const pow2Down = (bars) => [32, 16, 8, 4, 2, 1].find((b) => b <= bars) || 1;

/**
 * @param o { outTrack, outWave, outEffBpm, outPos, outKey (efectivo), inTrack, inWave,
 *            bars (máx. compases), style ('auto'|...), maxPitch (%), now (bool: mezclar ya),
 *            limitEnd (s de la saliente), maxMixSec }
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
  const match = haveBpm ? tempoMatch(o.outEffBpm, inTrack.bpm) : { mult: 1, pitch: 0 };

  if (!haveBpm) {
    style = 'fade';
    sync = false;
    notes.push('Sin BPM fiable: fundido sin sincronizar.');
  } else if (Math.abs(match.pitch) > o.maxPitch) {
    if (style !== 'fade') style = 'echo';
    sync = false;
    notes.push(`Los tempos están muy lejos (${match.pitch.toFixed(1)} %): salida con eco y entrada limpia, sin estirar la canción.`);
  } else if (style === 'auto') {
    if (!keyKnown || compatible) style = 'blend';
    else { style = 'filter'; notes.push('Tonos poco compatibles: mezcla corta con filtros para que no choquen.'); }
  }
  if (style === 'fade') sync = false;
  if (style === 'echo' && Math.abs(match.pitch) <= o.maxPitch) sync = true;

  const So = haveBpm ? trackStructure(outTrack, o.outWave) : null;
  const Si = inTrack.bpm > 0 ? trackStructure(inTrack, o.inWave) : null;
  const outBar = haveBpm ? 240 / outTrack.bpm : 0; // segundos de pista por compás
  const maxBars = o.bars || 16;

  // ---- entrada de la canción nueva: el «1» del primer compás con sonido ----
  let inPoint, k0 = 0, introBars = 8;
  if (Si) {
    k0 = Si.barAt(inB.start + 0.06);
    while (Si.barStart(k0) < -0.02) k0++;
    inPoint = Math.max(0, Si.barStart(k0));
    const drop = Si.firstFullBar(k0);
    introBars = drop < 0 ? 8 : drop - k0;
  } else if (inTrack.bpm > 0) {
    const inBar = 240 / inTrack.bpm, fb = inTrack.firstBeat || 0;
    inPoint = Math.max(0, fb + Math.floor((inB.start - fb) / inBar + 1e-6) * inBar);
  } else inPoint = inB.start;

  // ---- cuántos compases suena la nueva antes del cambio de graves (pre) y cuántos tarda en irse la vieja (post) ----
  let pre, post;
  if (style === 'echo') { pre = 2; post = 2; } // 2 compases de salida (filtro + eco) y la cola del eco
  else if (style === 'fade' || !outBar) { pre = 0; post = 0; }
  else {
    const cap = style === 'filter' ? Math.min(8, maxBars) : maxBars;
    if (introBars >= 2) pre = Math.min(introBars, cap);
    else { pre = 2; notes.push('La canción nueva arranca a tope: mezcla corta para que no se pisen las voces.'); }
    if (pre > 4 && pre !== introBars) pre = pow2Down(pre);
    // la saliente se va en 3-4 compases (con sus voces fuera enseguida), no de golpe en 2
    post = pre >= 4 ? 4 : 3;
    if (maxBars <= 4) { pre = Math.min(pre, Math.max(1, maxBars - 2)); post = Math.min(post, 2); }
  }
  // la nueva no debe gastar más de lo razonable de sí misma
  if (Si && pre + post > 0 && style !== 'echo') {
    const inAvailBars = Math.floor(((inB.end - inPoint) * 0.6) / (240 / inTrack.bpm));
    while (pre + post > inAvailBars && pre > 1) { pre = pre > 4 ? pow2Down(pre - 1) : pre - 1; if (post > 2 && pre < 8) post = 2; }
  }
  if (o.maxMixSec && outBar && style !== 'echo') {
    while ((pre + post) * outBar > o.maxMixSec && pre > 2) { pre = pow2Down(pre - 1); if (pre < 8) post = 2; }
  }
  // si la intro es más larga que la mezcla, la nueva entra más tarde para que su «drop» siga cayendo en el cambio
  if (Si && style !== 'fade') {
    const drop = Si.firstFullBar(k0);
    if (style === 'echo') {
      // corte limpio: tras el eco, la nueva tiene que entrar con fuerza. Si su intro es floja se entra
      // directamente en el arranque; si tiene cuerpo y es larga, 4 compases antes.
      if (drop > k0) {
        let e = 0; for (let k = k0; k < drop; k++) e += Si.E[k];
        const weak = e / (drop - k0) < 0.6 * Si.full;
        if (weak) k0 = drop; else if (drop > k0 + 8) k0 = drop - 4;
        inPoint = Si.barStart(k0);
      }
    } else if (drop > k0 + pre) { k0 = drop - pre; inPoint = Si.barStart(k0); }
  }

  // ---- dónde se hace el cambio en la canción que sale ----
  let mixStart, mixLen, swapT = null;
  const lead = 2.5; // segundos mínimos para preparar la entrada
  if (style === 'fade' || !outBar) {
    mixLen = Math.min(10, Math.max(4, (outB.end - o.outPos) * 0.5));
    mixStart = o.now ? o.outPos + 1 : Math.max(o.outPos + lead, outB.end - mixLen);
  } else {
    const barStart = So ? So.barStart : (k) => (outTrack.firstBeat || 0) + k * outBar;
    const barAt = So ? So.barAt : (t) => Math.floor((t - (outTrack.firstBeat || 0)) / outBar + 1e-6);
    const minStart = o.outPos + (o.now ? 1.2 : lead);
    const fits = (k) => barStart(k) - pre * outBar >= minStart - 1e-6 && barStart(k) + post * outBar <= outB.end + 0.25;
    let kS = null;
    const limited = outB.end < outB0.end - 0.5;
    if (!o.now && limited && So) {
      // con «tiempo por canción» el final es orientativo: mejor salir en un cambio de sección
      // (fin de estribillo, entrada de un puente…) que a mitad de estribillo; hasta 8 compases de margen
      const soft = outB.end, hardEnd = Math.min(outB0.end, soft + 8 * outBar);
      const fitsSoft = (k) => barStart(k) - pre * outBar >= minStart - 1e-6 && barStart(k) + post * outBar <= hardEnd + 0.25;
      let bestD = Infinity;
      for (let k = barAt(soft) - 12; k <= barAt(hardEnd); k++) {
        if (!So.isHalfPhrase(k) || !So.isSection(k) || !fitsSoft(k)) continue;
        const dd = Math.abs(barStart(k) + post * outBar - soft);
        if (dd < bestD) { bestD = dd; kS = k; }
      }
    }
    if (!o.now && kS == null) {
      // la frase más tardía en la que cabe: primero frases de 8 compases, luego de 4, luego cualquier compás
      const kMax = barAt(outB.end);
      const kMin = barAt(minStart) + pre;
      for (const ok of [So ? So.isPhrase : (k) => k % 8 === 0, So ? So.isHalfPhrase : (k) => k % 4 === 0, () => true]) {
        for (let k = kMax; k >= kMin; k--) if (ok(k) && fits(k)) { kS = k; break; }
        if (kS != null) break;
      }
    }
    if (kS == null) {
      // mezclar ya, o queda poco: el siguiente compás disponible, acortando si hace falta
      const kFirst = barAt(minStart - 1e-6) + 1;
      const room = Math.floor((outB0.end - barStart(kFirst)) / outBar);
      if (room < pre + post) {
        const total = pow2Down(Math.max(2, room));
        post = total >= 8 ? 4 : Math.min(2, total - 1) || 1;
        pre = Math.max(1, total - post);
        if (style === 'echo') { pre = room >= 4 ? 2 : 1; post = 2; }
      }
      kS = kFirst + pre;
      if (!o.now && outB.end >= outB0.end) notes.push('Queda poco de la canción actual: mezcla más corta.');
    }
    swapT = barStart(kS);
    mixStart = swapT - pre * outBar;
    mixLen = (pre + post) * outBar;
  }
  const startOffset = style === 'echo' ? pre * outBar : 0; // la entrante arranca en el «1» tras la salida con eco
  const bars = style === 'fade' ? 0 : pre + post;

  return {
    style,
    bars,
    pre,
    post,
    swapAt: bars ? pre / bars : 0.5,
    sync,
    pitch: sync ? match.pitch : 0,
    mult: match.mult,
    mixStart,
    mixLen,
    inStartOut: mixStart + startOffset, // posición de la saliente cuando entra la nueva
    inPoint,
    introBars,
    compatible: keyKnown ? compatible : null,
    outKeyLabel: o.outKey >= 0 ? `${keyName(o.outKey)} (${wheelCode(o.outKey)})` : '—',
    inKeyLabel: inTrack.keyIndex >= 0 ? `${keyName(inTrack.keyIndex)} (${wheelCode(inTrack.keyIndex)})` : '—',
    notes,
  };
}

/**
 * Movimientos de la mesa en el instante p (0..1) de la mezcla. Misma curva en directo y al exportar.
 * x: crossfader de 0 (saliente) a 1 (entrante); EQ y filtro en la escala de los controles (-1..1).
 */
export function automation(plan, p) {
  const style = plan.style, bars = Math.max(1, plan.bars || 1);
  const o = { x: p, outLow: 0, inLow: 0, outMid: 0, inMid: 0, outHigh: 0, inHigh: 0, outFilter: 0, inFilter: 0, echo: false, kill: false };
  const clamp = (v) => Math.max(0, Math.min(1, v));
  if (style === 'blend' || style === 'filter') {
    const sw = plan.swapAt ?? 0.5;
    const beat = 1 / (4 * bars);
    // la nueva sube hasta la mitad del crossfader (como mucho 4 compases), espera al cambio y la vieja se va
    const rise = Math.max(beat, Math.min(sw * 0.5, 4 / bars));
    o.x = p < rise ? 0.5 * (p / rise) : p < sw ? 0.5 : 0.5 + 0.5 * clamp((p - sw) / Math.max(1e-6, 1 - sw));
    // cambio de graves en el medio beat anterior al «1»: el bombo nuevo cae ya con sus graves
    const s = clamp((p - (sw - beat * 0.5)) / (beat * 0.5));
    o.inLow = -1 + s; o.outLow = -s;
    // medios (voces) de la nueva bajos hasta el cambio (más si arranca a tope, para que no se pisen);
    // tras el cambio, las voces de la vieja se apartan enseguida y la vieja se queda en un fondo suave
    const inMidDip = (plan.pre || 0) <= 2 ? 0.55 : 0.35;
    o.inMid = -inMidDip * (1 - s);
    o.outMid = -0.75 * clamp((p - sw) / Math.max(1e-6, (1 - sw) * 0.4));
    if (style === 'blend') {
      o.inHigh = -0.4 * Math.max(0, 1 - p / Math.max(1e-6, sw));
      o.outHigh = p < sw ? 0 : -0.6 * clamp((p - sw) / Math.max(1e-6, 1 - sw));
    } else {
      o.inFilter = -0.55 * Math.max(0, 1 - p / Math.max(1e-6, sw));
      o.outFilter = p < sw ? 0 : 0.75 * clamp((p - sw) / Math.max(1e-6, 1 - sw));
    }
  } else if (style === 'echo') {
    // salida como un DJ con tempos muy distintos: la vieja se va abriendo con el filtro (pierde cuerpo),
    // en su último compás se quitan los graves y entra el eco; en el «1» siguiente se corta, la cola
    // del eco sigue sonando a tempo y la nueva entra limpia por encima.
    const pre = Math.max(1, plan.pre || 1);
    const b = p * bars;
    const lastBar = clamp(b - (pre - 1));
    o.outFilter = 0.3 * clamp(b / pre) * clamp(b / pre);
    o.outLow = -0.45 * lastBar;
    o.outMid = 0;
    o.echo = b >= pre - 1 && b < pre;
    o.kill = b >= pre;
    o.x = b < pre ? 0 : b < pre + 0.125 ? 0.5 * (b - pre) / 0.125 : 0.5 + 0.5 * Math.min(1, (b - pre - 0.125) / 0.875);
  }
  return o;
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
