/*
 * Controlador de un deck: lógica de transporte, cues, loops, beat jump, cuadrícula y tempo.
 * No toca el DOM; la interfaz lee su estado y llama a sus métodos.
 */
import { Emitter } from '../core/emitter.js';
import { clamp, shiftKey } from '../core/utils.js';

export const HOTCUE_COLORS = ['#ff4d6d', '#ffb020', '#ffe14d', '#3ddc84', '#2ec5ff', '#7c6cff', '#ff6ad5', '#ffffff'];
export const LOOP_SIZES = [1, 2, 4, 8, 16];
export const JUMP_SIZES = [1, 4, 8, 16, 32];
export const PITCH_RANGES = [8, 16, 50];
export const ROLL_SIZES = [1 / 16, 1 / 8, 1 / 4, 1 / 2, 1, 2, 4, 8];
export const ROLL_LABELS = ['1/16', '1/8', '1/4', '1/2', '1', '2', '4', '8'];

export class Deck extends Emitter {
  constructor(id, { engine, library, history, notify }) {
    super();
    this.id = id;
    this.engine = engine;
    this.player = engine.players[id];
    this.channel = engine.channels[id];
    this.library = library;
    this.history = history;
    this.notify = notify || (() => {});
    this.track = null;
    this.wave = null;
    this.loading = false;
    this.loadToken = 0;
    this.pitch = 0;          // %
    this.range = 8;
    this.nudge = 0;
    this.keylock = false;
    this.quantize = true;
    this.sync = false;
    this.loop = { start: 0, end: 0, active: false };
    this.loopIn = null;
    this.jumpBeats = 4;
    this.cuePreview = false;
    this.taps = [];
    this.autoGain = true;
    this.marks = []; // marcas del Auto DJ en la forma de onda: {t, label}
    this.padMode = 'hotcue'; // 'hotcue' | 'roll'
    this.roll = null;
    this.braking = false;
    this.player.onEnded = () => { this.cuePreview = false; this.emit('ended'); this.emit('state'); };
    library.on('analyzed', (t) => { if (this.track && t.id === this.track.id) this._refreshAnalysis(); });
  }

  // ---------- Estado derivado ----------
  get loaded() { return !!this.track && this.player.loaded; }
  get playing() { return this.player.playing; }
  get position() { return this.player.position; }
  get duration() { return this.player.duration || this.track?.duration || 0; }
  get bpm() { return this.track?.bpm || 0; }
  get rate() { return 1 + this.pitch / 100; }
  get effectiveBpm() { return this.bpm * this.rate; }
  get beatLen() { return this.bpm ? 60 / this.bpm : 0; }
  get firstBeat() { return this.track?.firstBeat || 0; }
  get keyIndex() { return this.track?.keyIndex ?? -1; }
  get effectiveKey() {
    if (this.keylock || this.keyIndex < 0) return this.keyIndex;
    return shiftKey(this.keyIndex, 12 * Math.log2(this.rate));
  }

  beatPhase(pos = this.position) {
    if (!this.beatLen) return 0;
    const b = (pos - this.firstBeat) / this.beatLen;
    return b - Math.floor(b);
  }
  beatIndex(pos = this.position) {
    if (!this.beatLen) return 0;
    return Math.floor((pos - this.firstBeat) / this.beatLen + 1e-6);
  }
  nearestBeat(t) {
    if (!this.beatLen) return t;
    return this.firstBeat + Math.round((t - this.firstBeat) / this.beatLen) * this.beatLen;
  }
  floorBeat(t) {
    if (!this.beatLen) return t;
    return this.firstBeat + Math.floor((t - this.firstBeat) / this.beatLen + 1e-6) * this.beatLen;
  }
  q(t) { return this.quantize && this.beatLen ? Math.max(0, this.nearestBeat(t)) : t; }

