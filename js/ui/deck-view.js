/*
 * Vista de un deck: cabecera, lecturas, overview, transporte, hot cues, loops,
 * beat jump, edición de cuadrícula y columna de tempo.
 */
import { el, fmtTime, keyName, wheelCode, escapeHtml } from '../core/utils.js';
import { LOOP_SIZES, JUMP_SIZES, PITCH_RANGES, HOTCUE_COLORS, ROLL_LABELS } from '../deck/deck.js';
import { ctlButton, bindButton, Fader } from './widgets.js';
import { Overview } from './waveform.js';

export class DeckView {
  constructor(app, deck) {
    this.app = app;
    this.deck = deck;
    const R = app.registry;
    const id = deck.id;
    const B = (key, text, tip, cls = '') => ctlButton(R, `${id}.${key}`, text, { tip, cls });

    // --- Cabecera ---
    this.titleEl = el('div', { class: 't-title', text: 'Sin pista' });
    this.artistEl = el('div', { class: 't-artist', text: 'Arrastra una pista desde la biblioteca o pulsa ' + id + ' en su fila' });
    this.loadedLed = el('span', { class: 'led', 'data-tip': 'Indicador de pista cargada' });
    this.ejectBtn = el('button', { class: 'icon-btn', type: 'button', 'data-tip': 'Expulsar la pista del deck', onclick: () => deck.eject() }, '⏏');
    const head = el('header', { class: 'deck-head' },
      el('div', { class: 'deck-badge', text: id }),
      el('div', { class: 'deck-title' }, this.titleEl, this.artistEl),
      this.loadedLed, app.helpBtn?.('decks', 'Manual: para qué sirve cada parte del deck'), this.ejectBtn);

    // --- Lecturas ---
    const ro = (label, tip) => {
      const big = el('span', { class: 'ro-big', text: '—' });
      const sub = el('span', { class: 'ro-sub', text: '' });
      const box = el('div', { class: 'ro', 'data-tip': tip }, el('span', { class: 'ro-label', text: label }), big, sub);
      return { box, big, sub };
    };
    this.roBpm = ro('BPM', 'BPM efectivo (con el tempo aplicado). Debajo: BPM original de la pista.');
    this.roTempo = ro('Tempo', 'Variación de velocidad respecto a la original.');
    this.roKey = ro('Tono', 'Tonalidad estimada y su código en la rueda armónica. Si el key lock está apagado, el tono cambia con el tempo.');
    this.roTime = ro('Tiempo', 'Tiempo transcurrido y restante.');
    this.beatDots = el('span', { class: 'beat-dots' }, ...[0, 1, 2, 3].map(() => el('i')));
    this.roBar = ro('Compás', 'Compás y beat actuales según la cuadrícula.');
    this.roBar.sub.replaceWith(this.beatDots);
    this.syncBadge = el('span', { class: 'sync-badge' });
    const readouts = el('div', { class: 'deck-readouts' }, this.roBpm.box, this.roTempo.box, this.roKey.box, this.roTime.box, this.roBar.box);

    // --- Overview ---
    this.ovCanvas = el('canvas', { class: 'overview', 'data-tip': 'Vista general de la pista. Haz clic o arrastra para saltar a cualquier punto.' });
    this.overview = new Overview(this.ovCanvas, deck);

    // --- Transporte ---
    const cueBtn = B('cue', 'CUE', 'En pausa: marca el punto CUE (o, si ya estás en él, lo preescucha mientras mantienes pulsado). Reproduciendo: vuelve al punto CUE y pausa.', 'btn-cue');
    const playBtn = B('play', '▶︎ ❚❚', 'Reproducir / pausar', 'btn-play');
    const transport = el('div', { class: 'transport' }, cueBtn, playBtn,
      el('div', { class: 'transport-small' },
        B('start', '⏮', 'Volver al inicio de la pista (sin detener)'),
        B('stop', '⏹', 'Detener: pausa y vuelve al inicio'),
        B('brake', 'FRENO', 'Freno de vinilo: la canción se para frenando en un segundo. Efecto clásico para cortar una canción en seco.', 'btn-brake')));

    const modes = el('div', { class: 'mode-row' },
      B('sync', 'SYNC', 'Iguala el BPM con el otro deck y alinea los beats al reproducir. Vuelve a pulsar para desactivar.', 'btn-sync'),
      this.syncBadge,
      B('keylock', 'KEY LOCK', 'Mantiene el tono original aunque cambies la velocidad (estiramiento de tiempo).', 'btn-mode'),
      B('quant', 'Q', 'Cuantización: hot cues, CUE y loops se ajustan al beat más cercano.', 'btn-mode btn-q'));

    // --- Hot cues ---
    this.hcButtons = [];
    const hcGrid = el('div', { class: 'hotcues' });
    for (let i = 0; i < 8; i++) {
      const b = el('button', { class: 'pad', type: 'button', 'data-tip': `Hot Cue ${i + 1}: vacío = guardar posición; lleno = saltar. Mayús+clic o clic derecho = borrar.` },
        el('span', { class: 'pad-n', text: String(i + 1) }), el('span', { class: 'pad-t', text: '' }));
      b.style.setProperty('--pad', HOTCUE_COLORS[i]);
      bindButton(b, R, `${id}.hc${i + 1}`, {
        onPressExtra: (e) => { if (e.shiftKey && deck.padMode === 'hotcue') { deck.deleteHotcue(i); return false; } return true; },
      });
      b.addEventListener('contextmenu', (e) => { e.preventDefault(); if (deck.padMode === 'hotcue') deck.deleteHotcue(i); });
      this.hcButtons.push(b);
      hcGrid.append(b);
    }
    this.padTitle = el('span', { text: 'Hot Cues' });
    const hcSec = el('div', { class: 'section' },
      el('div', { class: 'sec-title sec-flex' }, this.padTitle,
        el('span', { class: 'sec-tools' },
          ctlButton(R, `${id}.padMode`, 'ROLL', { cls: 'btn-xxs btn-mode', tip: 'Cambia los pads a LOOP ROLL: mientras mantienes un pad repite un trozo de 1/16 a 8 beats; al soltar, la canción sigue como si nada (slip).' }),
          app.helpBtn?.('pads'))),
      hcGrid);

    // --- Loops + beat jump ---
    const loopRow = el('div', { class: 'loop-row' },
      ...LOOP_SIZES.map((n) => B(`loop${n}`, String(n), `Loop automático de ${n} beat${n > 1 ? 's' : ''}. Pulsa otra vez para salir.`, 'btn-loop')),
      B('loopHalf', '½', 'Reduce el loop a la mitad'),
      B('loopDouble', '×2', 'Duplica la longitud del loop'));
    const loopRow2 = el('div', { class: 'loop-row' },
      B('loopIn', 'IN', 'Marca el inicio de un loop manual'),
      B('loopOut', 'OUT', 'Marca el final y activa el loop manual'),
      B('reloop', 'RELOOP / EXIT', 'Sale del loop activo o vuelve a entrar en el último loop', 'btn-wide'));
    this.jumpSel = el('select', { class: 'sel', 'data-tip': 'Tamaño del salto (1 beat o compases de 4 beats)', 'aria-label': 'Tamaño del beat jump' },
      ...JUMP_SIZES.map((n) => el('option', { value: n, text: n === 1 ? '1 beat' : `${n / 4 < 1 ? n + ' beats' : n / 4 + (n / 4 === 1 ? ' compás' : ' compases')}` })));
    this.jumpSel.value = String(deck.jumpBeats);
    this.jumpSel.addEventListener('change', () => { deck.jumpBeats = Number(this.jumpSel.value); app.saveSession(); });
    const jumpRow = el('div', { class: 'jump-row' },
      B('jumpBack', '◀◀', 'Beat jump: retrocede el tamaño elegido (mueve también el loop activo)'),
      this.jumpSel,
      B('jumpFwd', '▶▶', 'Beat jump: avanza el tamaño elegido (mueve también el loop activo)'));
    const loopSec = el('div', { class: 'section' }, el('div', { class: 'sec-title sec-flex' }, el('span', { text: 'Loop · Beat jump' }), app.helpBtn?.('loops')), loopRow, loopRow2, jumpRow);

    // --- Cuadrícula ---
    this.bpmInput = el('input', { class: 'inp bpm-inp', type: 'number', step: '0.01', min: '40', max: '300', 'aria-label': 'BPM de la pista', 'data-tip': 'Escribe el BPM correcto y pulsa Intro' });
    this.bpmInput.addEventListener('change', () => { const v = parseFloat(this.bpmInput.value); if (v) deck.setBpm(v); });
    this.bpmInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') this.bpmInput.blur(); e.stopPropagation(); });
    this.undoBtn = B('undo', '↶', 'Deshacer el último cambio de cuadrícula, BPM o cues de esta pista');
    this.redoBtn = B('redo', '↷', 'Rehacer');
    const grid = el('details', { class: 'section grid-edit' },
      el('summary', { class: 'sec-title', 'data-tip': 'Corrige el BPM y la posición de los beats si el análisis no es exacto.' }, 'Cuadrícula y BPM'),
      el('div', { class: 'grid-row' }, this.bpmInput,
        B('bpmHalf', '÷2', 'Divide el BPM entre dos'), B('bpmDouble', '×2', 'Multiplica el BPM por dos'),
        B('tap', 'TAP', 'Pulsa al ritmo (4 veces o más) para medir el BPM')),
      el('div', { class: 'grid-row' },
        B('gridLeft', '◀ 10ms', 'Mueve toda la cuadrícula 10 ms hacia atrás'),
        B('gridRight', '10ms ▶', 'Mueve toda la cuadrícula 10 ms hacia delante'),
        B('downbeat', 'Beat 1 aquí', 'Coloca el inicio de compás en la posición actual'),
        this.undoBtn, this.redoBtn));

    // --- Tempo ---
    this.rangeSel = el('select', { class: 'sel sel-sm', 'data-tip': 'Rango del fader de tempo', 'aria-label': 'Rango de tempo' },
      ...PITCH_RANGES.map((r) => el('option', { value: r, text: `±${r}%` })));
    this.rangeSel.value = String(deck.range);
    this.rangeSel.addEventListener('change', () => { deck.setRange(Number(this.rangeSel.value)); app.saveSession(); });
    const tempoFader = new Fader(R, `${id}.tempo`, {
      orient: 'v', invert: true, cls: 'tempo-fader',
      tip: 'Tempo (velocidad). Arriba = más lento, abajo = más rápido, como en los platos. Doble clic = 0 %. Mayús = ajuste fino.',
      marks: [{ pos: 0.5, major: true }, { pos: 0.25 }, { pos: 0.75 }, { pos: 0 }, { pos: 1 }],
    });
    this.tempoVal = el('div', { class: 'tempo-val', text: '0.00%' });
    const tempoCol = el('div', { class: 'deck-tempo' },
      this.rangeSel,
      B('fineDown', '−', 'Ajuste fino: −0,02 % (más lento)', 'btn-xs'),
      tempoFader.el,
      B('fineUp', '+', 'Ajuste fino: +0,02 % (más rápido)', 'btn-xs'),
      this.tempoVal,
      el('div', { class: 'bend' }, B('bendDown', '‹', 'Mantén para frenar un poco (corregir desfase)', 'btn-xs'), B('bendUp', '›', 'Mantén para acelerar un poco (corregir desfase)', 'btn-xs')),
      B('tempoReset', '0%', 'Devuelve el tempo a la velocidad original', 'btn-xs'));

    const main = el('div', { class: 'deck-main' }, transport, modes, hcSec, loopSec, grid);
    this.el = el('section', { class: `deck deck-${id}`, 'data-deck': id, 'aria-label': `Deck ${id}` },
      head, readouts, this.ovCanvas,
      el('div', { class: 'deck-body' }, main, tempoCol));

    app.makeDropTarget(this.el, id);
    this.last = {};
    deck.on('state', () => this.renderStatic());
    deck.on('loaded', () => this.renderStatic());
    deck.on('tempo', () => this.renderStatic());
    app.history.on('change', () => this.renderStatic());
    this.renderStatic();
  }

