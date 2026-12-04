/*
 * Formas de onda en 3 bandas (graves / medios / agudos):
 *  - Overview: pista completa, clic o arrastre para saltar.
 *  - ZoomWave: vista ampliada centrada en el cabezal, con cuadrícula de beats.
 *    Arrastrar en pausa = buscar; arrastrar reproduciendo = empujar el tempo (como un jog).
 */
import { clamp } from '../core/utils.js';

export const PALETTES = {
  A: { low: '#1d4ed8', mid: '#38bdf8', high: '#e0f6ff', accent: '#3db8ff' },
  B: { low: '#c2410c', mid: '#fb923c', high: '#fff1e0', accent: '#ff8a3d' },
};

function fitCanvas(c) {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = Math.max(1, Math.round(c.clientWidth * dpr));
  const h = Math.max(1, Math.round(c.clientHeight * dpr));
  if (c.width !== w || c.height !== h) { c.width = w; c.height = h; return true; }
  return false;
}

function drawBands(g, wave, x0, x1, H, binAt, pal, scale = 1) {
  // binAt(x) -> [b0, b1) rango de bins para la columna x
  const d = wave.data;
  const n = d.length / 4;
  const mid = H / 2;
  const cols = x1 - x0;
  const lo = new Float32Array(cols), mi = new Float32Array(cols), hi = new Float32Array(cols);
  for (let x = x0; x < x1; x++) {
    let [b0, b1] = binAt(x);
    if (b1 <= 0 || b0 >= n) continue;
    b0 = Math.max(0, b0); b1 = Math.min(n, Math.max(b0 + 1, b1));
    let l = 0, m = 0, h = 0;
    for (let b = b0; b < b1; b++) {
      const o = b * 4;
      if (d[o + 1] > l) l = d[o + 1];
      if (d[o + 2] > m) m = d[o + 2];
      if (d[o + 3] > h) h = d[o + 3];
    }
    lo[x - x0] = l; mi[x - x0] = m; hi[x - x0] = h;
  }
  const layers = [[lo, pal.low, 0.95], [mi, pal.mid, 0.72], [hi, pal.high, 0.5]];
  for (const [arr, color, k] of layers) {
    g.fillStyle = color;
    g.beginPath();
    for (let i = 0; i < cols; i++) {
      const a = (arr[i] / 255) * mid * k * scale;
      if (a < 0.5) continue;
      g.rect(x0 + i, mid - a, 1, a * 2);
    }
    g.fill();
  }
}