  // ---------- Carga ----------
  async load(trackId, { position = null, force = false } = {}) {
    const t = this.library.get(trackId);
    if (!t) return false;
    if (this.playing && !force && !this.allowLoadWhilePlaying) {
      this.notify(`El Deck ${this.id} está sonando. Páusalo antes de cargar otra pista (o mantén Mayús para forzar).`, 'warn');
      return false;
    }
    const token = ++this.loadToken;
    this.loading = true;
    this.emit('state');
    try {
      const blob = await this.library.getBlob(trackId);
      if (!blob) throw new Error('El archivo de la pista no está en la biblioteca.');
      const ab = await blob.arrayBuffer();
      let buf;
      try { buf = await this.engine.decode(ab); } catch { throw new Error('El navegador no puede decodificar este archivo.'); }
      if (token !== this.loadToken) return false;
      const L = buf.getChannelData(0).slice();
      const R = buf.numberOfChannels > 1 ? buf.getChannelData(1).slice() : L;
      this.player.pause();
      this._clearLoop(false);
      this.player.load(L, R);
      this.track = t;
      this.marks = [];
      if (!t.hotcues || t.hotcues.length !== 8) t.hotcues = Array(8).fill(null);
      if (t.cuePoint == null) t.cuePoint = t.bpm ? Math.max(0, t.firstBeat) : 0;
      this.wave = await this.library.getWaveform(trackId);
      this.cuePreview = false;
      this.loopIn = null;
      this.applyAutoGain();
      this.player.seek(position != null ? position : t.cuePoint);
      this._applyRate();
      this.loading = false;
      this.emit('loaded', t);
      this.emit('state');
      return true;
    } catch (e) {
      if (token === this.loadToken) {
        this.loading = false;
        this.notify(`No se pudo cargar «${t.title}»: ${e.message}`, 'error');
        this.emit('state');
      }
      return false;
    }
  }

  async _refreshAnalysis() {
    if (!this.track) return;
    this.wave = await this.library.getWaveform(this.track.id);
    if (this.track.cuePoint == null || this.track.cuePoint === 0) this.track.cuePoint = Math.max(0, this.track.firstBeat || 0);
    this.applyAutoGain();
    this.emit('tempo');
    this.emit('state');
  }

  eject() {
    if (this.playing) { this.notify('Pausa el deck antes de expulsar la pista.', 'warn'); return; }
    this.player.unload();
    this.track = null;
    this.wave = null;
    this._clearLoop(false);
    this.emit('loaded', null);
    this.emit('state');
  }

  applyAutoGain() {
    this.channel.setAutoGainDb(this.autoGain && this.track ? (this.track.gainDb || 0) : 0);
  }

  // ---------- Transporte ----------
  play() {
    if (!this.loaded) { this.notify(`Carga primero una pista en el Deck ${this.id}.`, 'info'); return; }
    if (this.position >= this.duration - 0.05) this.player.seek(0);
    this.cuePreview = false;
    this.emit('beforeplay');
    this.player.play();
    this.emit('play');
    this.emit('state');
  }
  pause() {
    this.player.pause(); // también cancela un arranque programado
    this.cuePreview = false;
    this.emit('state');
  }
  /** Arranque programado (Auto DJ): empieza a sonar exactamente en ctxTime. */
  playAt(ctxTime) {
    if (!this.loaded) return;
    this.cuePreview = false;
    this.player.playAt(ctxTime);
    this.emit('play');
    this.emit('state');
  }
  get startPending() { return this.player.pendingStart != null; }
  togglePlay() { this.playing ? this.pause() : this.play(); }
  stop() {
    if (!this.loaded) return;
    this.player.pause();
    this.cuePreview = false;
    this.seek(0);
    this.emit('state');
  }
  toStart() { if (this.loaded) this.seek(0); }

  seek(t, { keepLoop = false } = {}) {
    if (!this.loaded) return;
    t = clamp(t, 0, this.duration - 0.01);
    if (this.loop.active && !keepLoop && (t < this.loop.start - 0.001 || t >= this.loop.end)) this._clearLoop(true);
    this.player.seek(t);
    this.emit('seek');
  }

