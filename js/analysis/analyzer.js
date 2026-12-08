// Cola de análisis en un Web Worker (uno a la vez para no saturar la CPU durante la sesión).

export class Analyzer {
  constructor() {
    this.worker = new Worker(new URL('./analyzer-worker.js', import.meta.url));
    this.pending = new Map();
    this.n = 0;
    this.chain = Promise.resolve();
    this.worker.onmessage = (e) => {
      const { id, result, error } = e.data;
      const p = this.pending.get(id);
      if (!p) return;
      this.pending.delete(id);
      if (error) p.reject(new Error(error));
      else p.resolve(result);
    };
  }

  /** audioBuffer → resultado del análisis */
  analyze(audioBuffer) {
    const run = () => new Promise((resolve, reject) => {
      const id = ++this.n;
      const len = audioBuffer.length;
      const mono = new Float32Array(len);
      const chs = audioBuffer.numberOfChannels;
      for (let c = 0; c < chs; c++) {
        const d = audioBuffer.getChannelData(c);
        for (let i = 0; i < len; i++) mono[i] += d[i] / chs;
      }
      this.pending.set(id, { resolve, reject });
      this.worker.postMessage({ id, mono, sr: audioBuffer.sampleRate }, [mono.buffer]);
    });
    const p = this.chain.then(run, run);
    this.chain = p.catch(() => {});
    return p;
  }
}
