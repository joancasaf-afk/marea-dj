/*
 * Vista del Estudio (crear canciones desde cero):
 *  barra de proyecto y bases · rejilla de sesión (pistas × escenas) · editor de clip
 *  (pasos de batería o piano roll) · instrumento · arreglo y exportación.
 */
import { el, fmtTime } from '../core/utils.js';
import { LANES, BASIC_LANES, LATIN_LANES, FX_LANES, LANE_NAMES, STEPS, KIT_NAMES, WAVES } from '../studio/synth.js';
import { GENRES, ROOT_NAMES, SCALE_NAMES, SCALES, emptyDrumClip, emptyNoteClip, emptyFxClip, degreeNote, N_SCENES } from '../studio/presets.js';

const isSteps = (t) => t.type === 'drums' || t.type === 'fx';
const lanesOf = (t) => (t.type === 'fx' ? FX_LANES : LANES);
import { confirmDialog } from './overlay.js';

const RANGES = { bass: [24, 52], chords: [45, 79], lead: [55, 89] };
const NOTE_LEN = [[1, '1/16'], [2, '1/8'], [4, '1/4'], [8, '1/2'], [16, '1 compás']];
const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const CELL = 22, ROW = 14;

export class StudioView {
  constructor(app) {
    this.app = app;
    this.s = app.studio;
    this.sel = { track: 'drums', scene: 1 };
    this.noteLen = 2;
    this.chordMode = false;
    this.lastExport = null;
    this.el = el('section', { class: 'studio', 'aria-label': 'Estudio', hidden: true });
    this.s.on('project', () => this.renderAll());
    this.s.on('change', (info) => { if (info?.light) this.renderHeader(); else this.renderAll(true); });
    this.renderAll();
  }

  get p() { return this.s.p; }
  track(id) { return this.p.tracks.find((t) => t.id === id); }
  clip() { return this.p.clips[this.sel.track]?.[this.sel.scene] || null; }

  renderAll(soft = false) {
    if (!this.p) return;
    if (!soft || !this.built) this.build();
    this.renderHeader();
    this.renderGrid();
    this.renderEditor();
    this.renderArrangement();
  }

  build() {
    this.built = true;
    this.el.innerHTML = '';
    const s = this.s;
    // ---- barra de proyecto ----
    this.projSel = el('select', { class: 'sel', 'aria-label': 'Proyecto', 'data-tip': 'Tus canciones guardadas en este navegador' });
    this.projSel.addEventListener('change', () => s.open(this.projSel.value));
    this.nameInp = el('input', { class: 'inp st-name', type: 'text', maxlength: 60, 'aria-label': 'Nombre de la canción' });
    this.nameInp.addEventListener('change', () => s.edit((p) => { p.name = this.nameInp.value.trim() || 'Sin título'; }));
    this.nameInp.addEventListener('keydown', (e) => e.stopPropagation());
    const genreSel = el('select', { class: 'sel', 'aria-label': 'Género de la base' },
      ...GENRES.map((g) => el('option', { value: g.id, text: `${g.label} · ${g.bpm} BPM` })), el('option', { value: '', text: 'Proyecto vacío' }));
    genreSel.value = this.genre ?? this.p.genre ?? 'reggaeton';
    genreSel.addEventListener('change', () => { this.genre = genreSel.value; });
    const drumsOnly = el('input', { type: 'checkbox' });
    const newBtn = el('button', { class: 'btn btn-primary', type: 'button', 'data-tip': 'Crea una canción nueva con la base elegida: batería, bajo, acordes, melodía, escenas y arreglo listos para editar.', onclick: () => { s.newProject(genreSel.value || null, { drumsOnly: drumsOnly.checked }); this.sel = { track: 'drums', scene: 1 }; } }, '✦ Crear con esta base');
    const drumsBtn = el('button', { class: 'btn', type: 'button', 'data-tip': 'Sustituye solo la batería (y el tempo) de la canción actual por la del género elegido. Se puede deshacer.', onclick: () => { if (genreSel.value) s.applyGenreDrums(genreSel.value); } }, 'Poner solo su ritmo');
    const delBtn = el('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Borrar canción', 'data-tip': 'Borrar esta canción del estudio', onclick: async () => {
      if (await confirmDialog({ title: 'Borrar canción', message: `¿Borrar «${this.p.name}» del Estudio? No se puede deshacer. Si la exportaste, la pista de la biblioteca se conserva.`, confirm: 'Borrar' })) s.deleteCurrent();
    } }, '🗑');
    const bar1 = el('div', { class: 'st-bar' },
      this.app.helpBtn?.('estudio', 'Manual del Estudio: cómo crear una canción paso a paso'), el('span', { class: 'st-label', text: 'Canción' }), this.projSel, this.nameInp, delBtn,
      el('span', { class: 'st-sep' }),
      el('span', { class: 'st-label', text: 'Bases' }), genreSel,
      el('label', { class: 'chk', 'data-tip': 'Crea solo la batería, sin bajo, acordes ni melodía' }, drumsOnly, 'Solo ritmo'),
      newBtn, drumsBtn);