  // CUE estilo reproductor de cabina
  cueDown() {
    if (!this.loaded) return;
    const pos = this.position;
    if (this.playing && !this.cuePreview) {
      this.player.pause();
      this.seek(this.track.cuePoint ?? 0);
    } else if (!this.playing) {
      if (Math.abs(pos - (this.track.cuePoint ?? 0)) > 0.02) {
        const c = this.q(pos);
        this._edit('Punto CUE', () => { this.track.cuePoint = c; });
        this.seek(c);
      } else {
        this.cuePreview = true;
        this.player.play();
      }
    }
    this.emit('state');
  }
  cueUp() {
    if (this.cuePreview) {
      this.cuePreview = false;
      this.player.pause();
      this.seek(this.track.cuePoint ?? 0);
      this.emit('state');
    }
  }

  // ---------- Hot cues ----------
  hotcue(i) {
    if (!this.loaded) return;
    const c = this.track.hotcues[i];
    if (!c) {
      const t = this.q(this.position);
      this._edit(`Hot Cue ${i + 1}`, () => { this.track.hotcues[i] = { t, color: HOTCUE_COLORS[i] }; });
      this.emit('state');
      return;
    }
    let target = c.t;
    if (this.quantize && this.playing && this.beatLen) {
      // conserva la fase dentro del beat para que el salto caiga a tiempo
      const pos = this.position;
      target = c.t + (pos - this.floorBeat(pos));
    }
    this.seek(target);
    this.cuePreview = false;
    this.emit('state');
  }
  deleteHotcue(i) {
    if (!this.loaded || !this.track.hotcues[i]) return;
    this._edit(`Borrar Hot Cue ${i + 1}`, () => { this.track.hotcues[i] = null; });
    this.emit('state');
  }

  // ---------- Loop roll (con slip) y freno ----------
  /**
   * Loop roll: mientras mantienes el pad, repite un trozo corto (1/16 a 8 beats);
   * al soltar, la canción sigue donde habría estado si no hubieras tocado nada (slip).
   */
  rollStart(beats) {
    if (!this.loaded || !this.playing) return;
    if (!this.beatLen) { this.notify('Esta pista no tiene BPM: el loop roll necesita la cuadrícula.', 'warn'); return; }
    const pos = this.position;
    const len = beats * this.beatLen;
    // el roll empieza en la subdivisión más cercana por detrás, para que caiga a tiempo
    const start = this.firstBeat + Math.floor((pos - this.firstBeat) / len + 1e-6) * len;
    this.roll = { pos0: pos, t0: this.engine.ctx.currentTime, rate: this.player.rate, prevLoop: { ...this.loop }, beats };
    this._setLoop(Math.max(0, start), Math.max(0, start) + len);
    this.emit('state');
  }
  rollEnd() {
    const r = this.roll;
    if (!r) return;
    this.roll = null;
    const target = r.pos0 + (this.engine.ctx.currentTime - r.t0) * r.rate;
    if (r.prevLoop.active) this._setLoop(r.prevLoop.start, r.prevLoop.end);
    else this._clearLoop(false);
    this.seek(Math.min(this.duration - 0.05, target), { keepLoop: r.prevLoop.active });
    this.emit('state');
  }

  /** Freno de vinilo: la canción se para frenando en ~1 segundo (muy usado para cortar en seco). */
  brake(seconds = 0.9) {
    if (!this.playing || this.braking) return;
    this.braking = true;
    const start = performance.now();
    const step = () => {
      const k = Math.min(1, (performance.now() - start) / (seconds * 1000));
      // la velocidad cae de forma suave hasta casi cero
      this.setNudge(-0.97 * (1 - Math.pow(1 - k, 2)));
      if (k < 1 && this.playing) requestAnimationFrame(step);
      else {
        this.pause();
        this.setNudge(0);
        this.braking = false;
        this.emit('state');
      }
    };
    requestAnimationFrame(step);
  }