export class Overview {
  constructor(canvas, deck) {
    this.c = canvas;
    this.g = canvas.getContext('2d');
    this.deck = deck;
    this.pal = PALETTES[deck.id];
    this.cache = null;
    this.cacheKey = '';
    this._bind();
  }
  _bind() {
    const seekAt = (e) => {
      const d = this.deck;
      if (!d.loaded) return;
      const r = this.c.getBoundingClientRect();
      const t = clamp((e.clientX - r.left) / r.width, 0, 1) * d.duration;
      d.seek(t);
    };
    this.c.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      this.c.setPointerCapture(e.pointerId);
      seekAt(e);
      const mv = (ev) => seekAt(ev);
      const up = () => { this.c.removeEventListener('pointermove', mv); this.c.removeEventListener('pointerup', up); };
      this.c.addEventListener('pointermove', mv);
      this.c.addEventListener('pointerup', up);
    });
  }
  _buildCache() {
    const W = this.c.width, H = this.c.height;
    const wave = this.deck.wave;
    const key = `${W}x${H}:${this.deck.track?.id}:${wave ? wave.data.length : 0}`;
    if (key === this.cacheKey) return;
    this.cacheKey = key;
    if (!wave) { this.cache = null; return; }
    const oc = document.createElement('canvas');
    oc.width = W; oc.height = H;
    const g = oc.getContext('2d');
    const n = wave.data.length / 4;
    drawBands(g, wave, 0, W, H, (x) => [Math.floor(x * n / W), Math.floor((x + 1) * n / W)], this.pal);
    this.cache = oc;
  }
  draw(now) {
    fitCanvas(this.c);
    const g = this.g, W = this.c.width, H = this.c.height;
    const d = this.deck;
    g.clearRect(0, 0, W, H);
    if (!d.loaded) {
      g.fillStyle = 'rgba(255,255,255,0.05)';
      g.fillRect(0, H / 2 - 1, W, 2);
      return;
    }
    this._buildCache();
    const dur = d.duration || 1;
    if (this.cache) g.drawImage(this.cache, 0, 0);
    else {
      g.fillStyle = 'rgba(255,255,255,0.25)';
      g.font = `${12 * (W / this.c.clientWidth)}px system-ui`;
      g.fillText('Analizando forma de onda…', 8, H / 2 + 4);
    }
    const pos = d.position;
    const px = (pos / dur) * W;
    // marcas de frase (cada 16 compases)
    if (d.beatLen) {
      g.fillStyle = 'rgba(255,255,255,0.18)';
      const phrase = d.beatLen * 64;
      for (let t = d.firstBeat; t < dur; t += phrase) g.fillRect(Math.round(t / dur * W), 0, 1, H * 0.18);
    }
    // loop
    if (d.loop.end > d.loop.start) {
      g.fillStyle = d.loop.active ? 'rgba(61,220,132,0.28)' : 'rgba(61,220,132,0.1)';
      g.fillRect(d.loop.start / dur * W, 0, Math.max(2, (d.loop.end - d.loop.start) / dur * W), H);
    }
    // parte reproducida
    g.fillStyle = 'rgba(8,10,14,0.55)';
    g.fillRect(0, 0, px, H);
    // aviso de final de pista
    const remaining = dur - pos;
    if (d.playing && remaining < 30 && Math.floor(now / 400) % 2 === 0) {
      g.strokeStyle = '#ff4d5e';
      g.lineWidth = 3;
      g.strokeRect(1.5, 1.5, W - 3, H - 3);
    }
    // hot cues
    const tri = Math.max(5, H * 0.16);
    d.track.hotcues.forEach((c) => {
      if (!c) return;
      const x = c.t / dur * W;
      g.fillStyle = c.color;
      g.fillRect(x - 0.5, 0, 1.5, H);
      g.beginPath(); g.moveTo(x - tri * 0.7, H); g.lineTo(x + tri * 0.7, H); g.lineTo(x, H - tri); g.fill();
    });
    // punto CUE
    if (d.track.cuePoint != null) {
      const x = d.track.cuePoint / dur * W;
      g.fillStyle = '#ffb020';
      g.beginPath(); g.moveTo(x - tri * 0.7, 0); g.lineTo(x + tri * 0.7, 0); g.lineTo(x, tri); g.fill();
    }
    // marcas del Auto DJ
    for (const m of d.marks || []) {
      const x = m.t / dur * W;
      g.fillStyle = '#c084fc';
      g.fillRect(x - 1, 0, 2, H);
    }
    // cabezal
    g.fillStyle = '#ffffff';
    g.fillRect(Math.round(px) - 1, 0, 2, H);
  }
}

