/*
 * Atajos de teclado configurables. Se usan códigos físicos de tecla (KeyboardEvent.code)
 * para que funcionen igual con cualquier distribución de teclado.
 */
import { Emitter } from '../core/emitter.js';

export const DEFAULT_KEYS = {
  'A.play': 'KeyX',
  'A.cue': 'KeyZ',
  'A.sync': 'KeyS',
  'A.hc1': 'Digit1', 'A.hc2': 'Digit2', 'A.hc3': 'Digit3', 'A.hc4': 'Digit4',
  'A.loop4': 'KeyQ',
  'A.reloop': 'KeyW',
  'A.jumpBack': 'KeyA',
  'A.jumpFwd': 'KeyD',
  'B.play': 'KeyM',
  'B.cue': 'KeyN',
  'B.sync': 'KeyK',
  'B.hc1': 'Digit7', 'B.hc2': 'Digit8', 'B.hc3': 'Digit9', 'B.hc4': 'Digit0',
  'B.loop4': 'KeyO',
  'B.reloop': 'KeyP',
  'B.jumpBack': 'KeyJ',
  'B.jumpFwd': 'KeyL',
  'xf.left': 'ArrowLeft',
  'xf.right': 'ArrowRight',
  'xf.center': 'ArrowDown',
  'sfx.fx_horn': 'KeyH',
  'sfx.fx_siren': 'KeyG',
  'sfx.fx_ey': 'KeyE',
  'A.load': 'BracketLeft',
  'B.load': 'BracketRight',
  'ui.libMax': 'KeyB',
};

// Acciones que se muestran en el editor de atajos (en este orden)
export const KEY_ACTIONS = [
  'A.play', 'A.cue', 'A.sync', 'A.hc1', 'A.hc2', 'A.hc3', 'A.hc4', 'A.hc5', 'A.hc6', 'A.hc7', 'A.hc8', 'A.loop4', 'A.reloop', 'A.jumpBack', 'A.jumpFwd', 'A.bendDown', 'A.bendUp', 'A.load',
  'B.play', 'B.cue', 'B.sync', 'B.hc1', 'B.hc2', 'B.hc3', 'B.hc4', 'B.hc5', 'B.hc6', 'B.hc7', 'B.hc8', 'B.loop4', 'B.reloop', 'B.jumpBack', 'B.jumpFwd', 'B.bendDown', 'B.bendUp', 'B.load',
  'xf.left', 'xf.right', 'xf.center', 'A.pfl', 'B.pfl', 'mix.resetAll',
  'sfx.fx_horn', 'sfx.fx_siren', 'sfx.fx_ey', 'sfx.fx_riser', 'sfx.fx_impact', 'sfx.fx_down', 'sfx.fx_reverse', 'sfx.fx_subdrop', 'sfx.fx_laser', 'sfx.fx_rewind', 'sfx.fx_scratch', 'sfx.fx_whoosh',
  'ui.libMax',
];

export function prettyKey(code) {
  if (!code) return '';
  return code
    .replace(/^Key/, '')
    .replace(/^Digit/, '')
    .replace(/^Numpad/, 'Num ')
    .replace('ArrowLeft', '←').replace('ArrowRight', '→').replace('ArrowUp', '↑').replace('ArrowDown', '↓')
    .replace('BracketLeft', '[').replace('BracketRight', ']')
    .replace('Semicolon', ';').replace('Quote', "'").replace('Comma', ',').replace('Period', '.').replace('Slash', '/')
    .replace('Backquote', 'º').replace('Minus', '-').replace('Equal', '=').replace('Backslash', '\\')
    .replace('Space', 'Espacio');
}

export class Keyboard extends Emitter {
  constructor(registry, bindings) {
    super();
    this.registry = registry;
    this.bindings = { ...DEFAULT_KEYS, ...(bindings || {}) };
    for (const k of Object.keys(this.bindings)) if (!this.bindings[k]) delete this.bindings[k];
    this.capture = null;
    this.down = new Set();
    window.addEventListener('keydown', (e) => this._down(e));
    window.addEventListener('keyup', (e) => this._up(e));
    window.addEventListener('blur', () => { for (const id of this.down) registry.release(id, 'key'); this.down.clear(); });
  }

  _typing(e) {
    const t = e.target;
    return t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
  }

  actionFor(code) {
    for (const [id, c] of Object.entries(this.bindings)) if (c === code) return id;
    return null;
  }
  keyFor(id) { return prettyKey(this.bindings[id]); }

  _down(e) {
    if (this.capture) {
      e.preventDefault();
      e.stopPropagation();
      const cb = this.capture;
      this.capture = null;
      if (e.code === 'Escape') cb(null, true);
      else if (e.code === 'Backspace' || e.code === 'Delete') cb('', false);
      else cb(e.code, false);
      return;
    }
    if (this.disabled || this._typing(e) || e.ctrlKey || e.metaKey || e.altKey) return;
    const id = this.actionFor(e.code);
    if (!id) return;
    e.preventDefault();
    if (e.repeat) {
      if (id.startsWith('xf.') && id !== 'xf.center') this.registry.press(id, 'key');
      return;
    }
    this.down.add(id);
    this.app?.setShift?.(e.shiftKey);
    this.registry.press(id, 'key');
    this.emit('action', id);
  }
  _up(e) {
    const id = this.actionFor(e.code);
    if (id && this.down.has(id)) {
      this.down.delete(id);
      this.registry.release(id, 'key');
    }
  }

  /** Espera la siguiente tecla para asignarla a la acción. */
  learn(id, done) {
    this.capture = (code, cancelled) => {
      if (cancelled) { done(false); return; }
      let replaced = null;
      if (code) {
        const prev = this.actionFor(code);
        if (prev && prev !== id) { delete this.bindings[prev]; replaced = prev; }
        this.bindings[id] = code;
      } else delete this.bindings[id];
      this.emit('change', this.bindings);
      done(true, replaced);
    };
  }
  cancelLearn() { this.capture = null; }
  resetDefaults() { this.bindings = { ...DEFAULT_KEYS }; this.emit('change', this.bindings); }
  /** Para guardar: incluye las teclas por defecto eliminadas como cadena vacía */
  serialize() {
    const o = { ...this.bindings };
    for (const k of Object.keys(DEFAULT_KEYS)) if (!(k in o)) o[k] = '';
    return o;
  }
}
