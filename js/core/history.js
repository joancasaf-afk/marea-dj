/*
 * Historial de deshacer/rehacer para ajustes de pista (BPM, cuadrícula, cues).
 * Cada pista tiene su propia pila, de modo que deshacer en el Deck A no afecta al B.
 */
import { Emitter } from './emitter.js';

const MAX = 100;

export class TrackHistory extends Emitter {
  constructor() {
    super();
    this.stacks = new Map();
    this.lastTrack = null;
  }
  _s(id) {
    if (!this.stacks.has(id)) this.stacks.set(id, { undo: [], redo: [] });
    return this.stacks.get(id);
  }
  push(trackId, label, before, after) {
    if (JSON.stringify(before) === JSON.stringify(after)) return;
    const s = this._s(trackId);
    s.undo.push({ label, before, after });
    if (s.undo.length > MAX) s.undo.shift();
    s.redo.length = 0;
    this.lastTrack = trackId;
    this.emit('change', trackId);
  }
  canUndo(id) { return !!this.stacks.get(id)?.undo.length; }
  canRedo(id) { return !!this.stacks.get(id)?.redo.length; }
  peekUndo(id) { const s = this.stacks.get(id); return s?.undo[s.undo.length - 1]; }
  peekRedo(id) { const s = this.stacks.get(id); return s?.redo[s.redo.length - 1]; }
  undo(id) {
    const s = this.stacks.get(id);
    const e = s?.undo.pop();
    if (!e) return null;
    s.redo.push(e);
    this.emit('change', id);
    return { label: e.label, state: e.before };
  }
  redo(id) {
    const s = this.stacks.get(id);
    const e = s?.redo.pop();
    if (!e) return null;
    s.undo.push(e);
    this.emit('change', id);
    return { label: e.label, state: e.after };
  }
}
