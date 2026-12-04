/*
 * Envoltorio del AudioWorkletNode de un deck. Mantiene un estado local optimista
 * y extrapola la posición con el reloj del AudioContext para que la interfaz
 * se mueva con suavidad entre informes del hilo de audio.
 */
export class DeckPlayer {
  constructor(ctx) {
    this.ctx = ctx;
    this.sr = ctx.sampleRate;
    this.node = new AudioWorkletNode(ctx, 'deck-processor', {
      numberOfInputs: 0,
      numberOfOutputs: 1,
      outputChannelCount: [2],
    });
    this.seq = 0;
    this.loaded = false;
    this.duration = 0;
    this._pos = 0;         // segundos
    this._time = 0;        // ctx.currentTime del último informe
    this.playing = false;
    this.rate = 1;
    this.loop = null;      // {start, end} en segundos si activo
    this.onEnded = null;
    this.node.port.onmessage = (e) => this._onMsg(e.data);
  }

  _send(msg, transfer) {
    msg.seq = ++this.seq;
    this.node.port.postMessage(msg, transfer || []);
  }

  _onMsg(m) {
    if (m.type === 'pos') {
      if (m.seq < this.seq) return; // informe anterior a la última orden
      this._pos = m.pos / this.sr;
      this._time = m.time;
      this.playing = m.playing;
      if (m.playing) this.pendingStart = null;
    } else if (m.type === 'ended') {
      this.playing = false;
      this._pos = this.duration;
      this.onEnded?.();
    }
  }

  load(L, R) {
    this.duration = L.length / this.sr;
    this.loaded = true;
    this.playing = false;
    this._pos = 0;
    this.loop = null;
    const transfer = [L.buffer];
    if (R && R !== L) transfer.push(R.buffer);
    this._send({ type: 'load', L, R }, transfer);
  }

  unload() {
    this.loaded = false;
    this.playing = false;
    this.duration = 0;
    this._pos = 0;
    this._send({ type: 'unload' });
  }

  play() {
    if (!this.loaded) return;
    this._mark();
    this.playing = true;
    this._time = this.ctx.currentTime;
    this._send({ type: 'play' });
  }

  pause() {
    this._mark();
    this.playing = false;
    this.pendingStart = null;
    this._send({ type: 'pause' });
  }

  /** Arranca exactamente en el instante ctxTime del AudioContext. */
  playAt(ctxTime) {
    if (!this.loaded) return;
    this.pendingStart = ctxTime;
    this._send({ type: 'playAt', time: ctxTime });
  }

  cancelStart() {
    this.pendingStart = null;
    this._send({ type: 'cancelStart' });
  }

  seek(sec) {
    if (!this.loaded) return;
    sec = Math.max(0, Math.min(this.duration - 0.001, sec));
    this._pos = sec;
    this._time = this.ctx.currentTime;
    this._send({ type: 'seek', pos: sec * this.sr });
  }

  setRate(rate) {
    this._mark();
    this.rate = rate;
    this._send({ type: 'rate', rate });
  }

  setKeylock(on) { this._send({ type: 'keylock', on }); }

  setLoop(on, start, end) {
    this.loop = on ? { start, end } : null;
    this._send({ type: 'loop', on, start: start * this.sr, end: end * this.sr });
  }

  /** Fija la posición extrapolada como nueva referencia (antes de cambiar estado). */
  _mark() {
    this._pos = this.position;
    this._time = this.ctx.currentTime;
  }

  get position() {
    if (!this.loaded) return 0;
    let p = this._pos;
    if (!this.playing && this.pendingStart != null && this.ctx.currentTime > this.pendingStart) {
      p += (this.ctx.currentTime - this.pendingStart) * this.rate;
    } else if (this.playing) {
      const dt = Math.max(0, this.ctx.currentTime - this._time);
      p += dt * this.rate;
      if (this.loop && p >= this.loop.end && this._pos < this.loop.end + 0.05) {
        const len = this.loop.end - this.loop.start;
        p = this.loop.start + ((p - this.loop.start) % len);
      }
    }
    return Math.max(0, Math.min(this.duration, p));
  }
}
