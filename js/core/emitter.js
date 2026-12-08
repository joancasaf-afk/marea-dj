export class Emitter {
  constructor() { this._h = new Map(); }
  on(ev, fn) {
    if (!this._h.has(ev)) this._h.set(ev, new Set());
    this._h.get(ev).add(fn);
    return () => this.off(ev, fn);
  }
  off(ev, fn) { this._h.get(ev)?.delete(fn); }
  emit(ev, ...args) {
    const set = this._h.get(ev);
    if (set) for (const fn of [...set]) { try { fn(...args); } catch (e) { console.error(e); } }
    const any = this._h.get('*');
    if (any && ev !== '*') for (const fn of [...any]) { try { fn(ev, ...args); } catch (e) { console.error(e); } }
  }
}

/** Bus global de eventos de la aplicación */
export const bus = new Emitter();