export class ZoomWave {
  constructor(canvas, deck) {
    this.c = canvas;
    this.g = canvas.getContext('2d');
    this.deck = deck;
    this.pal = PALETTES[deck.id];
    this.secs = 8;
    this.dragging = false;
    this._bind();
  }
  setZoom(secs) { this.secs = clamp(secs, 2, 32); }
  zoomIn() { this.setZoom(this.secs / 1.5); }
  zoomOut() { this.setZoom(this.secs * 1.5); }
  _bind() {
    this.c.addEventListener('wheel', (e) => {
      e.preventDefault();
      if (e.deltaY < 0) this.zoomIn(); else this.zoomOut();
      this.onZoom?.(this.secs);
    }, { passive: false });
    this.c.addEventListener('pointerdown', (e) => {
      const d = this.deck;
      if (e.button !== 0 || !d.loaded) return;
      this.c.setPointerCapture(e.pointerId);
      this.dragging = true;
      let lastX = e.clientX;
      let resetT = null;
      const w = this.c.getBoundingClientRect().width;
      const move = (ev) => {
        const dx = ev.clientX - lastX;
        lastX = ev.clientX;
        if (d.playing) {
          d.setNudge(clamp(-dx * 0.006, -0.3, 0.3));
          clearTimeout(resetT);
          resetT = setTimeout(() => d.setNudge(0), 70);
        } else {
          d.seek(d.position - dx * this.secs / w);
        }
      };
      const up = () => {
        this.dragging = false;
        clearTimeout(resetT);
        d.setNudge(0);
        this.c.removeEventListener('pointermove', move);
        this.c.removeEventListener('pointerup', up);
        this.c.removeEventListener('pointercancel', up);
      };
      this.c.addEventListener('pointermove', move);
      this.c.addEventListener('pointerup', up);
      this.c.addEventListener('pointercancel', up);
    });
  }
  draw() {
    fitCanvas(this.c);
    const g = this.g, W = this.c.width, H = this.c.height;
    const d = this.deck;
    const dpr = W / Math.max(1, this.c.clientWidth);
    g.clearRect(0, 0, W, H);
    g.fillStyle = 'rgba(255,255,255,0.025)';
    g.fillRect(0, 0, W, H);
    if (!d.loaded) {
      g.fillStyle = 'rgba(255,255,255,0.28)';
      g.font = `${13 * dpr}px system-ui, sans-serif`;
      g.textAlign = 'center';
      g.fillText(d.loading ? `Deck ${d.id} · cargando…` : `Deck ${d.id} · arrastra aquí una pista de la biblioteca`, W / 2, H / 2 + 4 * dpr);
      g.textAlign = 'left';
      return;
    }
    const pos = d.position;
    const spp = this.secs / W; // segundos por píxel
    const t0 = pos - (W / 2) * spp;
    const wave = d.wave;
    // loop
    if (d.loop.end > d.loop.start) {
      const x0 = (d.loop.start - t0) / spp, x1 = (d.loop.end - t0) / spp;
      g.fillStyle = d.loop.active ? 'rgba(61,220,132,0.2)' : 'rgba(61,220,132,0.07)';
      g.fillRect(x0, 0, x1 - x0, H);
      g.fillStyle = 'rgba(61,220,132,0.9)';
      g.fillRect(x0, 0, 2 * dpr, H); g.fillRect(x1 - 2 * dpr, 0, 2 * dpr, H);
    }
    if (d.loopIn != null) {
      g.fillStyle = 'rgba(61,220,132,0.9)';
      g.fillRect((d.loopIn - t0) / spp, 0, 2 * dpr, H);
    }
    // forma de onda
    if (wave) {
      const bps = wave.binsPerSec;
      drawBands(g, wave, 0, W, H, (x) => {
        const ta = t0 + x * spp, tb = ta + spp;
        return [Math.floor(ta * bps), Math.floor(tb * bps)];
      }, this.pal, 0.92);
    }
    // cuadrícula
    if (d.beatLen) {
      const bl = d.beatLen;
      let k = Math.floor((t0 - d.firstBeat) / bl);
      const tEnd = t0 + W * spp;
      g.font = `${10 * dpr}px system-ui, sans-serif`;
      for (let t = d.firstBeat + k * bl; t <= tEnd; t += bl, k++) {
        if (t < -0.05) continue;
        const x = Math.round((t - t0) / spp);
        const bar = ((k % 4) + 4) % 4 === 0;
        g.fillStyle = bar ? 'rgba(255,255,255,0.55)' : 'rgba(255,255,255,0.16)';
        g.fillRect(x, 0, bar ? 2 * dpr : dpr, bar ? H : H * 0.14);
        if (!bar) g.fillRect(x, H - H * 0.14, dpr, H * 0.14);
        if (bar && bl / spp > 9 * dpr) {
          g.fillStyle = 'rgba(255,255,255,0.6)';
          g.fillText(String(Math.floor(k / 4) + 1), x + 3 * dpr, 11 * dpr);
        }
      }
    }
    // hot cues
    d.track.hotcues.forEach((c, i) => {
      if (!c) return;
      const x = (c.t - t0) / spp;
      if (x < -20 || x > W + 20) return;
      g.fillStyle = c.color;
      g.fillRect(x - dpr, 0, 2 * dpr, H);
      g.fillRect(x, H - 15 * dpr, 13 * dpr, 15 * dpr);
      g.fillStyle = '#0b0d12';
      g.font = `bold ${10 * dpr}px system-ui, sans-serif`;
      g.fillText(String(i + 1), x + 3.5 * dpr, H - 4 * dpr);
    });
    if (d.track.cuePoint != null) {
      const x = (d.track.cuePoint - t0) / spp;
      g.fillStyle = '#ffb020';
      g.beginPath(); g.moveTo(x - 6 * dpr, 0); g.lineTo(x + 6 * dpr, 0); g.lineTo(x, 8 * dpr); g.fill();
      g.fillRect(x - 0.5 * dpr, 0, dpr, H);
    }
    // marcas del Auto DJ
    for (const m of d.marks || []) {
      const x = (m.t - t0) / spp;
      if (x < -80 || x > W + 10) continue;
      g.fillStyle = '#c084fc';
      g.fillRect(x - dpr, 0, 2 * dpr, H);
      g.font = `bold ${10 * dpr}px system-ui, sans-serif`;
      const tw = g.measureText(m.label).width + 8 * dpr;
      g.fillRect(x, 0, tw, 14 * dpr);
      g.fillStyle = '#0b0d12';
      g.fillText(m.label, x + 4 * dpr, 10.5 * dpr);
    }
    // cabezal
    g.fillStyle = 'rgba(255,255,255,0.95)';
    g.fillRect(Math.round(W / 2) - dpr, 0, 2 * dpr, H);
    // inicio / fin de pista
    g.fillStyle = 'rgba(6,8,12,0.75)';
    if (t0 < 0) g.fillRect(0, 0, -t0 / spp, H);
    const endX = (d.duration - t0) / spp;
    if (endX < W) g.fillRect(endX, 0, W - endX, H);
  }
}
