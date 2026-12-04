/*
 * Enrutado de salidas: master y preescucha (auriculares / CUE).
 *
 * Modos de preescucha:
 *  - 'none'   : sin preescucha (los botones CUE de canal quedan desactivados y se explica por qué).
 *  - 'split'  : master en el canal izquierdo y auriculares en el derecho (mono).
 *               Funciona en cualquier navegador; requiere un cable divisor estéreo→2×mono
 *               o una interfaz de audio con salidas separadas.
 *  - 'device' : auriculares a otro dispositivo de salida mediante un <audio> con setSinkId.
 *               Solo en navegadores con HTMLMediaElement.setSinkId (Chrome/Edge/Firefox reciente).
 *               Añade algo de latencia extra en los auriculares.
 */

export const OutputSupport = {
  contextSinkId: typeof AudioContext !== 'undefined' && 'setSinkId' in AudioContext.prototype,
  mediaSinkId: typeof HTMLMediaElement !== 'undefined' && 'setSinkId' in HTMLMediaElement.prototype,
  enumerate: !!navigator.mediaDevices?.enumerateDevices,
};

export class OutputRouter {
  constructor(ctx, masterOut, cueBus) {
    this.ctx = ctx;
    this.masterOut = masterOut;
    this.cueBus = cueBus;
    this.mode = 'none';
    // Mezcla de auriculares: cue ↔ master
    this.headCue = ctx.createGain();
    this.headMaster = ctx.createGain();
    this.headVol = ctx.createGain();
    cueBus.connect(this.headCue).connect(this.headVol);
    masterOut.connect(this.headMaster).connect(this.headVol);
    this.setHeadMix(-0.6);
    // Nodos para el modo split
    this.monoMaster = ctx.createGain();
    this.monoMaster.channelCount = 1;
    this.monoMaster.channelCountMode = 'explicit';
    this.monoHead = ctx.createGain();
    this.monoHead.channelCount = 1;
    this.monoHead.channelCountMode = 'explicit';
    this.merger = ctx.createChannelMerger(2);
    this.monoMaster.connect(this.merger, 0, 0);
    this.monoHead.connect(this.merger, 0, 1);
    // Modo device
    this.streamDest = null;
    this.audioEl = null;
    this.cueSinkId = '';
    this.masterSinkId = '';
    this.lastError = '';
    this._wire();
  }

  _disconnectOutputs() {
    try { this.masterOut.disconnect(this.ctx.destination); } catch {}
    try { this.masterOut.disconnect(this.monoMaster); } catch {}
    try { this.headVol.disconnect(); } catch {}
    try { this.merger.disconnect(); } catch {}
  }

  _wire() {
    this._disconnectOutputs();
    if (this.audioEl) { this.audioEl.pause(); }
    if (this.mode === 'split') {
      this.masterOut.connect(this.monoMaster);
      this.headVol.connect(this.monoHead);
      this.merger.connect(this.ctx.destination);
    } else if (this.mode === 'device') {
      this.masterOut.connect(this.ctx.destination);
      if (!this.streamDest) this.streamDest = this.ctx.createMediaStreamDestination();
      this.headVol.connect(this.streamDest);
      if (!this.audioEl) {
        this.audioEl = new Audio();
        this.audioEl.autoplay = true;
      }
      this.audioEl.srcObject = this.streamDest.stream;
      this._applyCueSink();
    } else {
      this.masterOut.connect(this.ctx.destination);
    }
  }

  async _applyCueSink() {
    if (!this.audioEl) return;
    try {
      if (OutputSupport.mediaSinkId) await this.audioEl.setSinkId(this.cueSinkId || '');
      await this.audioEl.play();
      this.lastError = '';
    } catch (e) {
      this.lastError = 'No se pudo usar el dispositivo de auriculares: ' + (e.message || e.name);
      console.warn(e);
    }
  }

  setMode(mode) {
    if (mode === 'device' && !OutputSupport.mediaSinkId) mode = 'none';
    this.mode = mode;
    this._wire();
  }

  get cueAvailable() { return this.mode !== 'none'; }

  async setMasterDevice(id) {
    this.masterSinkId = id || '';
    if (!OutputSupport.contextSinkId) return false;
    try {
      await this.ctx.setSinkId(this.masterSinkId);
      this.lastError = '';
      return true;
    } catch (e) {
      this.lastError = 'No se pudo cambiar la salida principal: ' + (e.message || e.name);
      return false;
    }
  }

  async setCueDevice(id) {
    this.cueSinkId = id || '';
    if (this.mode === 'device') await this._applyCueSink();
  }

  /** x en [-1, 1]: -1 solo CUE, +1 solo master. */
  setHeadMix(x) {
    const t = (x + 1) / 2;
    const now = this.ctx.currentTime;
    this.headCue.gain.setTargetAtTime(Math.cos(t * Math.PI / 2), now, 0.02);
    this.headMaster.gain.setTargetAtTime(Math.sin(t * Math.PI / 2), now, 0.02);
  }

  setHeadVol(v) { this.headVol.gain.setTargetAtTime(v * v, this.ctx.currentTime, 0.02); }

  static async listOutputs() {
    if (!OutputSupport.enumerate) return { devices: [], labelled: false };
    const all = await navigator.mediaDevices.enumerateDevices();
    const devices = all.filter((d) => d.kind === 'audiooutput');
    return { devices, labelled: devices.some((d) => d.label) };
  }

  /** Los navegadores solo muestran nombres de dispositivos tras conceder un permiso de audio. */
  static async requestLabels() {
    const s = await navigator.mediaDevices.getUserMedia({ audio: true });
    s.getTracks().forEach((t) => t.stop());
  }
}
