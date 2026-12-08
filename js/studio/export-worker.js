/* Exporta el arreglo completo a audio sin conexión (más rápido que tiempo real). */
import { StudioEngine } from './synth.js';

self.onmessage = (ev) => {
  const { project, sr } = ev.data;
  try {
    const e = new StudioEngine(sr);
    e.setProject(project);
    const bars = e.totalBars();
    if (!bars) throw new Error('El arreglo está vacío.');
    const total = Math.ceil(bars * 16 * e.stepLen() + sr * 2.5);
    const L = new Float32Array(total), R = new Float32Array(total);
    e.start('arrangement');
    const chunk = 2048;
    let lastP = 0;
    for (let o = 0; o < total; o += chunk) {
      e.render(L, R, Math.min(chunk, total - o), o);
      const p = o / total;
      if (p - lastP > 0.05) { lastP = p; self.postMessage({ type: 'progress', p }); }
    }
    self.postMessage({ type: 'done', L, R, sr }, [L.buffer, R.buffer]);
  } catch (err) {
    self.postMessage({ type: 'error', message: err.message || String(err) });
  }
};
