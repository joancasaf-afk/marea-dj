/*
 * MIDI básico con Web MIDI API: detección de dispositivos, asignaciones y modo aprendizaje.
 * Disponible en Chrome, Edge y Opera; en Firefox requiere conceder permiso al sitio
 * (y en algunas versiones un complemento de permiso); Safari no lo soporta.
 */
import { Emitter } from '../core/emitter.js';

export const midiSupported = typeof navigator !== 'undefined' && 'requestMIDIAccess' in navigator;

export class MidiManager extends Emitter {
  constructor(registry, mappings) {
    super();
    this.registry = registry;
    this.access = null;
    this.mappings = Array.isArray(mappings) ? mappings : []; // {key, ctl, device, label}
    this.learnTarget = null;
    this.learning = false;
    this.lastMsg = null;
    this.status = midiSupported ? 'off' : 'unsupported';
    this.error = '';
    this.btnState = new Map();
  }

  get inputs() { return this.access ? [...this.access.inputs.values()] : []; }

  async enable() {
    if (!midiSupported) { this.status = 'unsupported'; this.emit('status'); return false; }
    try {
      this.access = await navigator.requestMIDIAccess({ sysex: false });
      this.status = 'on';
      this.error = '';
      this._attach();
      this.access.onstatechange = () => { this._attach(); this.emit('devices'); };
      this.emit('status');
      this.emit('devices');
      return true;
    } catch (e) {
      this.status = 'denied';
      this.error = e.message || e.name;
      this.emit('status');
      return false;
    }
  }

  _attach() {
    for (const input of this.inputs) input.onmidimessage = (m) => this._onMessage(input, m.data);
  }

  _onMessage(input, data) {
    const [st, d1, d2 = 0] = data;
    const type = st & 0xf0, ch = st & 0x0f;
    let kind, value;
    if (type === 0x90 && d2 > 0) { kind = 'note'; value = 1; }
    else if (type === 0x80 || (type === 0x90 && d2 === 0)) { kind = 'note'; value = 0; }
    else if (type === 0xb0) { kind = 'cc'; value = d2 / 127; }
    else if (type === 0xe0) { kind = 'pb'; value = ((d2 << 7) | d1) / 16383; }
    else return;
    const key = kind === 'pb' ? `pb:${ch}` : `${kind}:${ch}:${d1}`;
    this.lastMsg = { key, kind, value, device: input.name, raw: [...data] };
    this.emit('message', this.lastMsg);

    if (this.learning && this.learnTarget) {
      if (kind === 'note' && value === 0) return; // esperar a la pulsación
      this.assign(key, this.learnTarget, input.name);
      return;
    }
    for (const m of this.mappings) {
      if (m.key !== key) continue;
      const def = this.registry.def(m.ctl);
      if (!def) continue;
      if (def.type === 'range') {
        if (kind === 'note') { if (value) this.registry.setNorm(m.ctl, this.registry.norm(m.ctl) > 0.5 ? 0 : 1); }
        else this.registry.setNorm(m.ctl, value);
      } else {
        const pressed = value > 0.5;
        const was = this.btnState.get(m.ctl + key) || false;
        if (pressed && !was) this.registry.press(m.ctl, 'midi');
        if (!pressed && was) this.registry.release(m.ctl, 'midi');
        this.btnState.set(m.ctl + key, pressed);
      }
    }
  }

  startLearn() { this.learning = true; this.learnTarget = null; this.emit('learn'); }
  stopLearn() { this.learning = false; this.learnTarget = null; this.emit('learn'); }
  setLearnTarget(ctl) { this.learnTarget = ctl; this.emit('learn'); }

  assign(key, ctl, device) {
    this.mappings = this.mappings.filter((m) => m.key !== key);
    this.mappings.push({ key, ctl, device });
    this.learnTarget = null;
    this.emit('mapped', { key, ctl });
    this.emit('change', this.mappings);
    this.emit('learn');
  }
  remove(key) { this.mappings = this.mappings.filter((m) => m.key !== key); this.emit('change', this.mappings); }
  clear() { this.mappings = []; this.emit('change', this.mappings); }
  mappedCtls() { return new Set(this.mappings.map((m) => m.ctl)); }

  static describeKey(key) {
    const [kind, ch, n] = key.split(':');
    const c = Number(ch) + 1;
    if (kind === 'note') return `Nota ${n} · canal ${c}`;
    if (kind === 'cc') return `CC ${n} · canal ${c}`;
    if (kind === 'pb') return `Pitch bend · canal ${c}`;
    return key;
  }
}
