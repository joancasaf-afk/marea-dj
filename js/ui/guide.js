/*
 * Guía de inicio (primera vez) y modo práctica con pasos que se comprueban solos.
 */
import { el } from '../core/utils.js';

const STEPS = [
  { title: 'Bienvenido a MAREA', text: 'Dos decks, un mezclador y tu biblioteca, todo en el navegador. Esta guía te enseña en un minuto a cargar una canción, reproducirla y hacer tu primera mezcla.', demo: true },
  { target: '.lib-toolbar', title: '1 · Añade música', text: 'Pulsa «+ Añadir archivos» o arrastra canciones a la biblioteca. Se analizan BPM, tono y forma de onda automáticamente y se guardan solo en este navegador. ¿No tienes música a mano? Usa «✦ Pistas demo».' },
  { target: '.lib-table-wrap', title: '2 · Carga una pista', text: 'Pulsa el botón A o B de una fila, haz doble clic en ella o arrástrala hasta un deck.' },
  { target: '.deck-A .transport', title: '3 · Reproduce', text: '▶ inicia y pausa. CUE: en pausa marca un punto de inicio; reproduciendo, vuelve a ese punto. Haz clic en la forma de onda para saltar.' },
  { target: '.mix-strips', title: '4 · Ajusta el sonido', text: 'Cada canal tiene ganancia, ecualizador de 3 bandas, filtro y volumen. Doble clic en cualquier knob o fader lo devuelve a su posición inicial.' },
  { target: '.deck-B .mode-row', title: '5 · Sincroniza', text: 'Con una pista sonando en A y otra cargada en B, pulsa SYNC en B: igualará el tempo y, al darle a ▶, entrará a tiempo con A.' },
  { target: '.xf-row', title: '6 · Mezcla', text: 'Mueve el crossfader de A hacia B poco a poco. Truco: baja los GRAVES del deck que entra y súbelos cuando bajes los del que sale.' },
  { target: '.tb-actions', title: 'Siempre a mano', text: '«Práctica» te guía paso a paso en una mezcla real. En «Ajustes» configuras auriculares, atajos de teclado y MIDI. Pasa el ratón sobre cualquier control para ver qué hace.' },
];

export class Onboarding {
  constructor(app) {
    this.app = app;
    this.i = 0;
    this.card = null;
    this.ring = null;
  }
  start() {
    this.i = 0;
    this.render();
  }
  end(done = true) {
    this.card?.remove();
    this.ring?.remove();
    this.card = this.ring = null;
    window.removeEventListener('resize', this._onResize);
    if (done) this.app.setSetting('onboardingDone', true);
  }
  render() {
    this.card?.remove();
    this.ring?.remove();
    const s = STEPS[this.i];
    const last = this.i === STEPS.length - 1;
    this.card = el('div', { class: 'guide-card', role: 'dialog', 'aria-label': s.title },
      el('div', { class: 'guide-step', text: `${this.i + 1} / ${STEPS.length}` }),
      el('h3', { text: s.title }),
      el('p', { text: s.text }),
      s.demo ? el('button', { class: 'btn', type: 'button', onclick: () => this.app.addDemoTracks() }, '✦ Crear pistas demo para practicar') : null,
      el('div', { class: 'guide-actions' },
        el('button', { class: 'btn btn-ghost', type: 'button', onclick: () => this.end(true) }, 'Saltar guía'),
        this.i > 0 ? el('button', { class: 'btn', type: 'button', onclick: () => { this.i--; this.render(); } }, 'Atrás') : null,
        el('button', { class: 'btn btn-primary', type: 'button', onclick: () => { if (last) this.end(true); else { this.i++; this.render(); } } }, last ? 'Empezar' : 'Siguiente')));
    document.body.append(this.card);
    const target = s.target ? document.querySelector(s.target) : null;
    if (target) {
      target.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      this.ring = el('div', { class: 'guide-ring' });
      document.body.append(this.ring);
    }
    this._onResize = () => this.place(target);
    window.addEventListener('resize', this._onResize);
    requestAnimationFrame(() => this.place(target));
  }
  place(target) {
    if (!this.card) return;
    const cr = this.card.getBoundingClientRect();
    if (!target) {
      this.card.style.left = (window.innerWidth - cr.width) / 2 + 'px';
      this.card.style.top = Math.max(60, (window.innerHeight - cr.height) / 3) + 'px';
      return;
    }
    const r = target.getBoundingClientRect();
    Object.assign(this.ring.style, { left: r.left - 6 + 'px', top: r.top - 6 + 'px', width: r.width + 12 + 'px', height: r.height + 12 + 'px' });
    let top = r.bottom + 14;
    if (top + cr.height > window.innerHeight - 10) top = r.top - cr.height - 14;
    if (top < 10) top = Math.min(window.innerHeight - cr.height - 10, r.top + 10);
    let left = r.left + r.width / 2 - cr.width / 2;
    left = Math.max(10, Math.min(window.innerWidth - cr.width - 10, left));
    this.card.style.left = left + 'px';
    this.card.style.top = top + 'px';
  }
}

