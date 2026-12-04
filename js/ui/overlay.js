// Tooltips, avisos (toasts) y diálogo de confirmación integrado (sin ventanas emergentes del navegador).
import { el } from '../core/utils.js';

// ---------- Tooltips ----------
export function initTooltips(getShortcut) {
  const tip = el('div', { class: 'tooltip', role: 'tooltip' });
  document.body.append(tip);
  let timer = null, current = null;
  const hide = () => { clearTimeout(timer); tip.classList.remove('show'); current = null; };
  const show = (target) => {
    const text = target.dataset.tip;
    if (!text) return;
    const ctl = target.dataset.ctl;
    const key = ctl && getShortcut ? getShortcut(ctl) : '';
    tip.innerHTML = '';
    tip.append(el('div', { text }));
    if (key) tip.append(el('div', { class: 'tip-key' }, 'Atajo: ', el('kbd', { text: key })));
    const r = target.getBoundingClientRect();
    tip.classList.add('show');
    const tr = tip.getBoundingClientRect();
    let x = r.left + r.width / 2 - tr.width / 2;
    let y = r.top - tr.height - 8;
    if (y < 6) y = r.bottom + 8;
    x = Math.max(6, Math.min(window.innerWidth - tr.width - 6, x));
    tip.style.left = x + 'px';
    tip.style.top = y + 'px';
  };
  document.addEventListener('pointerover', (e) => {
    const t = e.target.closest?.('[data-tip]');
    if (t === current) return;
    hide();
    if (!t || e.pointerType === 'touch') return;
    current = t;
    timer = setTimeout(() => show(t), 450);
  });
  document.addEventListener('pointerdown', hide, true);
  window.addEventListener('blur', hide);
}

// ---------- Avisos ----------
let toastBox = null;
export function notify(msg, kind = 'info', ms = 4200) {
  if (!toastBox) {
    toastBox = el('div', { class: 'toasts', 'aria-live': 'polite' });
    document.body.append(toastBox);
  }
  // evitar duplicados seguidos
  const last = toastBox.lastElementChild;
  if (last && last.dataset.msg === msg) { last.classList.remove('bump'); void last.offsetWidth; last.classList.add('bump'); return; }
  const t = el('div', { class: `toast toast-${kind}`, dataset: { msg } }, el('span', { text: msg }), el('button', { class: 'toast-x', 'aria-label': 'Cerrar', onclick: () => t.remove() }, '×'));
  toastBox.append(t);
  while (toastBox.children.length > 4) toastBox.firstElementChild.remove();
  setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 300); }, ms);
}

// ---------- Confirmación ----------
export function confirmDialog({ title, message, confirm = 'Confirmar', cancel = 'Cancelar', danger = true }) {
  return new Promise((resolve) => {
    const prev = document.activeElement;
    const close = (v) => { back.remove(); document.removeEventListener('keydown', key, true); prev?.focus?.(); resolve(v); };
    const okBtn = el('button', { class: `btn ${danger ? 'btn-danger' : 'btn-primary'}`, onclick: () => close(true) }, confirm);
    const box = el('div', { class: 'dialog', role: 'alertdialog', 'aria-modal': 'true' },
      el('h3', { text: title }),
      el('p', { text: message }),
      el('div', { class: 'dialog-actions' }, el('button', { class: 'btn', onclick: () => close(false) }, cancel), okBtn));
    const back = el('div', { class: 'dialog-back', onclick: (e) => { if (e.target === back) close(false); } }, box);
    const key = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(false); } };
    document.addEventListener('keydown', key, true);
    document.body.append(back);
    okBtn.focus();
  });
}
