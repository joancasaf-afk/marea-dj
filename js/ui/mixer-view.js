/*
 * Vista del mezclador: canales A/B, master, auriculares, efectos y crossfader.
 */
import { el, gainToDb } from '../core/utils.js';
import { Knob, Fader, ctlButton } from './widgets.js';
import { FX_NAMES } from '../app/define-controls.js';

const fmtDb = (v) => (Math.abs(v) < 0.05 ? '0 dB' : `${v > 0 ? '+' : ''}${v.toFixed(1)} dB`);
const fmtEq = (v) => {
  if (v <= -0.98) return 'CORTE';
  const db = v < 0 ? v * 26 : v * 6;
  return Math.abs(db) < 0.1 ? '0 dB' : `${db > 0 ? '+' : ''}${db.toFixed(1)}`;
};
const fmtFilter = (v) => (Math.abs(v) <= 0.02 ? 'OFF' : v < 0 ? 'LPF' : 'HPF');
const fmtPct = (v) => `${Math.round(v * 100)}%`;

class Meter {
  constructor(stereo = false, tip = '') {
    this.bars = [el('div', { class: 'm-bar' }, el('div', { class: 'm-fill' }))];
    if (stereo) this.bars.push(el('div', { class: 'm-bar' }, el('div', { class: 'm-fill' })));
    this.clip = el('div', { class: 'm-clip', text: 'CLIP' });
    this.el = el('div', { class: 'meter' + (stereo ? ' stereo' : ''), 'data-tip': tip }, this.clip, el('div', { class: 'm-bars' }, ...this.bars));
    this.lastH = [];
  }
  set({ l, r, clip }) {
    const vals = this.bars.length === 2 ? [l, r] : [Math.max(l, r)];
    vals.forEach((v, i) => {
      const db = gainToDb(v);
      const n = Math.max(0, Math.min(1, (db + 48) / 51)); // -48 dB … +3 dB
      const h = Math.round(n * 1000) / 10;
      if (this.lastH[i] !== h) { this.lastH[i] = h; this.bars[i].firstChild.style.height = (100 - h) + '%'; }
    });
    this.clip.classList.toggle('on', clip);
  }
}

