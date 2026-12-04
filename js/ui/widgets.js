/*
 * Controles reutilizables vinculados al registro de controles:
 *  - Knob (potenciómetro giratorio)
 *  - Fader (vertical u horizontal)
 *  - bindButton (botón con pulsación/suelta)
 * Doble clic en un knob/fader lo devuelve a su valor por defecto. Mayús = ajuste fino.
 */
import { el, clamp } from '../core/utils.js';

const DEG = Math.PI / 180;
function polar(cx, cy, r, a) { return [cx + r * Math.sin(a), cy - r * Math.cos(a)]; }
function arc(cx, cy, r, a0, a1) {
  if (Math.abs(a1 - a0) < 0.001) return '';
  const [x0, y0] = polar(cx, cy, r, Math.min(a0, a1));
  const [x1, y1] = polar(cx, cy, r, Math.max(a0, a1));
  const large = Math.abs(a1 - a0) > Math.PI ? 1 : 0;
  return `M${x0.toFixed(2)},${y0.toFixed(2)} A${r},${r} 0 ${large} 1 ${x1.toFixed(2)},${y1.toFixed(2)}`;
}

/** Arrastre vertical relativo genérico */
function dragValue(target, { onStart, onDelta, onEnd }) {
  target.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    target.setPointerCapture(e.pointerId);
    let lastY = e.clientY, lastX = e.clientX;
    onStart?.(e);
    const move = (ev) => {
      const dy = lastY - ev.clientY, dx = ev.clientX - lastX;
      lastY = ev.clientY; lastX = ev.clientX;
      onDelta(dx, dy, ev);
    };
    const up = (ev) => {
      target.removeEventListener('pointermove', move);
      target.removeEventListener('pointerup', up);
      target.removeEventListener('pointercancel', up);
      onEnd?.(ev);
    };
    target.addEventListener('pointermove', move);
    target.addEventListener('pointerup', up);
    target.addEventListener('pointercancel', up);
  });
}

export class Knob {
  constructor(registry, id, { label = '', size = 'md', bipolar = false, fmt = null, tip = '', cls = '' } = {}) {
    this.registry = registry;
    this.id = id;
    this.def = registry.def(id);
    this.bipolar = bipolar;
    this.fmt = fmt;
    this.svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    this.svg.setAttribute('viewBox', '0 0 40 40');
    this.svg.innerHTML = `<circle class="k-bg" cx="20" cy="20" r="14"/>
      <path class="k-track" d="${arc(20, 20, 17, -135 * DEG, 135 * DEG)}"/>
      <path class="k-val" d=""/>
      <line class="k-ptr" x1="20" y1="20" x2="20" y2="8"/>`;
    this.valEl = el('div', { class: 'k-value' });
    this.el = el('div', {
      class: `knob knob-${size} ${cls}`,
      'data-ctl': id,
      'data-tip': tip || null,
      tabindex: 0,
      role: 'slider',
      'aria-label': label || this.def?.label || id,
    }, this.svg, el('div', { class: 'k-label', text: label }), this.valEl);
    this.valPath = this.svg.querySelector('.k-val');
    this.ptr = this.svg.querySelector('.k-ptr');
    this._bind();
    registry.on('change:' + id, (v) => this.render(v));
    this.render(registry.get(id));
  }
  _bind() {
    const d = this.def;
    const span = d.max - d.min;
    dragValue(this.el, {
      onStart: () => this.el.classList.add('active'),
      onDelta: (dx, dy, ev) => {
        const k = ev.shiftKey ? 0.0012 : 0.0055;
        this.registry.set(this.id, this.registry.get(this.id) + (dy + dx * 0.3) * k * span);
      },
      onEnd: () => this.el.classList.remove('active'),
    });
    this.el.addEventListener('dblclick', () => this.registry.reset(this.id));
    this.el.addEventListener('wheel', (e) => {
      e.preventDefault();
      const k = e.shiftKey ? 0.004 : 0.02;
      this.registry.set(this.id, this.registry.get(this.id) - Math.sign(e.deltaY) * k * span);
    }, { passive: false });
    this.el.addEventListener('keydown', (e) => {
      const k = e.shiftKey ? 0.01 : 0.05;
      if (e.key === 'ArrowUp' || e.key === 'ArrowRight') { this.registry.set(this.id, this.registry.get(this.id) + k * span); e.preventDefault(); e.stopPropagation(); }
      if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') { this.registry.set(this.id, this.registry.get(this.id) - k * span); e.preventDefault(); e.stopPropagation(); }
      if (e.key === 'Home' || e.key === '0') { this.registry.reset(this.id); e.preventDefault(); e.stopPropagation(); }
    });
  }
  render(v) {
    const d = this.def;
    const n = (v - d.min) / (d.max - d.min);
    const a = (-135 + n * 270) * DEG;
    const a0 = this.bipolar ? 0 : -135 * DEG;
    this.valPath.setAttribute('d', arc(20, 20, 17, a0, a));
    const [x, y] = polar(20, 20, 12, a);
    this.ptr.setAttribute('x2', x.toFixed(2));
    this.ptr.setAttribute('y2', y.toFixed(2));
    const centered = this.bipolar && Math.abs(v - (d.def ?? 0)) < (d.max - d.min) * 0.01;
    this.el.classList.toggle('centered', centered);
    this.el.classList.toggle('changed', !centered && Math.abs(v - (d.def ?? 0)) > 1e-6);
    this.el.setAttribute('aria-valuenow', String(Math.round(v * 100) / 100));
    this.valEl.textContent = this.fmt ? this.fmt(v) : '';
  }
}

