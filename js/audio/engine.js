/*
 * Motor de audio: crea el AudioContext, carga el AudioWorklet de los decks
 * y construye el bus master (FX master → volumen → limitador → salida).
 */
import { MixerChannel, InsertPoint, StereoMeter } from './mixer-channel.js';
import { DeckPlayer } from './deck-player.js';
import { FxRack } from './fx.js';
import { OutputRouter } from './output.js';

export class AudioEngine {
  async init({ latencyHint = 'interactive' } = {}) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) throw new Error('Este navegador no soporta Web Audio API.');
    this.ctx = new AC({ latencyHint });
    if (!this.ctx.audioWorklet) throw new Error('Este navegador no soporta AudioWorklet (necesario para los decks). Usa Chrome, Edge, Firefox o Safari recientes.');
    await this.ctx.audioWorklet.addModule(new URL('./deck-processor.js', import.meta.url));

    const ctx = this.ctx;
    this.masterBus = ctx.createGain();
    this.cueBus = ctx.createGain();
    this.masterInsert = new InsertPoint(ctx);
    this.masterGain = ctx.createGain();
    this.masterGain.gain.value = 0.8;
    this.limiter = ctx.createDynamicsCompressor();
    this.limiter.threshold.value = -1.5;
    this.limiter.knee.value = 0;
    this.limiter.ratio.value = 20;
    this.limiter.attack.value = 0.002;
    this.limiter.release.value = 0.12;
    this.masterOut = ctx.createGain();

    this.masterBus.connect(this.masterInsert.pre);
    this.masterInsert.post.connect(this.masterGain);
    this.masterMeter = new StereoMeter(ctx, this.masterGain); // pre-limitador: muestra el clipping real
    this.limiterOn = true;
    this._wireLimiter();

    this.router = new OutputRouter(ctx, this.masterOut, this.cueBus);
    this.fx = new FxRack(ctx);
    this.channels = {};
    this.players = {};
    for (const id of ['A', 'B']) {
      this.channels[id] = new MixerChannel(ctx, { masterBus: this.masterBus, cueBus: this.cueBus });
      this.players[id] = new DeckPlayer(ctx);
      this.players[id].node.connect(this.channels[id].input);
    }
    this.fxTarget = null;
  }

  _wireLimiter() {
    try { this.masterGain.disconnect(this.limiter); } catch {}
    try { this.masterGain.disconnect(this.masterOut); } catch {}
    try { this.limiter.disconnect(); } catch {}
    if (this.limiterOn) this.masterGain.connect(this.limiter).connect(this.masterOut);
    else this.masterGain.connect(this.masterOut);
  }

  setLimiter(on) { this.limiterOn = !!on; this._wireLimiter(); }

  setMasterVolume(v) { this.masterGain.gain.setTargetAtTime(v * v, this.ctx.currentTime, 0.02); }

  /** target: 'A' | 'B' | 'M' */
  setFxTarget(target) {
    if (this.fxTarget === target) return;
    const insertFor = (t) => (t === 'M' ? this.masterInsert : this.channels[t]?.insert);
    if (this.fxTarget) insertFor(this.fxTarget)?.setUnit(null);
    this.fxTarget = target;
    insertFor(target)?.setUnit(this.fx);
  }

  async resume() {
    if (this.ctx.state !== 'running') {
      try { await this.ctx.resume(); } catch {}
    }
    return this.ctx.state === 'running';
  }

  get latencyMs() {
    const c = this.ctx;
    return Math.round(((c.baseLatency || 0) + (c.outputLatency || 0)) * 1000);
  }

  decode(arrayBuffer) {
    return new Promise((resolve, reject) => {
      const p = this.ctx.decodeAudioData(arrayBuffer, resolve, (e) => reject(e || new Error('decode')));
      if (p && p.catch) p.catch(reject);
    });
  }
}
