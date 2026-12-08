/*
 * Registro de controles.
 * Todo control asignable (interfaz, teclado, MIDI) se declara aquí con un id estable,
 * p. ej. "A.play", "A.eq.low", "xfader". Así la UI, los atajos y el MIDI comparten
 * exactamente la misma lógica y nunca hay controles "decorativos".
 */
import { Emitter } from './emitter.js';
import { clamp } from './utils.js';

export class ControlRegistry extends Emitter {
  constructor() {
    super();
    this.defs = new Map();
    this.values = new Map();
  }

  /**
   * def: { label, group, type: 'range'|'button',
   *        range: min, max, def, apply(v), persist (bool), fmt(v)
   *        button: press(), release(), active() -> bool (LED), disabled() -> bool }
   */
  define(id, def) {
    this.defs.set(id, { id, ...def });
    if (def.type === 'range') this.values.set(id, def.def ?? 0);
    return id;
  }

  get(id) { return this.values.get(id); }
  def(id) { return this.defs.get(id); }
  has(id) { return this.defs.has(id); }

  /** Cambia el valor, ejecuta la lógica asociada y notifica a la UI. */
  set(id, v, source = 'ui') {
    const d = this.defs.get(id);
    if (!d || d.type !== 'range') return;
    v = clamp(Number(v), d.min, d.max);
    if (d.step) v = Math.round(v / d.step) * d.step;
    this.values.set(id, v);
    d.apply?.(v, source);
    this.emit('change', id, v, source);
    this.emit('change:' + id, v, source);
  }

  /** Refleja un valor cambiado por la lógica interna (sin volver a aplicar). */
  reflect(id, v) {
    const d = this.defs.get(id);
    if (!d) return;
    this.values.set(id, v);
    this.emit('change:' + id, v, 'reflect');
  }

  setNorm(id, n, source = 'midi') {
    const d = this.defs.get(id);
    if (!d || d.type !== 'range') return;
    this.set(id, d.min + clamp(n, 0, 1) * (d.max - d.min), source);
  }

  norm(id) {
    const d = this.defs.get(id);
    if (!d || d.type !== 'range') return 0;
    return (this.values.get(id) - d.min) / (d.max - d.min);
  }

  reset(id) {
    const d = this.defs.get(id);
    if (d?.type === 'range') this.set(id, d.def ?? 0, 'reset');
  }

  press(id, source = 'ui') {
    const d = this.defs.get(id);
    if (!d) return;
    if (d.disabled?.()) { this.emit('disabled', id); return; }
    if (d.type === 'button') d.press?.(source);
    this.emit('press', id, source);
  }

  release(id, source = 'ui') {
    const d = this.defs.get(id);
    if (!d) return;
    if (d.type === 'button') d.release?.(source);
  }

  isActive(id) { return !!this.defs.get(id)?.active?.(); }

  /** Valores de controles persistentes (para guardar la sesión). */
  snapshot() {
    const o = {};
    for (const [id, d] of this.defs) if (d.type === 'range' && d.persist !== false) o[id] = this.values.get(id);
    return o;
  }

  restore(obj) {
    if (!obj) return;
    for (const [id, v] of Object.entries(obj)) {
      const d = this.defs.get(id);
      if (d && d.type === 'range' && d.persist !== false && typeof v === 'number') this.set(id, v, 'restore');
    }
  }

  list() { return [...this.defs.values()]; }
}