export class Fader {
  constructor(registry, id, { orient = 'v', label = '', tip = '', cls = '', marks = null, invert = false } = {}) {
    this.registry = registry;
    this.id = id;
    this.def = registry.def(id);
    this.orient = orient;
    this.invert = invert;
    this.thumb = el('div', { class: 'f-thumb' });
    this.fill = el('div', { class: 'f-fill' });
    this.track = el('div', { class: 'f-track' }, this.fill, this.thumb);
    if (marks) for (const m of marks) this.track.append(el('div', { class: 'f-mark' + (m.major ? ' major' : ''), style: `${orient === 'v' ? 'bottom' : 'left'}:${m.pos * 100}%` }));
    this.el = el('div', {
      class: `fader fader-${orient} ${cls}`,
      'data-ctl': id,
      'data-tip': tip || null,
      tabindex: 0,
      role: 'slider',
      'aria-label': label || this.def?.label || id,
    }, this.track);
    this._bind();
    registry.on('change:' + id, (v) => this.render(v));
    this.render(registry.get(id));
  }
  _norm(v) { const d = this.def; let n = (v - d.min) / (d.max - d.min); return this.invert ? 1 - n : n; }
  _fromNorm(n) { const d = this.def; if (this.invert) n = 1 - n; return d.min + n * (d.max - d.min); }
  _bind() {
    const d = this.def;
    let dragging = false;
    this.track.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      this.track.setPointerCapture(e.pointerId);
      dragging = true;
      this.el.classList.add('active');
      const r = this.track.getBoundingClientRect();
      const onThumb = e.target === this.thumb;
      const startN = this._norm(this.registry.get(this.id));
      const sx = e.clientX, sy = e.clientY;
      if (!onThumb) {
        const n = this.orient === 'v' ? 1 - (e.clientY - r.top) / r.height : (e.clientX - r.left) / r.width;
        this.registry.set(this.id, this._fromNorm(clamp(n, 0, 1)));
      }
      const base = this._norm(this.registry.get(this.id));
      const move = (ev) => {
        if (!dragging) return;
        const fine = ev.shiftKey ? 0.2 : 1;
        const dn = this.orient === 'v' ? -(ev.clientY - sy) / r.height : (ev.clientX - sx) / r.width;
        this.registry.set(this.id, this._fromNorm(clamp((onThumb ? startN : base) + dn * fine, 0, 1)));
      };
      const up = () => {
        dragging = false;
        this.el.classList.remove('active');
        this.track.removeEventListener('pointermove', move);
        this.track.removeEventListener('pointerup', up);
        this.track.removeEventListener('pointercancel', up);
      };
      this.track.addEventListener('pointermove', move);
      this.track.addEventListener('pointerup', up);
      this.track.addEventListener('pointercancel', up);
    });
    this.el.addEventListener('dblclick', () => this.registry.reset(this.id));
    this.el.addEventListener('wheel', (e) => {
      e.preventDefault();
      const k = (e.shiftKey ? 0.005 : 0.03) * (d.max - d.min);
      this.registry.set(this.id, this.registry.get(this.id) - Math.sign(e.deltaY) * k * (this.invert ? -1 : 1));
    }, { passive: false });
    this.el.addEventListener('keydown', (e) => {
      const k = (e.shiftKey ? 0.005 : 0.03) * (d.max - d.min) * (this.invert ? -1 : 1);
      const inc = this.orient === 'v' ? ['ArrowUp', 'ArrowRight'] : ['ArrowRight', 'ArrowUp'];
      const dec = this.orient === 'v' ? ['ArrowDown', 'ArrowLeft'] : ['ArrowLeft', 'ArrowDown'];
      if (inc.includes(e.key)) { this.registry.set(this.id, this.registry.get(this.id) + k); e.preventDefault(); e.stopPropagation(); }
      if (dec.includes(e.key)) { this.registry.set(this.id, this.registry.get(this.id) - k); e.preventDefault(); e.stopPropagation(); }
    });
  }
  render(v) {
    const n = clamp(this._norm(v), 0, 1);
    if (this.orient === 'v') {
      this.thumb.style.bottom = `calc(${n * 100}% - ${n * 22}px)`;
      this.fill.style.height = `${n * 100}%`;
    } else {
      this.thumb.style.left = `calc(${n * 100}% - ${n * 22}px)`;
      this.fill.style.width = `${n * 100}%`;
    }
    this.el.setAttribute('aria-valuenow', String(Math.round(v * 100) / 100));
    const d = this.def;
    this.el.classList.toggle('changed', Math.abs(v - (d.def ?? 0)) > (d.max - d.min) * 0.005);
  }
}

/** Botón vinculado a un control con pulsación/suelta (para CUE, nudge, etc.). */
export function bindButton(btn, registry, id, { onPressExtra } = {}) {
  btn.dataset.ctl = id;
  let down = false;
  btn.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    if (onPressExtra && onPressExtra(e) === false) return;
    down = true;
    btn.setPointerCapture?.(e.pointerId);
    registry.press(id, 'ui');
  });
  const up = () => { if (down) { down = false; registry.release(id, 'ui'); } };
  btn.addEventListener('pointerup', up);
  btn.addEventListener('pointercancel', up);
  btn.addEventListener('keydown', (e) => {
    if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) { e.preventDefault(); e.stopPropagation(); registry.press(id, 'ui'); }
  });
  btn.addEventListener('keyup', (e) => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); registry.release(id, 'ui'); }
  });
  return btn;
}

export function ctlButton(registry, id, text, { cls = '', tip = '' } = {}) {
  const b = el('button', { class: `btn ${cls}`, type: 'button', 'data-tip': tip || null }, text);
  return bindButton(b, registry, id);
}