    // ---- tempo, tono y transporte ----
    this.bpmInp = el('input', { class: 'inp st-num', type: 'number', min: 60, max: 200, step: 1, 'aria-label': 'BPM' });
    this.bpmInp.addEventListener('change', () => { const v = Math.max(60, Math.min(200, Number(this.bpmInp.value) || 120)); s.edit((p) => { p.bpm = v; }); });
    this.bpmInp.addEventListener('keydown', (e) => e.stopPropagation());
    this.swing = el('input', { type: 'range', min: 0, max: 0.4, step: 0.01, 'aria-label': 'Swing', class: 'st-range' });
    this.swing.addEventListener('input', () => s.edit((p) => { p.swing = Number(this.swing.value); }, { undo: false }));
    this.rootSel = el('select', { class: 'sel', 'aria-label': 'Tónica' }, ...ROOT_NAMES.map((n, i) => el('option', { value: i, text: n })));
    this.scaleSel = el('select', { class: 'sel', 'aria-label': 'Escala' }, ...Object.entries(SCALE_NAMES).map(([k, v]) => el('option', { value: k, text: v })));
    const transpose = () => {
      const newRoot = Number(this.rootSel.value), newScale = this.scaleSel.value;
      s.edit((p) => {
        const d = ((newRoot - p.root + 18) % 12) - 6; // trasponer por el camino corto
        if (d) for (const t of ['bass', 'chords', 'lead']) for (const c of p.clips[t]) if (c) for (const n of c.notes) n.n += d;
        p.root = newRoot; p.scale = newScale;
      });
    };
    this.rootSel.addEventListener('change', transpose);
    this.scaleSel.addEventListener('change', transpose);
    this.kitSel = el('select', { class: 'sel', 'aria-label': 'Kit de batería' }, ...Object.entries(KIT_NAMES).map(([k, v]) => el('option', { value: k, text: v })));
    this.kitSel.addEventListener('change', () => s.edit((p) => { p.kit = this.kitSel.value; }));
    this.playArrBtn = el('button', { class: 'btn btn-play-st', type: 'button', 'data-tip': 'Reproduce la canción completa según el arreglo (abajo). Atajo: Espacio.', onclick: () => s.play('arrangement') }, '▶ Canción');
    const stopBtn = el('button', { class: 'btn', type: 'button', onclick: () => s.stop(), 'data-tip': 'Parar (Espacio)' }, '■ Parar');
    this.undoBtn = el('button', { class: 'btn', type: 'button', onclick: () => s.undo(), 'data-tip': 'Deshacer (Ctrl+Z)' }, '↶');
    this.redoBtn = el('button', { class: 'btn', type: 'button', onclick: () => s.redo(), 'data-tip': 'Rehacer (Ctrl+Mayús+Z)' }, '↷');
    this.exportBtn = el('button', { class: 'btn btn-export', type: 'button', 'data-tip': 'Convierte la canción en un archivo de audio y la añade a la biblioteca para pincharla o mezclarla con el Auto DJ.', onclick: () => this.exportSong() }, '⇪ Exportar a la biblioteca');
    this.dlBtn = el('button', { class: 'btn', type: 'button', 'data-tip': 'Descarga la última exportación como archivo WAV', onclick: () => this.download() }, '⇩ WAV');
    this.posEl = el('span', { class: 'st-pos' });
    const bar2 = el('div', { class: 'st-bar' },
      el('label', { class: 'st-field' }, 'BPM', this.bpmInp),
      el('label', { class: 'st-field', 'data-tip': 'Swing: retrasa las semicorcheas pares para un ritmo más humano' }, 'Swing', this.swing),
      el('label', { class: 'st-field', 'data-tip': 'Tonalidad. Al cambiarla se trasponen todas las notas.' }, 'Tono', this.rootSel, this.scaleSel),
      el('label', { class: 'st-field' }, 'Kit', this.kitSel),
      el('span', { class: 'st-sep' }),
      this.playArrBtn, stopBtn, this.posEl, this.undoBtn, this.redoBtn,
      el('span', { class: 'st-sep' }),
      this.exportBtn, this.dlBtn);

