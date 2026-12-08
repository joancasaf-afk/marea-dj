// Utilidades compartidas (sin dependencias)

export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const dbToGain = (db) => Math.pow(10, db / 20);
export const gainToDb = (g) => (g <= 1e-9 ? -Infinity : 20 * Math.log10(g));

export function uid() {
  if (crypto.randomUUID) return crypto.randomUUID();
  return 'id-' + Math.random().toString(36).slice(2) + Date.now().toString(36);
}

export function fmtTime(sec, tenths = false) {
  if (!isFinite(sec) || sec < 0) sec = 0;
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  const base = `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  if (!tenths) return base;
  return base + '.' + Math.floor((sec * 10) % 10);
}

export function fmtBpm(b) {
  if (!b || !isFinite(b)) return '—';
  return b.toFixed(2);
}

export function debounce(fn, ms) {
  let t = null;
  const d = (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), ms);
  };
  d.flush = (...args) => { clearTimeout(t); fn(...args); };
  return d;
}

export function el(tag, attrs = {}, ...children) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k === 'text') e.textContent = v;
    else if (k === 'html') e.innerHTML = v;
    else if (k.startsWith('on') && typeof v === 'function') e.addEventListener(k.slice(2), v);
    else if (k === 'dataset') Object.assign(e.dataset, v);
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) {
    if (c == null || c === false) continue;
    e.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return e;
}

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

export function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// --- Tonalidad ---
export const PITCH_NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];

/** keyIndex: 0-11 mayores (C..B), 12-23 menores (Cm..Bm) */
export function keyName(keyIndex) {
  if (keyIndex == null || keyIndex < 0) return '—';
  const pc = keyIndex % 12;
  return PITCH_NAMES[pc] + (keyIndex >= 12 ? 'm' : '');
}

/** Código de la rueda armónica (1-12 + A menor / B mayor). */
export function wheelCode(keyIndex) {
  if (keyIndex == null || keyIndex < 0) return '';
  const minor = keyIndex >= 12;
  const pc = keyIndex % 12;
  const majorPc = minor ? (pc + 3) % 12 : pc;
  const num = ((majorPc * 7) % 12 + 7) % 12 + 1;
  return num + (minor ? 'A' : 'B');
}

export function shiftKey(keyIndex, semis) {
  if (keyIndex == null || keyIndex < 0) return keyIndex;
  const minor = keyIndex >= 12;
  const pc = (((keyIndex % 12) + Math.round(semis)) % 12 + 12) % 12;
  return pc + (minor ? 12 : 0);
}

/** Compatibilidad armónica según la rueda: misma, ±1, o relativa. */
export function keysCompatible(a, b) {
  if (a == null || b == null || a < 0 || b < 0) return false;
  const ca = wheelCode(a), cb = wheelCode(b);
  const na = parseInt(ca), nb = parseInt(cb);
  const la = ca.slice(-1), lb = cb.slice(-1);
  if (na === nb) return true;
  if (la === lb) {
    const d = Math.abs(na - nb);
    return d === 1 || d === 11;
  }
  return false;
}

export function parseFilenameMeta(name) {
  const base = name.replace(/\.[^.]+$/, '').replace(/_/g, ' ').trim();
  const m = base.match(/^(.+?)\s+[-–—]\s+(.+)$/);
  if (m) return { artist: m[1].trim(), title: m[2].trim() };
  return { artist: '', title: base };
}