export class Practice {
  constructor(app) {
    this.app = app;
    const R = app.registry, D = app.decks;
    this.steps = [
      { text: 'Carga una pista en el Deck A.', hint: 'Pulsa «A» en una fila de la biblioteca. Si no tienes música, crea las pistas demo.', target: '.library', done: () => D.A.loaded },
      { text: 'Lleva el crossfader totalmente a la izquierda (A).', hint: 'Así el público solo oye el Deck A.', target: '.xf-row', done: () => R.get('xfader') < -0.85 },
      { text: 'Reproduce el Deck A.', hint: 'Botón ▶ del Deck A (atajo: X).', target: '.deck-A .btn-play', done: () => D.A.playing },
      { text: 'Carga otra pista en el Deck B.', hint: 'Elige una con BPM parecido: activa «Resaltar compatibles» en la biblioteca.', target: '.library', done: () => D.B.loaded && D.B.track?.id !== D.A.track?.id },
      { text: 'Baja los GRAVES del Deck B casi del todo.', hint: 'Así los bombos de las dos pistas no chocarán cuando entre B.', target: '.strip-B', done: () => R.get('B.eq.low') < -0.6 },
      { text: 'Pulsa SYNC en el Deck B.', hint: 'B iguala su tempo al de A.', target: '.deck-B .btn-sync', done: () => D.B.sync },
      { text: 'Reproduce el Deck B al empezar un compás de A.', hint: 'Con SYNC, B entra alineado al beat. Mira el indicador de fase arriba: las dos barras deben coincidir.', target: '.deck-B .btn-play', done: () => D.B.playing && D.A.playing },
      { text: 'Mueve el crossfader despacio hasta el centro.', hint: 'Ahora suenan las dos pistas.', target: '.xf-row', done: () => Math.abs(R.get('xfader')) < 0.2 },
      { text: 'Intercambia los graves: sube los de B y baja los de A.', hint: 'Hazlo de golpe al inicio de un compás para que el bajo cambie limpio.', target: '.mix-strips', done: () => R.get('B.eq.low') > -0.15 && R.get('A.eq.low') < -0.6 },
      { text: 'Termina el crossfader a la derecha (B) y pausa el Deck A.', hint: '¡Mezcla completa! Devuelve los graves de A a su sitio para la próxima.', target: '.xf-row', done: () => R.get('xfader') > 0.85 && !D.A.playing },
    ];
    this.list = el('ol', { class: 'practice-list' });
    this.hint = el('div', { class: 'practice-hint' });
    this.el = el('aside', { class: 'practice', hidden: true, 'aria-label': 'Modo práctica' },
      el('div', { class: 'practice-head' }, el('b', { text: '🎓 Modo práctica: tu primera mezcla' }),
        el('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Cerrar modo práctica', onclick: () => this.close() }, '×')),
      this.list, this.hint,
      el('div', { class: 'practice-actions' },
        el('button', { class: 'btn btn-xs', type: 'button', onclick: () => app.addDemoTracks() }, '✦ Pistas demo'),
        el('button', { class: 'btn btn-xs', type: 'button', onclick: () => this.restart() }, 'Reiniciar')));
    this.doneUpTo = 0;
    this.timer = null;
  }
  open() {
    this.el.hidden = false;
    this.restart();
    clearInterval(this.timer);
    this.timer = setInterval(() => this.tick(), 250);
  }
  close() {
    this.el.hidden = true;
    clearInterval(this.timer);
    document.querySelectorAll('.practice-target').forEach((n) => n.classList.remove('practice-target'));
  }
  toggle() { this.el.hidden ? this.open() : this.close(); }
  restart() { this.doneUpTo = 0; this.render(); }
  tick() {
    let changed = false;
    while (this.doneUpTo < this.steps.length && this.steps[this.doneUpTo].done()) { this.doneUpTo++; changed = true; }
    if (changed) this.render();
  }
  render() {
    this.list.innerHTML = '';
    this.steps.forEach((s, i) => {
      this.list.append(el('li', { class: i < this.doneUpTo ? 'done' : i === this.doneUpTo ? 'current' : '' }, s.text));
    });
    document.querySelectorAll('.practice-target').forEach((n) => n.classList.remove('practice-target'));
    const cur = this.steps[this.doneUpTo];
    if (cur) {
      this.hint.textContent = '💡 ' + cur.hint;
      document.querySelector(cur.target)?.classList.add('practice-target');
    } else {
      this.hint.textContent = '🎉 ¡Has completado tu primera mezcla! Prueba ahora con tus propias pistas, loops y efectos.';
    }
  }
}