  renderStatic() {
    const d = this.deck;
    const t = d.track;
    this.el.classList.toggle('is-loaded', d.loaded);
    this.el.classList.toggle('is-loading', d.loading);
    this.loadedLed.classList.toggle('on', d.loaded);
    if (t) {
      this.titleEl.textContent = t.title || t.fileName;
      this.artistEl.textContent = t.artist || '—';
      this.titleEl.title = t.title;
    } else {
      this.titleEl.textContent = d.loading ? 'Cargando…' : 'Sin pista';
      this.artistEl.textContent = 'Arrastra una pista desde la biblioteca o pulsa ' + d.id + ' en su fila';
    }
    // hot cues
    const roll = d.padMode === 'roll';
    this.padTitle.textContent = roll ? 'Loop roll (mantén pulsado)' : 'Hot Cues';
    this.el.classList.toggle('pads-roll', roll);
    this.hcButtons.forEach((b, i) => {
      const c = t?.hotcues?.[i];
      b.classList.toggle('set', !roll && !!c);
      b.querySelector('.pad-n').textContent = roll ? ROLL_LABELS[i] : String(i + 1);
      b.querySelector('.pad-t').textContent = roll ? 'beat' : c ? fmtTime(c.t) : '';
      b.dataset.tip = roll ? `Loop roll de ${ROLL_LABELS[i]} beat mientras lo mantienes. Al soltar, la canción continúa en su sitio.` : `Hot Cue ${i + 1}: vacío = guardar posición; lleno = saltar. Mayús+clic o clic derecho = borrar.`;
    });
    if (document.activeElement !== this.bpmInput) this.bpmInput.value = d.bpm ? d.bpm.toFixed(2) : '';
    this.rangeSel.value = String(d.range);
    this.jumpSel.value = String(d.jumpBeats);
    const hasU = t && this.app.history.canUndo(t.id), hasR = t && this.app.history.canRedo(t.id);
    this.undoBtn.disabled = !hasU;
    this.redoBtn.disabled = !hasR;
    if (hasU) this.undoBtn.dataset.tip = 'Deshacer: ' + this.app.history.peekUndo(t.id).label;
    const isMaster = this.app.sync.master === d && this.app.decks[d.id === 'A' ? 'B' : 'A'].sync;
    this.syncBadge.textContent = d.sync ? 'SIGUE' : isMaster ? 'MAESTRO' : '';
    this.syncBadge.className = 'sync-badge' + (d.sync ? ' follow' : isMaster ? ' master' : '');
    this.syncBadge.dataset.tip = d.sync ? 'Este deck sigue el tempo del otro.' : isMaster ? 'El otro deck sigue el tempo de este.' : '';
  }