    // ---- sesión ----
    this.grid = el('div', { class: 'st-grid' });
    // ---- editor ----
    this.editor = el('div', { class: 'st-editor' });
    // ---- arreglo ----
    this.arr = el('div', { class: 'st-arr' });

    this.el.append(
      el('div', { class: 'st-head' }, bar1, bar2),
      el('div', { class: 'st-main' },
        el('div', { class: 'st-panel st-session' }, el('div', { class: 'sec-title', text: 'Sesión · haz clic en ▶ para lanzar escenas o clips (entran a tiempo en el siguiente compás)' }), this.grid),
        el('div', { class: 'st-panel st-edit' }, this.editor)),
      el('div', { class: 'st-panel' }, this.arr));
  }

  renderHeader() {
    const p = this.p, s = this.s;
    this.projSel.innerHTML = '';
    for (const x of s.projects) this.projSel.append(el('option', { value: x.id, text: x.name, selected: x.id === p.id ? true : null }));
    if (document.activeElement !== this.nameInp) this.nameInp.value = p.name;
    if (document.activeElement !== this.bpmInp) this.bpmInp.value = p.bpm;
    this.swing.value = p.swing || 0;
    this.rootSel.value = p.root;
    this.scaleSel.value = p.scale;
    this.kitSel.value = p.kit;
    this.undoBtn.disabled = !s.undoStack.length;
    this.redoBtn.disabled = !s.redoStack.length;
  }

  // ---------- Rejilla de sesión ----------
  renderGrid() {
    const p = this.p, s = this.s;
    const g = this.grid;
    g.innerHTML = '';
    g.style.gridTemplateColumns = `104px repeat(${p.tracks.length}, minmax(64px, 1fr))`;
    g.append(el('div', { class: 'st-ghead' }, el('span', { class: 'st-label', text: 'Escenas' })));
    for (const t of p.tracks) {
      const vol = el('input', { type: 'range', min: 0, max: 1, step: 0.01, value: t.vol, class: 'st-range', 'aria-label': `Volumen ${t.name}` });
      vol.addEventListener('input', () => s.edit((pp) => { pp.tracks.find((x) => x.id === t.id).vol = Number(vol.value); }, { undo: false }));
      g.append(el('div', { class: `st-ghead st-t-${t.type}` },
        el('div', { class: 'st-tname' }, el('b', { text: t.name }),
          el('button', { class: 'btn btn-xxs' + (t.mute ? ' on' : ''), type: 'button', 'data-tip': 'Silenciar pista', onclick: () => s.edit((pp) => { const x = pp.tracks.find((y) => y.id === t.id); x.mute = !x.mute; }) }, 'M'),
          el('button', { class: 'btn btn-xxs' + (t.solo ? ' on solo' : ''), type: 'button', 'data-tip': 'Solo: escuchar solo esta pista', onclick: () => s.edit((pp) => { const x = pp.tracks.find((y) => y.id === t.id); x.solo = !x.solo; }) }, 'S'),
          el('button', { class: 'btn btn-xxs', type: 'button', 'data-tip': 'Parar esta pista en el siguiente compás', onclick: () => s.stopTrack(t.id) }, '■')),
        vol));
    }
    this.cells = [];
    for (let i = 0; i < N_SCENES; i++) {
      const sc = p.scenes[i];
      const nm = el('input', { class: 'inp st-scene-name', value: sc.name, maxlength: 24, 'aria-label': `Nombre de la escena ${i + 1}` });
      nm.addEventListener('change', () => s.edit((pp) => { pp.scenes[i].name = nm.value.trim() || `Escena ${i + 1}`; }));
      nm.addEventListener('keydown', (e) => e.stopPropagation());
      g.append(el('div', { class: 'st-scene' },
        el('button', { class: 'btn btn-xs st-launch', type: 'button', 'data-tip': 'Lanzar la escena: todas sus pistas a la vez', onclick: () => { s.launchScene(i); this.sel.scene = i; this.renderEditor(); } }, '▶'), nm));
      for (const t of p.tracks) {
        const c = p.clips[t.id][i];
        const info = c ? (isSteps(t) ? `${c.bars} comp.` : `${c.bars} comp. · ${c.notes.length} notas`) : '';
        const cell = el('div', {
          class: `st-cell st-t-${t.type}` + (c ? ' has' : '') + (this.sel.track === t.id && this.sel.scene === i ? ' sel' : ''),
          role: 'button', tabindex: 0, 'data-tip': c ? 'Clic: editar · ▶: lanzar este clip' : 'Clic: crear un clip aquí',
        },
          c ? el('button', { class: 'st-cell-play', type: 'button', 'aria-label': 'Lanzar clip', onclick: (e) => { e.stopPropagation(); s.launchClip(t.id, i); } }, '▶') : null,
          el('span', { class: 'st-cell-txt', text: c ? info : '+' }));
        cell.addEventListener('click', () => { this.sel = { track: t.id, scene: i }; this.renderGrid(); this.renderEditor(); });
        cell.addEventListener('keydown', (e) => { if (e.key === 'Enter') cell.click(); });
        cell.dataset.track = t.id; cell.dataset.scene = i;
        this.cells.push(cell);
        g.append(cell);
      }
    }
  }

  // ---------- Editor ----------
  renderEditor() {
    const ed = this.editor;
    ed.innerHTML = '';
    const t = this.track(this.sel.track);
    const c = this.clip();
    const s = this.s;
    const sceneName = this.p.scenes[this.sel.scene].name;
    const head = el('div', { class: 'st-ed-head' }, el('b', { text: `${t.name} · ${sceneName}` }));
    ed.append(head);
    if (!c) {
      const mk = (bars) => el('button', { class: 'btn', type: 'button', onclick: () => s.edit((p) => { p.clips[t.id][this.sel.scene] = t.type === 'drums' ? emptyDrumClip(bars) : t.type === 'fx' ? emptyFxClip(bars) : emptyNoteClip(bars); }) }, `${bars} compás${bars > 1 ? 'es' : ''}`);
      const copyFrom = this.p.clips[t.id].map((x, i) => (x ? i : -1)).filter((i) => i >= 0);
      ed.append(el('div', { class: 'st-empty' },
        el('p', { text: 'Celda vacía. Crea un clip:' }), el('div', { class: 'st-row' }, mk(1), mk(2), mk(4)),
        copyFrom.length ? el('div', { class: 'st-row' }, el('span', { text: 'o copia el de otra escena: ' }),
          ...copyFrom.map((i) => el('button', { class: 'btn btn-xs', type: 'button', onclick: () => s.edit((p) => { p.clips[t.id][this.sel.scene] = structuredClone(p.clips[t.id][i]); }) }, this.p.scenes[i].name))) : null));
      if (!isSteps(t)) ed.append(this.instPanel(t));
      if (t.type === 'fx') ed.append(this.fxPalette(t));
      return;
    }
    const lenSel = el('select', { class: 'sel sel-sm', 'aria-label': 'Duración del clip' }, ...[1, 2, 4].map((b) => el('option', { value: b, text: `${b} compás${b > 1 ? 'es' : ''}`, selected: c.bars === b ? true : null })));
    lenSel.addEventListener('change', () => s.edit((p) => resize(p.clips[t.id][this.sel.scene], Number(lenSel.value), isSteps(t))));
    head.append(lenSel,
      el('button', { class: 'btn btn-xs', type: 'button', 'data-tip': 'Copia el primer compás en todos los demás', onclick: () => s.edit((p) => dupFirst(p.clips[t.id][this.sel.scene], isSteps(t))) }, 'Repetir 1.er compás'),
      el('button', { class: 'btn btn-xs', type: 'button', onclick: () => s.edit((p) => { const cc = p.clips[t.id][this.sel.scene]; if (isSteps(t)) for (const l in cc.steps) cc.steps[l].fill(0); else cc.notes = []; }) }, 'Vaciar'),
      el('button', { class: 'btn btn-xs', type: 'button', 'data-tip': 'Elimina el clip de esta celda', onclick: () => s.edit((p) => { p.clips[t.id][this.sel.scene] = null; }) }, 'Borrar clip'));
    if (isSteps(t)) ed.append(this.drumEditor(t, c));
    else {
      const lenSel2 = el('select', { class: 'sel sel-sm', 'aria-label': 'Duración de las notas nuevas' }, ...NOTE_LEN.map(([v, l]) => el('option', { value: v, text: l, selected: v === this.noteLen ? true : null })));
      lenSel2.addEventListener('change', () => { this.noteLen = Number(lenSel2.value); });
      head.append(el('label', { class: 'st-field' }, 'Nota', lenSel2));
      if (t.type === 'chords') head.append(el('label', { class: 'chk', 'data-tip': 'Al hacer clic en una nota de la escala se pone el acorde completo (tríada)' },
        el('input', { type: 'checkbox', checked: this.chordMode ? true : null, onchange: (e) => { this.chordMode = e.target.checked; } }), 'Poner acordes'));
      ed.append(this.pianoRoll(t, c));
      ed.append(this.instPanel(t));
    }
  }

  drumEditor(t, c) {
    const s = this.s;
    const n = c.bars * STEPS;
    const wrap = el('div', { class: 'st-scroll' });
    const grid = el('div', { class: 'st-drums', style: `grid-template-columns: 130px repeat(${n}, ${CELL}px)` });
    this.stepCells = [];
    const used = (l) => c.steps[l]?.some((v) => v > 0);
    const lanes = t.type === 'fx' ? FX_LANES
      : this.showAllLanes ? LANES : [...BASIC_LANES, ...LATIN_LANES.filter(used)];
    for (const lane of lanes) {
      grid.append(el('button', { class: 'st-lane', type: 'button', 'data-tip': 'Clic para escuchar', onclick: () => s.preview(t.id, lane) }, LANE_NAMES[lane]));
      for (let i = 0; i < n; i++) {
        const v = c.steps[lane]?.[i] || 0;
        const b = el('button', { class: 'st-step' + (v ? ' on' : '') + (v >= 1 ? ' acc' : v > 0 && v < 0.6 ? ' soft' : '') + (i % 4 === 0 ? ' beat' : '') + (i % 16 === 0 ? ' bar' : ''), type: 'button', 'aria-label': `${LANE_NAMES[lane]} paso ${i + 1}` });
        b.dataset.i = i;
        const stepsOf = (p) => { const cc = p.clips[t.id][this.sel.scene]; if (!cc.steps[lane]) cc.steps[lane] = new Array(cc.bars * STEPS).fill(0); return cc.steps[lane]; };
        b.addEventListener('click', () => s.edit((p) => { const st = stepsOf(p); st[i] = st[i] ? 0 : 0.8; if (st[i]) s.preview(t.id, lane); }));
        b.addEventListener('contextmenu', (e) => { e.preventDefault(); s.edit((p) => { const st = stepsOf(p); st[i] = st[i] >= 1 ? 0.45 : st[i] > 0 && st[i] < 0.6 ? 0.8 : 1; }); });
        grid.append(b);
      }
    }
    wrap.append(grid);
    const more = t.type === 'drums' ? el('button', { class: 'btn btn-xs', type: 'button', 'data-tip': 'Timbales, güiro, shaker, clave, cencerro, bongó, conga, tom, chasquido, aro y platillo',
      onclick: () => { this.showAllLanes = !this.showAllLanes; this.renderEditor(); } },
    this.showAllLanes ? '− Mostrar solo los sonidos usados' : `＋ Percusión latina y más (${LATIN_LANES.length} sonidos)`) : null;
    return el('div', {}, el('p', { class: 'st-help', text: t.type === 'fx' ? 'Efectos de DJ: coloca la bocina, sirenas, subidas o impactos en el paso donde quieres que suenen. Clic en el nombre para escucharlo.' : 'Clic: poner/quitar golpe · clic derecho: cambiar intensidad (fuerte / normal / suave). Cada columna es una semicorchea; las líneas marcan los tiempos. Clic en el nombre para escucharlo.' }), more, wrap);
  }

  fxPalette(t) {
    return el('div', { class: 'st-inst' }, el('span', { class: 'st-label', text: 'Escuchar efectos' }),
      ...FX_LANES.map((l) => el('button', { class: 'btn btn-xs', type: 'button', onclick: () => this.s.preview(t.id, l) }, LANE_NAMES[l])));
  }

  pianoRoll(t, c) {
    const s = this.s, p = this.p;
    const [lo, hi] = RANGES[t.type];
    const n = c.bars * STEPS;
    const rows = hi - lo + 1;
    const inScale = new Set(SCALES[p.scale].map((x) => (x + p.root) % 12));
    const keys = el('div', { class: 'st-keys', style: `height:${rows * ROW}px` });
    const roll = el('div', { class: 'st-roll', style: `width:${n * CELL}px;height:${rows * ROW}px;--cell:${CELL}px;--row:${ROW}px` });
    for (let m = hi; m >= lo; m--) {
      const pc = m % 12;
      const black = [1, 3, 6, 8, 10].includes(pc);
      keys.append(el('button', { class: 'st-key' + (black ? ' black' : '') + (inScale.has(pc) ? ' scale' : '') + (pc === p.root ? ' root' : ''), type: 'button', style: `height:${ROW}px`, onclick: () => s.preview(t.id, m) }, pc === 0 || pc === p.root ? `${NAMES[pc]}${Math.floor(m / 12) - 1}` : ''));
      roll.append(el('div', { class: 'st-rrow' + (inScale.has(pc) ? ' scale' : '') + (pc === p.root ? ' root' : ''), style: `top:${(hi - m) * ROW}px;height:${ROW}px` }));
    }
    for (const note of c.notes) {
      if (note.n < lo || note.n > hi) continue;
      roll.append(el('div', { class: `st-note st-t-${t.type}`, style: `left:${note.s * CELL}px;top:${(hi - note.n) * ROW}px;width:${note.l * CELL - 2}px;height:${ROW - 2}px`, title: `${NAMES[note.n % 12]}${Math.floor(note.n / 12) - 1}` }));
    }
    this.rollHead = el('div', { class: 'st-roll-head', style: `left:0;height:${rows * ROW}px` });
    roll.append(this.rollHead);
    roll.addEventListener('click', (e) => {
      const r = roll.getBoundingClientRect();
      const step = Math.floor((e.clientX - r.left) / CELL);
      const m = hi - Math.floor((e.clientY - r.top) / ROW);
      if (step < 0 || step >= n || m < lo || m > hi) return;
      const hit = c.notes.findIndex((x) => x.n === m && step >= x.s && step < x.s + x.l);
      s.edit((pp) => {
        const cc = pp.clips[t.id][this.sel.scene];
        if (hit >= 0) { cc.notes.splice(hit, 1); return; }
        const len = Math.min(this.noteLen, n - step);
        let ns = [m];
        if (this.chordMode && t.type === 'chords' && inScale.has(m % 12)) {
          const deg = SCALES[pp.scale].indexOf(((m % 12) - pp.root + 12) % 12);
          const ref = degreeNote(pp.root, pp.scale, deg, 3);
          ns = [0, 2, 4].map((k) => m + degreeNote(pp.root, pp.scale, deg + k, 3) - ref);
        }
        for (const x of ns) if (!cc.notes.some((q) => q.n === x && q.s === step)) cc.notes.push({ s: step, n: x, l: len, v: 0.8 });
        for (const x of ns) s.preview(t.id, x);
      });
    });
    const scroll = el('div', { class: 'st-scroll st-roll-wrap' }, keys, roll);
    setTimeout(() => {
      // centrar la vista en las notas existentes
      const top = c.notes.length ? Math.min(...c.notes.map((x) => (hi - x.n) * ROW)) - 40 : (hi - (lo + hi) / 2) * ROW - 80;
      scroll.scrollTop = Math.max(0, top);
    }, 0);
    return el('div', {}, el('p', { class: 'st-help', text: 'Clic en la rejilla: añadir nota (o quitarla si ya hay una). Las filas iluminadas son las notas de la escala: si te quedas en ellas, siempre suena bien. Clic en el teclado de la izquierda para escuchar.' }), scroll);
  }

  instPanel(t) {
    const s = this.s;
    const inst = t.inst;
    const set = (k, v, undo = false) => s.edit((p) => { p.tracks.find((x) => x.id === t.id).inst[k] = v; }, { undo });
    const waveSel = el('select', { class: 'sel sel-sm', 'aria-label': 'Sonido' }, ...Object.entries(WAVES).map(([k, v]) => el('option', { value: k, text: v, selected: inst.wave === k ? true : null })));
    waveSel.addEventListener('change', () => { set('wave', waveSel.value, true); s.preview(t.id, Math.round((RANGES[t.type][0] + RANGES[t.type][1]) / 2)); });
    const sl = (k, label, min, max, tip) => {
      const r = el('input', { type: 'range', min, max, step: (max - min) / 100, value: inst[k] ?? 0, class: 'st-range', 'aria-label': label });
      r.addEventListener('input', () => set(k, Number(r.value)));
      return el('label', { class: 'st-knob', 'data-tip': tip }, label, r);
    };
    return el('div', { class: 'st-inst' },
      el('span', { class: 'st-label', text: `Sonido de ${t.name.toLowerCase()}` }), waveSel,
      sl('cutoff', 'Brillo', 0, 1, 'Frecuencia del filtro: más alto = más brillante'),
      sl('reso', 'Resonancia', 0, 4, 'Realce en el punto del filtro'),
      sl('envAmt', 'Ataque del filtro', 0, 5, 'Cuánto se abre el filtro al empezar cada nota'),
      sl('attack', 'Entrada', 0.001, 1, 'Tiempo que tarda la nota en llegar a su volumen'),
      sl('decay', 'Caída', 0.02, 2, 'Tiempo de caída tras el ataque'),
      sl('sustain', 'Mantenido', 0, 1, 'Volumen mientras se mantiene la nota'),
      sl('release', 'Final', 0.01, 1.5, 'Cola al soltar la nota'),
      t.type !== 'chords' ? sl('glide', 'Glide', 0, 1, 'Deslizamiento de tono entre notas seguidas (típico del 808)') : null);
  }

  // ---------- Arreglo ----------
  renderArrangement() {
    const s = this.s, p = this.p;
    const a = this.arr;
    a.innerHTML = '';
    const total = s.totalBars();
    const secs = total * 240 / p.bpm;
    const addSel = el('select', { class: 'sel sel-sm', 'aria-label': 'Escena a añadir' }, ...p.scenes.map((sc, i) => el('option', { value: i, text: sc.name })));
    const add = el('button', { class: 'btn btn-xs', type: 'button', onclick: () => s.edit((pp) => { pp.arrangement.push({ scene: Number(addSel.value), bars: 8 }); }) }, '+ Añadir');
    a.append(el('div', { class: 'st-ed-head' }, el('b', { text: 'Arreglo de la canción' }), el('span', { class: 'st-help', text: `${total} compases · ${fmtTime(secs)}` }), addSel, add));
    const strip = el('div', { class: 'st-blocks' });
    this.blockEls = [];
    p.arrangement.forEach((b, i) => {
      const mv = (d) => s.edit((pp) => { const j = i + d; if (j < 0 || j >= pp.arrangement.length) return; [pp.arrangement[i], pp.arrangement[j]] = [pp.arrangement[j], pp.arrangement[i]]; });
      const bars = (d) => s.edit((pp) => { pp.arrangement[i].bars = Math.max(1, Math.min(64, pp.arrangement[i].bars + d)); });
      const blk = el('div', { class: 'st-block', style: `flex-grow:${b.bars}` },
        el('div', { class: 'st-block-name', text: p.scenes[b.scene]?.name || '?' }),
        el('div', { class: 'st-block-ctl' },
          el('button', { class: 'btn btn-xxs', type: 'button', 'aria-label': 'Menos compases', onclick: () => bars(b.bars > 4 ? -4 : -1) }, '−'),
          el('span', { text: `${b.bars}` }),
          el('button', { class: 'btn btn-xxs', type: 'button', 'aria-label': 'Más compases', onclick: () => bars(b.bars >= 4 ? 4 : 1) }, '+')),
        el('div', { class: 'st-block-ctl' },
          el('button', { class: 'btn btn-xxs', type: 'button', 'aria-label': 'Mover a la izquierda', onclick: () => mv(-1) }, '‹'),
          el('button', { class: 'btn btn-xxs', type: 'button', 'aria-label': 'Reproducir desde aquí', onclick: () => s.play('arrangement', { fromBar: p.arrangement.slice(0, i).reduce((x, y) => x + y.bars, 0) }) }, '▶'),
          el('button', { class: 'btn btn-xxs', type: 'button', 'aria-label': 'Quitar', onclick: () => s.edit((pp) => { pp.arrangement.splice(i, 1); }) }, '×'),
          el('button', { class: 'btn btn-xxs', type: 'button', 'aria-label': 'Mover a la derecha', onclick: () => mv(1) }, '›')));
      this.blockEls.push(blk);
      strip.append(blk);
    });
    if (!p.arrangement.length) strip.append(el('div', { class: 'st-help', text: 'El arreglo está vacío. Añade escenas en el orden en que quieres que suene la canción.' }));
    a.append(strip);
  }

  // ---------- Exportar ----------
  async exportSong() {
    const s = this.s;
    if (this.exporting) return;
    this.exporting = true;
    const label = this.exportBtn.textContent;
    try {
      const file = await s.render((pr) => { this.exportBtn.textContent = `Exportando… ${Math.round(pr * 100)} %`; });
      this.lastExport = file;
      const { added } = await this.app.importFiles([file]);
      if (added[0]) {
        this.app.notify(`«${s.p.name}» está en tu biblioteca. Ya puedes cargarla en un deck o añadirla a la cola del Auto DJ.`, 'info', 6000);
      }
    } catch (e) {
      this.app.notify('No se pudo exportar: ' + e.message, 'error');
    } finally {
      this.exporting = false;
      this.exportBtn.textContent = label;
    }
  }

  download() {
    if (!this.lastExport) { this.app.notify('Primero pulsa «Exportar a la biblioteca».', 'info'); return; }
    try {
      const url = URL.createObjectURL(this.lastExport);
      const a = el('a', { href: url, download: this.lastExport.name });
      document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 3000);
    } catch { this.app.notify('El navegador no permite descargar aquí.', 'warn'); }
  }

  // ---------- Fotograma: cabezales y clips activos ----------
  frame() {
    if (this.el.hidden || !this.p) return;
    const pos = this.s.pos;
    const bar = Math.floor(pos.step / 16), beat = Math.floor((pos.step % 16) / 4);
    const txt = pos.playing ? `${pos.mode === 'arrangement' ? 'Canción' : 'Sesión'} · compás ${bar + 1}.${beat + 1}` : 'Parado';
    if (this.posEl.textContent !== txt) this.posEl.textContent = txt;
    this.playArrBtn.classList.toggle('on', pos.playing && pos.mode === 'arrangement');
    for (const cell of this.cells || []) {
      const tr = cell.dataset.track, sc = Number(cell.dataset.scene);
      const playing = pos.playing && pos.active?.[tr] === sc;
      const queued = pos.playing && pos.queued && tr in pos.queued && pos.queued[tr] === sc;
      cell.classList.toggle('playing', !!playing);
      cell.classList.toggle('queued', !!queued);
    }
    this.blockEls?.forEach((b, i) => b.classList.toggle('playing', pos.playing && pos.mode === 'arrangement' && pos.block === i));
    // cabezal del editor
    const c = this.clip();
    let local = -1;
    if (c && pos.playing && pos.active?.[this.sel.track] === this.sel.scene) {
      const len = c.bars * 16;
      local = (((pos.step - 1 - (pos.launch?.[this.sel.track] || 0)) % len) + len) % len;
    }
    if (this.rollHead?.isConnected) { this.rollHead.style.display = local < 0 ? 'none' : 'block'; this.rollHead.style.left = `${local * CELL}px`; }
    if (this._lastLocal !== local) {
      this._lastLocal = local;
      this.editor.querySelectorAll('.st-step.now').forEach((x) => x.classList.remove('now'));
      if (local >= 0) this.editor.querySelectorAll(`.st-step[data-i="${local}"]`).forEach((x) => x.classList.add('now'));
    }
  }
}

function resize(c, bars, steps) {
  const n = bars * STEPS;
  if (steps) {
    for (const l of Object.keys(c.steps)) {
      const old = c.steps[l];
      const nu = new Array(n).fill(0);
      for (let i = 0; i < n; i++) nu[i] = i < old.length ? old[i] : old[i % old.length];
      c.steps[l] = nu;
    }
  } else {
    const oldN = c.bars * STEPS;
    if (n > oldN) { const add = []; for (let k = oldN; k < n; k += oldN) for (const x of c.notes) if (x.s + k < n) add.push({ ...x, s: x.s + k }); c.notes.push(...add); }
    else c.notes = c.notes.filter((x) => x.s < n).map((x) => ({ ...x, l: Math.min(x.l, n - x.s) }));
  }
  c.bars = bars;
}

function dupFirst(c, steps) {
  const n = c.bars * STEPS;
  if (steps) { for (const l of Object.keys(c.steps)) for (let i = 16; i < n; i++) c.steps[l][i] = c.steps[l][i % 16]; }
  else {
    const first = c.notes.filter((x) => x.s < 16);
    c.notes = [...first];
    for (let k = 16; k < n; k += 16) for (const x of first) c.notes.push({ ...x, s: x.s + k });
  }
}
