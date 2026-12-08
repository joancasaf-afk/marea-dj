/* AudioWorklet del Estudio: secuenciador + sintetizadores en el hilo de audio. */
import { StudioEngine } from './synth.js';

class StudioProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.e = new StudioEngine(sampleRate);
    this.n = 0;
    this.lastStep = -1;
    this.port.onmessage = (ev) => {
      const m = ev.data, e = this.e;
      switch (m.type) {
        case 'project': e.setProject(m.project); break;
        case 'play': e.start(m.mode, m.opts || {}); break;
        case 'stop': e.stop(); break;
        case 'launchClip': e.launchClip(m.track, m.idx); break;
        case 'launchScene': e.launchScene(m.idx); break;
        case 'preview': e.preview(m.track, m.what); break;
        case 'oneshot': e.oneshot(m.lane, m.vel); break;
        case 'sfxGain': e.sfxGain = m.g; break;
      }
      this.report();
    };
  }
  report() {
    const e = this.e;
    this.port.postMessage({ type: 'pos', step: e.step, playing: e.playing, mode: e.mode, active: e.active, queued: e.queued, block: e.arrBlock, ended: e.ended, peak: e.peak, launch: e.launchStep });
  }
  process(inputs, outputs) {
    const o = outputs[0];
    const L = o[0], R = o[1] || o[0];
    this.e.render(L, R, L.length);
    if (++this.n % 4 === 0 || this.e.step !== this.lastStep) { this.lastStep = this.e.step; if (this.n % 2 === 0) this.report(); }
    return true;
  }
}
registerProcessor('studio-processor', StudioProcessor);