  /** Actualización por fotograma (solo lo que cambia con el tiempo). */
  frame(now) {
    const d = this.deck;
    this.overview.draw(now);
    const set = (key, node, val) => { if (this.last[key] !== val) { this.last[key] = val; node.textContent = val; } };
    if (!d.loaded) {
      set('bpm', this.roBpm.big, '—'); set('bpm2', this.roBpm.sub, '');
      set('tempo', this.roTempo.big, '—'); set('tempo2', this.roTempo.sub, '');
      set('key', this.roKey.big, '—'); set('key2', this.roKey.sub, '');
      set('time', this.roTime.big, '00:00.0'); set('time2', this.roTime.sub, '');
      set('bar', this.roBar.big, '—');
      set('tv', this.tempoVal, `${d.pitch >= 0 ? '+' : ''}${d.pitch.toFixed(2)}%`);
      return;
    }
    const t = d.track;
    const analyzing = t.status !== 'ready';
    set('bpm', this.roBpm.big, d.bpm ? d.effectiveBpm.toFixed(2) : analyzing ? '…' : '—');
    set('bpm2', this.roBpm.sub, d.bpm ? `orig. ${d.bpm.toFixed(2)}` : analyzing ? 'analizando' : 'sin BPM');
    const p = `${d.pitch >= 0 ? '+' : ''}${d.pitch.toFixed(2)}%`;
    set('tempo', this.roTempo.big, p);
    set('tempo2', this.roTempo.sub, `rango ±${d.range}%`);
    set('tv', this.tempoVal, p);
    const ek = d.effectiveKey;
    set('key', this.roKey.big, ek >= 0 ? keyName(ek) : analyzing ? '…' : '—');
    set('key2', this.roKey.sub, ek >= 0 ? wheelCode(ek) + (ek !== d.keyIndex ? ` (orig. ${keyName(d.keyIndex)})` : '') : '');
    const pos = d.position;
    set('time', this.roTime.big, fmtTime(pos, true));
    set('time2', this.roTime.sub, '−' + fmtTime(Math.max(0, d.duration - pos), true));
    this.roTime.box.classList.toggle('warn', d.playing && d.duration - pos < 30);
    if (d.beatLen) {
      const bi = d.beatIndex(pos);
      set('bar', this.roBar.big, `${Math.floor(bi / 4) + 1}.${((bi % 4) + 4) % 4 + 1}`);
      const beat = ((bi % 4) + 4) % 4;
      if (this.last.beat !== beat) {
        this.last.beat = beat;
        [...this.beatDots.children].forEach((n, i) => n.classList.toggle('on', i === beat));
      }
    } else set('bar', this.roBar.big, '—');
    this.el.classList.toggle('is-playing', d.playing);
  }
}
