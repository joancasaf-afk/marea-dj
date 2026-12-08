/*
 * Sincronización de tempo y fase entre decks.
 * - Al activar SYNC en un deck, este iguala su BPM efectivo al del otro deck (el "maestro").
 * - Si ambos suenan, se alinea la fase de beat.
 * - Si cambia el tempo del maestro, los decks sincronizados le siguen.
 * - Mover el tempo de un deck sincronizado desactiva su SYNC (se avisa).
 */
export class SyncManager {
  constructor(decks, notify) {
    this.decks = decks;
    this.notify = notify || (() => {});
    this.master = null;
    for (const d of Object.values(decks)) {
      d.on('tempo', (info = {}) => this._onTempo(d, info));
      d.on('beforeplay', () => this._onBeforePlay(d));
      d.on('loaded', () => this._onLoaded(d));
    }
  }

  other(d) { return d.id === 'A' ? this.decks.B : this.decks.A; }

  enable(d) {
    const m = this.other(d);
    if (!d.loaded || !d.bpm) { this.notify(`El Deck ${d.id} necesita una pista con BPM para sincronizar.`, 'warn'); return false; }
    if (!m.loaded || !m.bpm) { this.notify(`Carga una pista con BPM en el Deck ${m.id} para sincronizar con ella.`, 'warn'); return false; }
    d.sync = true;
    if (!m.sync || this.master !== d) this.master = m;
    this.matchTempo(d, m);
    if (d.playing && m.playing) this.alignPhase(d, m);
    d.emit('state');
    m.emit('state');
    return true;
  }

  disable(d) {
    d.sync = false;
    if (this.master === d) this.master = null;
    d.emit('state');
    this.other(d).emit('state');
  }

  toggle(d) { return d.sync ? (this.disable(d), false) : this.enable(d); }

  /** multiplicador ½, 1 o 2 que deja el pitch más cerca de 0 */
  _mult(f, target) {
    let best = 1, bestD = Infinity;
    for (const m of [0.5, 1, 2]) {
      const d = Math.abs(target / (f.bpm * m) - 1);
      if (d < bestD) { bestD = d; best = m; }
    }
    return best;
  }

  matchTempo(f, m) {
    if (!f.bpm || !m.bpm) return;
    const target = m.effectiveBpm;
    const mult = this._mult(f, target);
    const pitch = (target / (f.bpm * mult) - 1) * 100;
    f.setPitch(pitch, { fromSync: true });
    if (Math.abs(pitch) > f.range) this.notify(`Deck ${f.id}: la sincronización necesita ${pitch.toFixed(1)} %, fuera del rango ±${f.range} %.`, 'warn');
  }

  /** Diferencia de fase (en beats, -0.5..0.5) de f respecto a m en este instante. */
  phaseDiff(f, m) {
    if (!f.beatLen || !m.beatLen) return 0;
    let d = m.beatPhase() - f.beatPhase();
    d -= Math.round(d);
    return d;
  }

  alignPhase(f, m, extraLead = 0) {
    if (!f.beatLen || !m.beatLen || !f.loaded) return;
    const d = this.phaseDiff(f, m);
    const sr = f.engine.ctx.sampleRate;
    // compensar el micro-fundido del salto (≈4 ms) y un bloque de proceso
    const lead = f.playing ? (0.0045 + 256 / sr) * f.rate : extraLead;
    f.seek(f.position + d * f.beatLen + lead, { keepLoop: true });
  }

  /**
   * Bloqueo de fase: mientras un deck sigue a otro y ambos suenan, se corrige
   * cualquier desfase pequeño con una variación de velocidad imperceptible (≤1,5 %)
   * y los desfases grandes (p. ej. tras un salto del maestro) con un salto alineado.
   */
  tick(now) {
    for (const f of Object.values(this.decks)) {
      const m = this.other(f);
      const active = f.sync && this.master !== f && f.playing && m.playing && f.beatLen && m.beatLen && !f.cuePreview && !f.nudge;
      if (!active) { f.setSyncNudge(0); continue; }
      const eSec = this.phaseDiff(f, m) * f.beatLen / f.rate;
      if (Math.abs(eSec) > 0.03) {
        f.setSyncNudge(0);
        if (!this._lastAlign || now - this._lastAlign > 1000) { this._lastAlign = now; this.alignPhase(f, m); }
      } else if (Math.abs(eSec) > 0.0008) {
        f.setSyncNudge(Math.max(-0.015, Math.min(0.015, eSec * 1.5)));
      } else f.setSyncNudge(0);
    }
  }

  _onTempo(d, info) {
    if (info.rangeOnly || info.fromSync) return;
    const o = this.other(d);
    if (info.fromSync === false) {
      // tempo movido a mano
      if (d.sync && this.master !== d) {
        d.sync = false;
        this.notify(`SYNC del Deck ${d.id} desactivado al mover su tempo.`, 'info');
        d.emit('state');
      } else if (o.sync) {
        this.matchTempo(o, d);
      }
      return;
    }
    // cambio de BPM o de análisis
    if (d.sync && o.loaded && o.bpm) this.matchTempo(d, o);
    else if (o.sync) this.matchTempo(o, d);
  }

  _onBeforePlay(d) {
    const m = this.other(d);
    if (d.sync && m.playing && d.bpm && m.bpm) {
      this.matchTempo(d, m);
      // en pausa el salto es inmediato; adelantamos un bloque de audio
      const lead = (128 / d.engine.ctx.sampleRate) * d.rate;
      this.alignPhase(d, m, lead);
    }
  }

  _onLoaded(d) {
    const o = this.other(d);
    if (d.sync) {
      if (o.loaded && o.bpm && d.bpm) this.matchTempo(d, o);
      else { d.sync = false; d.emit('state'); }
    }
    if (o.sync && this.master === d && d.bpm) this.matchTempo(o, d);
  }
}