  // ---------- Loops ----------
  _setLoop(start, end, active = true) {
    this.loop = { start, end, active };
    this.player.setLoop(active, start, end);
    this.emit('state');
  }
  _clearLoop(emit = true) {
    this.loop = { ...this.loop, active: false };
    if (this.player.loaded) this.player.setLoop(false, 0, 0);
    if (emit) this.emit('state');
  }
  autoLoop(beats) {
    if (!this.loaded) return;
    if (!this.beatLen) { this.notify('Esta pista no tiene BPM; ajústalo para usar loops por beats.', 'warn'); return; }
    const len = beats * this.beatLen;
    if (this.loop.active && Math.abs((this.loop.end - this.loop.start) - len) < 1e-3) { this._clearLoop(); return; }
    const pos = this.position;
    let start = this.quantize ? this.floorBeat(pos) : pos;
    if (this.loop.active) start = this.loop.start;
    start = Math.max(0, start);
    this._setLoop(start, Math.min(this.duration, start + len));
    if (pos >= this.loop.end) this.seek(start, { keepLoop: true });
  }
  loopInPress() {
    if (!this.loaded) return;
    this.loopIn = this.q(this.position);
    if (this.loop.active) this._clearLoop();
    this.emit('state');
  }
  loopOutPress() {
    if (!this.loaded) return;
    const start = this.loopIn ?? (this.loop.end > this.loop.start ? this.loop.start : null);
    if (start == null) { this.notify('Pulsa primero LOOP IN para marcar el inicio del loop.', 'info'); return; }
    let end = this.q(this.position);
    if (end <= start + 0.05) end = start + (this.beatLen || 0.5);
    this._setLoop(start, end);
    this.seek(start, { keepLoop: true });
    this.loopIn = null;
  }
  reloopExit() {
    if (!this.loaded) return;
    if (this.loop.active) { this._clearLoop(); return; }
    if (this.loop.end > this.loop.start) {
      this._setLoop(this.loop.start, this.loop.end);
      const pos = this.position;
      if (pos >= this.loop.end || pos < this.loop.start) this.seek(this.loop.start, { keepLoop: true });
    }
  }
  loopResize(factor) {
    if (!this.loaded || !(this.loop.end > this.loop.start)) return;
    const len = (this.loop.end - this.loop.start) * factor;
    if (len < 0.02 || this.loop.start + len > this.duration) return;
    this._setLoop(this.loop.start, this.loop.start + len, this.loop.active);
    if (this.loop.active && this.position >= this.loop.end) {
      const p = this.loop.start + ((this.position - this.loop.start) % len);
      this.seek(p, { keepLoop: true });
    }
  }
  get loopBeats() {
    if (!this.beatLen || !(this.loop.end > this.loop.start)) return 0;
    return (this.loop.end - this.loop.start) / this.beatLen;
  }

  beatJump(dir) {
    if (!this.loaded) return;
    const bl = this.beatLen || 0.5;
    const d = dir * this.jumpBeats * bl;
    if (this.loop.active) {
      const s = this.loop.start + d, e = this.loop.end + d;
      if (s >= 0 && e <= this.duration) {
        this._setLoop(s, e);
        this.seek(this.position + d, { keepLoop: true });
        return;
      }
    }
    this.seek(this.position + d);
  }

  // ---------- Tempo ----------
  setPitch(p, { fromSync = false } = {}) {
    this.pitch = clamp(p, -95, 300);
    this._applyRate();
    this.emit('tempo', { fromSync });
  }
  setRange(r) { this.range = r; this.emit('tempo', { fromSync: false, rangeOnly: true }); }
  setNudge(n) { this.nudge = n; this._applyRate(); }
  /** Corrección de fase automática del SYNC (independiente del nudge manual). */
  setSyncNudge(n) { if (n !== this.syncNudge) { this.syncNudge = n; this._applyRate(); } }
  _applyRate() { this.player.setRate(this.rate * (1 + this.nudge + (this.syncNudge || 0))); }
  setKeylock(on) { this.keylock = on; this.player.setKeylock(on); this.emit('state'); }