export class MixerView {
  constructor(app) {
    this.app = app;
    const R = app.registry;
    this.meters = {};

    const strip = (id) => {
      const k = (key, label, opts) => new Knob(R, `${id}.${key}`, { label, ...opts }).el;
      const meter = new Meter(true, `Nivel del canal ${id} antes del fader. Si se enciende CLIP, baja la ganancia.`);
      this.meters[id] = meter;
      const fader = new Fader(R, `${id}.fader`, { orient: 'v', cls: 'ch-fader', tip: `Volumen del canal ${id}. Doble clic = valor inicial.` });
      return el('div', { class: `strip strip-${id}` },
        el('div', { class: 'strip-knobs' },
          el('div', { class: 'strip-id', text: id }),
          k('trim', 'GAIN', { size: 'sm', bipolar: true, fmt: fmtDb, tip: 'Ganancia de entrada. Ajústala para que el medidor no llegue a CLIP.' }),
          k('eq.high', 'AGUDOS', { bipolar: true, fmt: fmtEq, tip: 'Ecualizador: agudos (platillos, brillo). Totalmente a la izquierda = corte.' }),
          k('eq.mid', 'MEDIOS', { bipolar: true, fmt: fmtEq, tip: 'Ecualizador: medios (voces, melodías).' }),
          k('eq.low', 'GRAVES', { bipolar: true, fmt: fmtEq, tip: 'Ecualizador: graves (bombo y bajo). Al mezclar, evita tener los graves de dos pistas a la vez.' }),
          k('filter', 'FILTRO', { bipolar: true, fmt: fmtFilter, cls: 'knob-filter', tip: 'Filtro: a la izquierda quita agudos (paso bajo), a la derecha quita graves (paso alto). Centro = sin filtro.' })),
        el('div', { class: 'strip-fm' },
          ctlButton(R, `${id}.pfl`, 'CUE 🎧', { cls: 'btn-pfl', tip: 'Preescucha: envía este canal a los auriculares sin que lo oiga el público.' }),
          el('div', { class: 'fader-meter' }, meter.el, fader.el),
          ctlButton(R, `${id}.reset`, 'Neutro', { cls: 'btn-xs', tip: 'Devuelve EQ y filtro de este canal a la posición neutra' })));
    };

    // Centro: master y auriculares
    this.masterMeter = new Meter(true, 'Nivel de la salida master (antes del limitador). CLIP = la señal satura: baja el master o la ganancia.');
    this.limBtn = el('button', { class: 'btn btn-xs btn-mode', type: 'button', 'data-tip': 'Limitador de seguridad en la salida master: evita la distorsión digital si el nivel se pasa.' }, 'LIMIT');
    this.limBtn.addEventListener('click', () => app.setSetting('audio.limiter', !app.settings.audio.limiter));
    this.cueInfo = el('div', { class: 'cue-info' });
    const center = el('div', { class: 'mix-center' },
      el('div', { class: 'center-label' }, 'MASTER ', this.app.helpBtn?.('mezclador', 'Manual: qué hace cada control del mezclador')),
      this.masterMeter.el,
      new Knob(R, 'master.vol', { label: 'MASTER', fmt: fmtPct, tip: 'Volumen de la salida principal' }).el,
      this.limBtn,
      el('div', { class: 'center-label' }, 'AURICULARES ', this.app.helpBtn?.('auriculares')),
      new Knob(R, 'phones.mix', { label: 'CUE ↔ MST', size: 'sm', bipolar: true, tip: 'Qué oyes en los auriculares: a la izquierda solo la preescucha (CUE), a la derecha el master.' }).el,
      new Knob(R, 'phones.vol', { label: 'VOL', size: 'sm', fmt: fmtPct, tip: 'Volumen de los auriculares' }).el,
      this.cueInfo);

    // Efectos
    const fxCells = FX_NAMES.map((name) => {
      const fx = app.engine.fx.effects[name];
      const paramVal = el('span', { class: 'fx-param-val', text: fx.paramLabel });
      R.on(`change:fx.${name}.param`, () => { paramVal.textContent = fx.paramLabel; });
      const step = (dir) => R.set(`fx.${name}.param`, R.get(`fx.${name}.param`) + dir);
      return el('div', { class: 'fx-cell', 'data-tip': fx.tip },
        ctlButton(R, `fx.${name}.on`, fx.name, { cls: 'btn-fx', tip: `Activar / desactivar ${fx.name}` }),
        new Knob(R, `fx.${name}.amount`, { label: 'CANT.', size: 'xs', fmt: fmtPct, tip: `${fx.name}: cantidad de efecto` }).el,
        el('div', { class: 'fx-param', 'data-ctl': `fx.${name}.param`, 'data-tip': name === 'reverb' ? 'Tamaño de la sala' : 'Tiempo en beats (sincronizado al BPM del destino)' },
          el('button', { class: 'btn btn-xxs', type: 'button', onclick: () => step(-1), 'aria-label': 'Menos' }, '‹'),
          paramVal,
          el('button', { class: 'btn btn-xxs', type: 'button', onclick: () => step(1), 'aria-label': 'Más' }, '›')));
    });
    this.fxBpm = el('span', { class: 'fx-bpm', 'data-tip': 'BPM usado para sincronizar los efectos' });
    const fx = el('div', { class: 'fx' },
      el('div', { class: 'fx-head' },
        el('span', { class: 'sec-title', text: 'Efectos' }), app.helpBtn?.('efectos'),
        el('div', { class: 'seg', 'data-tip': 'Dónde se aplican los efectos: Deck A, Deck B o toda la salida master' },
          ctlButton(R, 'fx.toA', 'A', { cls: 'btn-seg' }), ctlButton(R, 'fx.toB', 'B', { cls: 'btn-seg' }), ctlButton(R, 'fx.toM', 'MASTER', { cls: 'btn-seg' })),
        this.fxBpm,
        ctlButton(R, 'mix.resetAll', 'Neutro', { cls: 'btn-xs', tip: 'Devuelve EQ, filtros y efectos a valores neutros' })),
      el('div', { class: 'fx-cells' }, ...fxCells));

    // Crossfader
    this.curveSel = el('select', { class: 'sel sel-sm', 'aria-label': 'Curva del crossfader', 'data-tip': 'Curva del crossfader: Suave mantiene el volumen constante en el centro; Corte sube cada deck de golpe (para scratch).' },
      el('option', { value: 'smooth', text: 'Suave' }), el('option', { value: 'linear', text: 'Lineal' }), el('option', { value: 'cut', text: 'Corte' }));
    this.curveSel.value = app.settings.xfCurve;
    this.curveSel.addEventListener('change', () => app.setSetting('xfCurve', this.curveSel.value));
    const xf = new Fader(R, 'xfader', { orient: 'h', cls: 'xfader', tip: 'Crossfader: mezcla gradual entre Deck A (izquierda) y Deck B (derecha). Doble clic = centro.', marks: [{ pos: 0.5, major: true }, { pos: 0.25 }, { pos: 0.75 }] });
    const xfRow = el('div', { class: 'xf-row' }, el('span', { class: 'xf-a', text: 'A' }), xf.el, el('span', { class: 'xf-b', text: 'B' }), this.curveSel);

    // los efectos viven en la barra bajo la consola (main.js los coloca)
    this.fxEl = fx;
    this.el = el('section', { class: 'mixer', 'aria-label': 'Mezclador' },
      el('div', { class: 'mix-strips' }, strip('A'), center, strip('B')),
      xfRow);
    this.render();
  }

  render() {
    const s = this.app.settings;
    this.limBtn.classList.toggle('on', !!s.audio.limiter);
    this.curveSel.value = s.xfCurve;
    const mode = this.app.engine.router.mode;
    const txt = mode === 'none' ? 'Preescucha desactivada. Actívala en Ajustes → Audio.'
      : mode === 'split' ? 'Preescucha: master en canal IZQ., auriculares en DCHO.'
        : 'Preescucha en otro dispositivo de salida.';
    this.cueInfo.textContent = txt;
    // sin preescucha no se muestra el aviso (ensucia el mezclador): los botones CUE se atenúan
    // y, si se pulsan, explican cómo activarla
    this.cueInfo.hidden = mode === 'none';
    this.el.classList.toggle('no-pfl', mode === 'none');
    this.cueInfo.dataset.tip = mode === 'none'
      ? 'El navegador solo envía una salida estéreo por defecto. Para preescuchar, elige en Ajustes → Audio: "dividir master/auriculares" (con un cable divisor o interfaz) o "otro dispositivo de salida" si tu navegador lo admite.'
      : '';
  }

  frame(now) {
    const e = this.app.engine;
    this.meters.A.set(e.channels.A.meter.read(now));
    this.meters.B.set(e.channels.B.meter.read(now));
    this.masterMeter.set(e.masterMeter.read(now));
  }
}
