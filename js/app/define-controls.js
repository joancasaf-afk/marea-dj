/*
 * Declaración de todos los controles asignables (UI, teclado y MIDI comparten estos ids).
 */
import { HOTCUE_COLORS, LOOP_SIZES, ROLL_SIZES } from '../deck/deck.js';

export const FX_NAMES = ['echo', 'delay', 'reverb', 'filter'];
export const FX_TARGETS = ['A', 'B', 'M'];

export function xfGains(x, curve) {
  const t = (x + 1) / 2;
  if (curve === 'linear') return [1 - t, t];
  if (curve === 'cut') {
    const a = t < 0.94 ? 1 : (1 - t) / 0.06;
    const b = t > 0.06 ? 1 : t / 0.06;
    return [Math.max(0, a), Math.max(0, b)];
  }
  return [Math.cos(t * Math.PI / 2), Math.sin(t * Math.PI / 2)];
}

export function defineControls(app) {
  const { registry: R, decks, sync, engine, notify } = app;

  for (const id of ['A', 'B']) {
    const d = decks[id];
    const ch = engine.channels[id];
    const g = `Deck ${id}`;
    const btn = (key, label, press, extra = {}) => R.define(`${id}.${key}`, { type: 'button', label: `${label} (${id})`, group: g, press, ...extra });

    // Transporte
    btn('play', 'Reproducir / pausa', () => d.togglePlay(), { active: () => d.playing && !d.cuePreview });
    btn('cue', 'CUE', () => d.cueDown(), { release: () => d.cueUp(), active: () => d.cuePreview || (d.loaded && !d.playing && Math.abs(d.position - (d.track?.cuePoint ?? -1)) < 0.03) });
    btn('stop', 'Detener', () => d.stop());
    btn('start', 'Volver al inicio', () => d.toStart());
    btn('sync', 'SYNC', () => sync.toggle(d), { active: () => d.sync });
    btn('keylock', 'Key lock', () => d.setKeylock(!d.keylock), { active: () => d.keylock });
    btn('quant', 'Cuantización', () => { d.quantize = !d.quantize; d.emit('state'); }, { active: () => d.quantize });
    btn('padMode', 'Modo de pads (hot cue / roll)', () => { d.padMode = d.padMode === 'roll' ? 'hotcue' : 'roll'; d.emit('state'); }, { active: () => d.padMode === 'roll' });
    btn('brake', 'Freno de vinilo', () => d.brake());
    btn('load', 'Cargar pista seleccionada', (src) => app.loadSelected?.(id, src));

    // Tempo: valor normalizado -1..1 del fader; el % depende del rango
    R.define(`${id}.tempo`, {
      type: 'range', label: `Tempo (${id})`, group: g, min: -1, max: 1, def: 0, persist: false,
      apply: (v) => d.setPitch(v * d.range),
    });
    d.on('tempo', () => R.reflect(`${id}.tempo`, Math.max(-1, Math.min(1, d.pitch / d.range))));
    btn('tempoReset', 'Tempo a 0', () => R.set(`${id}.tempo`, 0));
    btn('fineDown', 'Tempo −0,02 %', () => d.setPitch(d.pitch - 0.02));
    btn('fineUp', 'Tempo +0,02 %', () => d.setPitch(d.pitch + 0.02));
    btn('bendDown', 'Frenar (pitch bend)', () => d.setNudge(-0.04), { release: () => d.setNudge(0) });
    btn('bendUp', 'Acelerar (pitch bend)', () => d.setNudge(0.04), { release: () => d.setNudge(0) });

    // Hot cues
    for (let i = 0; i < 8; i++) {
      btn(`hc${i + 1}`, `Pad ${i + 1} (hot cue / roll)`, () => {
        if (d.padMode === 'roll') d.rollStart(ROLL_SIZES[i]);
        else if (app.hotcueDeleteMode?.[id]) d.deleteHotcue(i);
        else d.hotcue(i);
      }, {
        release: () => { if (d.roll) d.rollEnd(); },
        active: () => (d.padMode === 'roll' ? d.roll?.beats === ROLL_SIZES[i] : !!d.track?.hotcues?.[i]),
        color: HOTCUE_COLORS[i],
      });
    }

    // Loops
    for (const n of LOOP_SIZES) {
      btn(`loop${n}`, `Loop ${n} beats`, () => d.autoLoop(n), { active: () => d.loop.active && Math.abs(d.loopBeats - n) < 0.01 });
    }
    btn('loopIn', 'Loop IN', () => d.loopInPress(), { active: () => d.loopIn != null });
    btn('loopOut', 'Loop OUT', () => d.loopOutPress());
    btn('reloop', 'Reloop / salir', () => d.reloopExit(), { active: () => d.loop.active });
    btn('loopHalf', 'Loop ½', () => d.loopResize(0.5));
    btn('loopDouble', 'Loop ×2', () => d.loopResize(2));
    btn('jumpBack', 'Beat jump atrás', () => d.beatJump(-1));
    btn('jumpFwd', 'Beat jump adelante', () => d.beatJump(1));

    // Cuadrícula
    btn('tap', 'Tap tempo', () => d.tap());
    btn('bpmDouble', 'BPM ×2', () => d.scaleBpm(2));
    btn('bpmHalf', 'BPM ÷2', () => d.scaleBpm(0.5));
    btn('gridLeft', 'Cuadrícula ←', () => d.gridNudge(-10));
    btn('gridRight', 'Cuadrícula →', () => d.gridNudge(10));
    btn('downbeat', 'Beat 1 aquí', () => d.setDownbeatHere());
    btn('undo', 'Deshacer ajuste de pista', () => d.undo() || notify('No hay nada que deshacer en este deck.', 'info'));
    btn('redo', 'Rehacer ajuste de pista', () => d.redo() || notify('No hay nada que rehacer en este deck.', 'info'));

    // ---- Canal del mezclador ----
    const cg = `Canal ${id}`;
    R.define(`${id}.trim`, { type: 'range', label: `Ganancia (${id})`, group: cg, min: -12, max: 12, def: 0, apply: (v) => ch.setTrimDb(v) });
    for (const band of ['high', 'mid', 'low']) {
      const name = { high: 'Agudos', mid: 'Medios', low: 'Graves' }[band];
      R.define(`${id}.eq.${band}`, { type: 'range', label: `${name} (${id})`, group: cg, min: -1, max: 1, def: 0, apply: (v) => ch.setEq(band, v) });
    }
    R.define(`${id}.filter`, { type: 'range', label: `Filtro (${id})`, group: cg, min: -1, max: 1, def: 0, apply: (v) => ch.setFilter(v) });
    R.define(`${id}.fader`, { type: 'range', label: `Volumen canal (${id})`, group: cg, min: 0, max: 1, def: 0.85, apply: (v) => ch.setFader(v) });
    let pfl = false;
    R.define(`${id}.pfl`, {
      type: 'button', label: `Preescucha CUE (${id})`, group: cg,
      press: () => { pfl = !pfl; ch.setCue(pfl); },
      active: () => pfl,
      disabled: () => !engine.router.cueAvailable,
    });
    app.pflState = app.pflState || {};
    app.pflState[id] = () => pfl;
    R.define(`${id}.reset`, {
      type: 'button', label: `Neutro EQ/filtro (${id})`, group: cg,
      press: () => { for (const b of ['high', 'mid', 'low']) R.reset(`${id}.eq.${b}`); R.reset(`${id}.filter`); },
    });
  }

  // ---- Crossfader y master ----
  const applyXf = () => {
    const [a, b] = xfGains(R.get('xfader'), app.settings.xfCurve);
    engine.channels.A.setXfGain(a);
    engine.channels.B.setXfGain(b);
  };
  app.applyXf = applyXf;
  R.define('xfader', { type: 'range', label: 'Crossfader', group: 'Mezclador', min: -1, max: 1, def: 0, apply: applyXf });
  R.define('xf.left', { type: 'button', label: 'Crossfader ← (A)', group: 'Mezclador', press: () => R.set('xfader', R.get('xfader') - 0.1) });
  R.define('xf.right', { type: 'button', label: 'Crossfader → (B)', group: 'Mezclador', press: () => R.set('xfader', R.get('xfader') + 0.1) });
  R.define('xf.center', { type: 'button', label: 'Crossfader al centro', group: 'Mezclador', press: () => R.set('xfader', 0) });
  R.define('master.vol', { type: 'range', label: 'Volumen master', group: 'Mezclador', min: 0, max: 1, def: 0.8, apply: (v) => engine.setMasterVolume(v) });
  R.define('phones.mix', { type: 'range', label: 'Mezcla auriculares (CUE↔Master)', group: 'Auriculares', min: -1, max: 1, def: -0.6, apply: (v) => engine.router.setHeadMix(v) });
  R.define('phones.vol', { type: 'range', label: 'Volumen auriculares', group: 'Auriculares', min: 0, max: 1, def: 0.8, apply: (v) => engine.router.setHeadVol(v) });

  // ---- Efectos ----
  R.define('fx.target', {
    type: 'range', label: 'Destino de efectos', group: 'Efectos', min: 0, max: 2, step: 1, def: 2,
    apply: (v) => { engine.setFxTarget(FX_TARGETS[v]); app.updateFxBpm?.(true); },
  });
  FX_TARGETS.forEach((t, i) => R.define(`fx.to${t}`, {
    type: 'button', label: `Efectos en ${t === 'M' ? 'Master' : 'Deck ' + t}`, group: 'Efectos',
    press: () => R.set('fx.target', i), active: () => R.get('fx.target') === i,
  }));
  for (const name of FX_NAMES) {
    const fx = engine.fx.effects[name];
    R.define(`fx.${name}.on`, { type: 'button', label: `${fx.name} on/off`, group: 'Efectos', press: () => fx.setEnabled(!fx.enabled), active: () => fx.enabled });
    R.define(`fx.${name}.amount`, { type: 'range', label: `${fx.name}: cantidad`, group: 'Efectos', min: 0, max: 1, def: 0.5, apply: (v) => fx.setAmount(v) });
    R.define(`fx.${name}.param`, { type: 'range', label: `${fx.name}: ${name === 'reverb' ? 'tamaño' : 'tiempo'}`, group: 'Efectos', min: 0, max: fx.options.length - 1, step: 1, def: fx.paramIndex, apply: (v) => fx.setParam(v) });
  }
  R.define('mix.resetAll', {
    type: 'button', label: 'Neutro: EQ, filtros y efectos', group: 'Mezclador',
    press: () => {
      for (const id of ['A', 'B']) R.press(`${id}.reset`);
      for (const name of FX_NAMES) { engine.fx.effects[name].setEnabled(false); R.reset(`fx.${name}.amount`); R.reset(`fx.${name}.param`); }
      notify('EQ, filtros y efectos en posición neutra.', 'info', 2200);
    },
  });
}