  // ---------- Cuadrícula / BPM (con deshacer) ----------
  snapshot() {
    const t = this.track;
    return { bpm: t.bpm, firstBeat: t.firstBeat, cuePoint: t.cuePoint, hotcues: t.hotcues.map((c) => (c ? { ...c } : null)) };
  }
  _edit(label, fn) {
    if (!this.track) return;
    const before = this.snapshot();
    fn();
    const after = this.snapshot();
    this.history.push(this.track.id, label, before, after);
    this.library.updateTrack(this.track.id, { bpm: after.bpm, firstBeat: after.firstBeat, cuePoint: after.cuePoint, hotcues: after.hotcues, bpmLocked: true });
  }
  applySnapshot(s) {
    if (!this.track) return;
    Object.assign(this.track, { bpm: s.bpm, firstBeat: s.firstBeat, cuePoint: s.cuePoint, hotcues: s.hotcues.map((c) => (c ? { ...c } : null)) });
    this.library.updateTrack(this.track.id, { bpmLocked: true });
    this.emit('tempo');
    this.emit('state');
  }
  undo() {
    if (!this.track) return null;
    const r = this.history.undo(this.track.id);
    if (r) { this.applySnapshot(r.state); this.notify(`Deshecho: ${r.label}`, 'info'); }
    return r;
  }
  redo() {
    if (!this.track) return null;
    const r = this.history.redo(this.track.id);
    if (r) { this.applySnapshot(r.state); this.notify(`Rehecho: ${r.label}`, 'info'); }
    return r;
  }

  setBpm(bpm) {
    if (!this.track || !(bpm > 20 && bpm < 400)) return;
    const pos = this.position;
    const oldLen = this.beatLen;
    this._edit('BPM', () => {
      this.track.bpm = Math.round(bpm * 100) / 100;
      // mantener el beat más cercano a la posición actual en su sitio
      if (oldLen) {
        const anchor = this.firstBeat + Math.round((pos - this.firstBeat) / oldLen) * oldLen;
        const nl = 60 / this.track.bpm;
        let fb = anchor - Math.floor(anchor / (nl * 4)) * nl * 4;
        this.track.firstBeat = fb;
      }
    });
    this.emit('tempo');
    this.emit('state');
  }
  scaleBpm(f) { if (this.bpm) this.setBpm(this.bpm * f); }
  gridNudge(ms) {
    if (!this.track || !this.beatLen) return;
    this._edit('Mover cuadrícula', () => {
      const bar = this.beatLen * 4;
      let fb = this.track.firstBeat + ms / 1000;
      fb = ((fb % bar) + bar) % bar;
      this.track.firstBeat = fb;
    });
    this.emit('state');
  }
  setDownbeatHere() {
    if (!this.track || !this.beatLen) return;
    const pos = this.position;
    this._edit('Beat 1 aquí', () => {
      const bar = this.beatLen * 4;
      this.track.firstBeat = ((pos % bar) + bar) % bar;
    });
    this.emit('state');
  }
  tap() {
    const now = performance.now();
    if (this.taps.length && now - this.taps[this.taps.length - 1] > 2000) this.taps = [];
    this.taps.push(now);
    if (this.taps.length > 8) this.taps.shift();
    if (this.taps.length >= 4) {
      const iv = [];
      for (let i = 1; i < this.taps.length; i++) iv.push(this.taps[i] - this.taps[i - 1]);
      const avg = iv.reduce((a, b) => a + b, 0) / iv.length;
      const bpm = 60000 / avg / this.rate;
      this.setBpm(Math.round(bpm * 10) / 10);
    }
    this.emit('tap', this.taps.length);
  }

  sessionState() {
    return {
      trackId: this.track?.id || null,
      position: this.loaded ? this.position : 0,
      pitch: this.pitch,
      range: this.range,
      keylock: this.keylock,
      quantize: this.quantize,
      jumpBeats: this.jumpBeats,
    };
  }
}
