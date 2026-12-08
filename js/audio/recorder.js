/*
 * Grabación de la sesión: graba exactamente lo que sale por el master
 * (decks, efectos, botonera y Estudio) con MediaRecorder.
 */
import { Emitter } from '../core/emitter.js';

export class SessionRecorder extends Emitter {
  constructor(engine) {
    super();
    this.engine = engine;
    this.rec = null;
    this.chunks = [];
    this.startedAt = 0;
    this.supported = typeof MediaRecorder !== 'undefined' && !!engine.ctx.createMediaStreamDestination;
    this.mime = '';
    if (this.supported) {
      for (const m of ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4', 'audio/webm']) {
        if (MediaRecorder.isTypeSupported?.(m)) { this.mime = m; break; }
      }
    }
  }

  get recording() { return !!this.rec && this.rec.state === 'recording'; }
  get elapsed() { return this.recording ? (performance.now() - this.startedAt) / 1000 : 0; }

  start() {
    if (!this.supported) throw new Error('Este navegador no puede grabar audio (MediaRecorder no disponible).');
    if (this.recording) return;
    if (!this.dest) {
      this.dest = this.engine.ctx.createMediaStreamDestination();
      this.engine.masterOut.connect(this.dest);
    }
    this.chunks = [];
    this.rec = new MediaRecorder(this.dest.stream, { mimeType: this.mime || undefined, audioBitsPerSecond: 256000 });
    this.rec.ondataavailable = (e) => { if (e.data.size) this.chunks.push(e.data); };
    this.rec.start(1000);
    this.startedAt = performance.now();
    this.emit('change');
  }

  /** Detiene y devuelve un File con la grabación. */
  stop() {
    return new Promise((resolve) => {
      if (!this.rec) { resolve(null); return; }
      const rec = this.rec;
      rec.onstop = () => {
        const type = rec.mimeType || this.mime || 'audio/webm';
        const ext = type.includes('ogg') ? 'ogg' : type.includes('mp4') ? 'm4a' : 'webm';
        const d = new Date();
        const stamp = `${d.toLocaleDateString()} ${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
        const file = new File(this.chunks, `Grabación de sesión ${stamp.replace(/[\\/:]/g, '-')}.${ext}`, { type });
        file.titleHint = `Grabación de sesión ${stamp}`;
        file.artistHint = 'MAREA · grabación';
        this.rec = null;
        this.chunks = [];
        this.emit('change');
        resolve(file);
      };
      rec.stop();
    });
  }
}
