/*
 * MAREA · cabina DJ en el navegador — arranque y orquestación.
 * La lógica de audio (js/audio), de decks (js/deck), de biblioteca (js/library),
 * la entrada (js/input, js/midi) y la interfaz (js/ui) están separadas en módulos.
 */
import { el, $, debounce, fmtTime } from './core/utils.js';
import { ControlRegistry } from './core/controls.js';
import { TrackHistory } from './core/history.js';
import { AudioEngine } from './audio/engine.js';
import { Analyzer } from './analysis/analyzer.js';
import { DB } from './library/db.js';
import { Library } from './library/library.js';
import { generateDemoFiles } from './library/demo-tracks.js';
import { Deck } from './deck/deck.js';
import { SyncManager } from './deck/sync.js';
import { defineControls, FX_TARGETS } from './app/define-controls.js';
import { Keyboard } from './input/keyboard.js';
import { MidiManager, midiSupported } from './midi/midi.js';
import { initTooltips, notify, confirmDialog } from './ui/overlay.js';
import { ZoomWave } from './ui/waveform.js';
import { DeckView } from './ui/deck-view.js';
import { MixerView } from './ui/mixer-view.js';
import { LibraryView } from './ui/library-view.js';
import { SettingsView } from './ui/settings-view.js';
import { Onboarding, Practice } from './ui/guide.js';
import { AutoDJ } from './autodj/autodj.js';
import { Manual } from './ui/manual.js';
import { SessionRecorder } from './audio/recorder.js';
import { Studio } from './studio/studio.js';
import { StudioView } from './ui/studio-view.js';
import { FX_LANES, LANE_NAMES } from './studio/synth.js';
import { ctlButton } from './ui/widgets.js';

const DEFAULT_SETTINGS = () => ({
  audio: { latencyHint: 'interactive', cueMode: 'none', masterDevice: '', cueDevice: '', limiter: true, autoGain: true },
  xfCurve: 'smooth',
  allowLoadWhilePlaying: false,
  highlightCompatible: true,
  keys: null,
  midi: { enabled: false, mappings: [] },
  onboardingDone: false,
  ui: { zoom: 8, sort: { key: 'addedAt', dir: -1 }, list: 'all' },
});

function merge(base, over) {
  if (!over || typeof over !== 'object') return base;
  for (const [k, v] of Object.entries(over)) {
    if (v && typeof v === 'object' && !Array.isArray(v) && base[k] && typeof base[k] === 'object') merge(base[k], v);
    else base[k] = v;
  }
  return base;
}

class App {
  async boot() {
    this.notify = notify;
    this.db = await DB.open();
    this.settings = merge(DEFAULT_SETTINGS(), await this.db.getKV('settings'));
    this.session = await this.db.getKV('session');

    this.engine = new AudioEngine();
    await this.engine.init({ latencyHint: this.settings.audio.latencyHint });
    this.analyzer = new Analyzer();
    this.library = new Library(this.db, this.engine, this.analyzer);
    this.history = new TrackHistory();
    this.registry = new ControlRegistry();
    this.decks = {};
    for (const id of ['A', 'B']) {
      this.decks[id] = new Deck(id, { engine: this.engine, library: this.library, history: this.history, notify });
      this.decks[id].allowLoadWhilePlaying = this.settings.allowLoadWhilePlaying;
      this.decks[id].autoGain = this.settings.audio.autoGain;
    }
    this.sync = new SyncManager(this.decks, notify);
    // Reloj de control a partir de los informes del hilo de audio: sigue funcionando con la pestaña
    // en segundo plano o minimizada (los temporizadores y requestAnimationFrame se frenan o se paran).
    let lastClock = 0, lastSyncTick = 0;
    const clock = () => {
      const now = performance.now();
      if (now - lastClock < 15) return;
      lastClock = now;
      this.autodj?.tick();
      if (now - lastSyncTick >= 40) { lastSyncTick = now; this.sync.tick(now); }
    };
    for (const d of Object.values(this.decks)) d.player.onReport = clock;
    this.hotcueDeleteMode = { A: false, B: false };
    defineControls(this);
    this.registry.on('disabled', (id) => {
      if (id.endsWith('.pfl')) notify('La preescucha está desactivada. Actívala en ⚙ Ajustes → Audio → Preescucha (necesita cable divisor, interfaz o un segundo dispositivo).', 'warn', 6500);
    });
    for (const lane of FX_LANES) {
      this.registry.define(`sfx.${lane}`, { type: 'button', label: `Botonera: ${LANE_NAMES[lane]}`, group: 'Botonera', press: () => this.studio?.oneshot(lane, 0.9) });
    }
    this.registry.define('sfx.vol', { type: 'range', label: 'Volumen de la botonera', group: 'Botonera', min: 0, max: 1, def: 0.8, apply: (v) => this.studio?.setSfxGain(v * v * 1.4) });
    this.registry.define('ui.libMax', { type: 'button', label: 'Ampliar biblioteca / mostrar cabina', group: 'Biblioteca', press: () => this.setLibMax(!document.body.classList.contains('lib-max')) });
    this.registry.define('lib.up', { type: 'button', label: 'Biblioteca: pista anterior', group: 'Biblioteca', press: () => this.libraryView.moveSelection(-1) });
    this.registry.define('lib.down', { type: 'button', label: 'Biblioteca: pista siguiente', group: 'Biblioteca', press: () => this.libraryView.moveSelection(1) });

    // valores iniciales → grafo de audio
    for (const d of this.registry.list()) if (d.type === 'range' && !d.id.endsWith('.tempo')) this.registry.set(d.id, this.registry.get(d.id), 'init');
    this.engine.setLimiter(this.settings.audio.limiter);
    this.engine.router.setMode(this.settings.audio.cueMode);
    if (this.settings.audio.masterDevice) this.engine.router.setMasterDevice(this.settings.audio.masterDevice);
    if (this.settings.audio.cueDevice) this.engine.router.setCueDevice(this.settings.audio.cueDevice);

    this.autodj = new AutoDJ(this);
    await this.autodj.load();
    this.studio = new Studio(this);
    await this.studio.init();
    this.studio.setSfxGain(this.registry.get('sfx.vol') ** 2 * 1.4);

    this.keyboard = new Keyboard(this.registry, this.settings.keys);
    this.keyboard.on('change', () => this.saveSettings());
    this.keyboard.disabled = this.settings.ui.mode === 'studio';
    this.midi = new MidiManager(this.registry, this.settings.midi.mappings);
    this.midi.on('change', () => this.saveSettings());
    this.midi.on('mapped', ({ ctl }) => notify(`MIDI asignado a «${this.registry.def(ctl)?.label || ctl}». Haz clic en otro control o pulsa «Terminar».`, 'info', 2500));
    this.midi.on('learn', () => this.renderLearn());
    this.midi.on('status', () => this.renderTopbar());

    this.buildLayout();
    initTooltips((ctl) => this.keyboard.keyFor(ctl));
    await this.library.load();
    this.library.on('error', (t, msg) => notify(`No se pudo leer «${t.fileName}»: ${msg}. Prueba con MP3, WAV, OGG o FLAC.`, 'error', 7000));

    await this.libraryView.setView.load();
    await this.libraryView.history.load();
    setInterval(() => this.libraryView.history.tick(), 1000);
    this.libraryView.renderSide();
    await this.restoreSession();
    this.bindGlobal();
    this.loop();
    if (this.settings.midi.enabled && midiSupported) this.midi.enable();
    setInterval(() => this.saveSession(), 5000);
    if (!this.settings.onboardingDone) setTimeout(() => this.onboarding.start(), 400);
  }

  // ---------- Layout ----------
  buildLayout() {
    this.manual = new Manual(this);
    this.helpBtn = (id, tip = 'Abre el manual en esta parte: qué es y para qué sirve cada control') =>
      el('button', { class: 'help-btn', type: 'button', 'aria-label': 'Ayuda', 'data-tip': tip, onclick: (e) => { e.stopPropagation(); this.manual.open(id); } }, '?');
    this.recorder = new SessionRecorder(this.engine);
    this.recBtn = el('button', { class: 'btn btn-rec', type: 'button', 'data-tip': 'Graba todo lo que sale por el master. Al parar, la grabación se añade a la biblioteca y puedes descargarla.', onclick: () => this.toggleRecording() }, '⏺ Grabar');
    const root = $('#app');
    root.innerHTML = '';

    // Barra superior
    this.audioPill = el('button', { class: 'pill', type: 'button', onclick: () => this.engine.resume().then(() => this.renderTopbar()) });
    this.phaseBar = el('div', { class: 'phase-bar' }, el('div', { class: 'phase-center' }), el('div', { class: 'phase-dot' }));
    this.phase = el('div', { class: 'phase', 'data-tip': 'Fase entre decks: si el punto está en el centro (verde), los beats de A y B coinciden. Si se va a un lado, usa el pitch bend ‹ › o SYNC.' },
      el('span', { class: 'phase-l', text: 'B antes' }), this.phaseBar, el('span', { class: 'phase-r', text: 'B después' }));
    this.midiPill = el('button', { class: 'pill', type: 'button', onclick: () => this.settingsView.open('midi'), 'data-tip': 'Estado del MIDI. Clic para configurarlo.' });
    this.practice = new Practice(this);
    this.onboarding = new Onboarding(this);
    const topbar = el('header', { class: 'topbar' },
      el('div', { class: 'brand' },
        el('span', { class: 'logo', html: '<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M2 20c4 0 4-8 8-8s4 12 8 12 4-16 8-16 4 8 4 8" fill="none" stroke="url(#lg)" stroke-width="3" stroke-linecap="round"/><defs><linearGradient id="lg" x1="0" x2="1"><stop offset="0" stop-color="#3db8ff"/><stop offset="1" stop-color="#ff8a3d"/></linearGradient></defs></svg>' }),
        el('span', { class: 'brand-name', text: 'MAREA' })),
      this.modeTabs = el('div', { class: 'mode-tabs', role: 'tablist' },
        el('button', { class: 'mode-tab', type: 'button', role: 'tab', dataset: { mode: 'booth' }, onclick: () => this.setMode('booth'), 'data-tip': 'Cabina: decks, mezclador, biblioteca y Auto DJ' }, '🎚 Cabina'),
        el('button', { class: 'mode-tab', type: 'button', role: 'tab', dataset: { mode: 'studio' }, onclick: () => this.setMode('studio'), 'data-tip': 'Estudio: crea canciones desde cero con bases de ritmo, batería, bajo, acordes y melodía' }, '🎹 Estudio')),
      this.phase,
      el('div', { class: 'tb-actions' },
        this.autoPill = el('button', { class: 'pill pill-auto', type: 'button', onclick: () => { this.libraryView.selectList('autodj'); if (innerWidth >= 1100) this.setLibMax(true); this.libraryView.el.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 'data-tip': 'Auto DJ: abre la playlist y la lista de transiciones a pantalla completa (las formas de onda siguen a la vista)' }, '🎛 Auto DJ'),
        this.recBtn, this.audioPill, this.midiPill,
        el('button', { class: 'btn', type: 'button', onclick: () => this.practice.toggle(), 'data-tip': 'Ejercicio guiado para hacer tu primera mezcla' }, '🎓 Práctica'),
        el('button', { class: 'btn', type: 'button', onclick: () => this.manual.open('inicio'), 'data-tip': 'Manual: para qué sirve cada cosa, técnicas de mezcla y glosario (tecla ?)' }, '📖 Manual'),
        el('button', { class: 'btn', type: 'button', onclick: () => this.settingsView.toggle(), 'data-tip': 'Audio, auriculares, atajos de teclado, MIDI y datos' }, '⚙ Ajustes')));

    // Formas de onda ampliadas
    this.zoomWaves = {};
    const waveRow = (id) => {
      const c = el('canvas', { class: 'zoom-canvas', 'data-tip': 'Vista ampliada. En pausa: arrastra para buscar. Reproduciendo: arrastra para empujar o frenar (como un jog). Rueda = zoom.' });
      const zw = new ZoomWave(c, this.decks[id]);
      zw.setZoom(this.settings.ui.zoom);
      zw.onZoom = (s) => this.syncZoom(s);
      this.zoomWaves[id] = zw;
      const row = el('div', { class: `wave-row wave-${id}` }, el('div', { class: 'wave-tag', text: id }), c);
      this.makeDropTarget(row, id);
      return row;
    };
    const waves = el('section', { class: 'waves', 'aria-label': 'Formas de onda ampliadas' },
      waveRow('A'), waveRow('B'),
      el('div', { class: 'zoom-ctl' },
        el('button', { class: 'btn btn-xxs', type: 'button', 'data-tip': 'Acercar (menos segundos visibles)', onclick: () => this.syncZoom(this.zoomWaves.A.secs / 1.5) }, '+'),
        el('button', { class: 'btn btn-xxs', type: 'button', 'data-tip': 'Alejar (más segundos visibles)', onclick: () => this.syncZoom(this.zoomWaves.A.secs * 1.5) }, '−')));

    this.deckViews = { A: new DeckView(this, this.decks.A), B: new DeckView(this, this.decks.B) };
    this.mixerView = new MixerView(this);
    const consoleEl = el('main', { class: 'console' }, this.deckViews.A.el, this.mixerView.el, this.deckViews.B.el);
    this.libraryView = new LibraryView(this);
    this.settingsView = new SettingsView(this);
    this.learnBanner = el('div', { class: 'learn-banner', hidden: true });

    this.studioView = new StudioView(this);
    // Botonera de efectos de DJ (bocina, sirena, ¡ey!…)
    const sfxVol = el('input', { type: 'range', min: 0, max: 1, step: 0.01, value: this.registry.get('sfx.vol'), class: 'st-range', 'aria-label': 'Volumen de la botonera' });
    sfxVol.addEventListener('input', () => this.registry.set('sfx.vol', Number(sfxVol.value)));
    // Botonera: un botón que abre el panel de sonidos (no ocupa una fila entera de la cabina)
    const sfxPop = el('div', { class: 'sfx-pop', hidden: true },
      el('div', { class: 'sfx-pop-head' }, el('span', { class: 'sec-title', text: 'Botonera' }), this.helpBtn('botonera'),
        el('label', { class: 'st-field', 'data-tip': 'Volumen de los efectos de la botonera' }, 'Vol.', sfxVol)),
      el('div', { class: 'sfx-grid' },
        ...FX_LANES.map((l) => ctlButton(this.registry, `sfx.${l}`, LANE_NAMES[l], { cls: 'btn-sfx', tip: 'Dispara el efecto al momento por la salida master. Asignable a teclas (Ajustes → Teclado) o a tu controlador MIDI.' }))));
    const sfxToggle = el('button', { class: 'btn btn-sfx-toggle', type: 'button', 'aria-expanded': 'false', 'data-tip': 'Bocina, sirena, ¡ey!, subidas, impactos… se disparan al momento por el master' }, '🔊 Botonera ▾');
    const setSfx = (open) => { sfxPop.hidden = !open; sfxToggle.setAttribute('aria-expanded', String(open)); sfxToggle.classList.toggle('on', open); };
    sfxToggle.addEventListener('click', () => setSfx(sfxPop.hidden));
    document.addEventListener('pointerdown', (e) => { if (!sfxPop.hidden && !this.sfxPanel.contains(e.target)) setSfx(false); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !sfxPop.hidden) setSfx(false); });
    this.sfxPanel = el('section', { class: 'sfx', 'aria-label': 'Botonera de efectos' }, sfxToggle, sfxPop);
    // Barra bajo la consola: efectos (horizontal) + botonera
    this.fxBar = el('section', { class: 'fxbar', 'aria-label': 'Efectos y botonera' }, this.mixerView.fxEl, this.sfxPanel);

    // Biblioteca ampliada (como el modo «Browse» de los programas de DJ): oculta la consola,
    // deja las formas de onda a la vista y la biblioteca ocupa el resto de la pantalla
    this.libMaxBtn = el('button', { class: 'btn btn-xs lib-max-btn', type: 'button', onclick: () => this.setLibMax(!document.body.classList.contains('lib-max')) });
    this.libraryView.el.append(this.libMaxBtn);
    root.append(topbar, this.learnBanner, waves, consoleEl, this.fxBar, this.libraryView.el, this.studioView.el, this.settingsView.el, this.practice.el);
    this.setLibMax(!!this.settings.ui.libMax, true);
    this.setMode(this.settings.ui.mode || 'booth', true);
    for (const d of Object.values(this.decks)) {
      d.on('loaded', () => { this.libraryView.renderRows(); this.saveSession(); });
      d.on('state', () => this.saveSession());
    }
    this.renderTopbar();
  }

  setLibMax(on, silent = false) {
    document.body.classList.toggle('lib-max', on);
    this.libMaxBtn.textContent = on ? '⤡ Mostrar cabina' : '⤢ Ampliar biblioteca';
    this.libMaxBtn.dataset.tip = on ? 'Vuelve a mostrar decks, mezclador y efectos (tecla B)' : 'La biblioteca ocupa la pantalla; los decks siguen sonando y las formas de onda quedan a la vista (tecla B)';
    if (!silent) { this.settings.ui.libMax = on; this.saveSettings?.(); }
  }

  async toggleRecording() {
    const r = this.recorder;
    try {
      if (!r.recording) {
        await this.engine.resume();
        r.start();
        this.notify('Grabando la salida master. Pulsa «⏹ Parar» para terminar.', 'info', 3000);
      } else {
        const file = await r.stop();
        if (!file || !file.size) { this.notify('La grabación está vacía.', 'warn'); return; }
        this.lastRecording = file;
        await this.importFiles([file]);
        this.notify(`Grabación guardada en la biblioteca (${Math.round(file.size / 1048576)} MB).`, 'info', 5000);
        try {
          const url = URL.createObjectURL(file);
          const a = el('a', { href: url, download: file.name });
          document.body.append(a); a.click(); a.remove();
          setTimeout(() => URL.revokeObjectURL(url), 5000);
        } catch {}
      }
    } catch (e) {
      this.notify('No se pudo grabar: ' + e.message, 'error');
    }
    this.renderRec();
  }

  renderRec() {
    const r = this.recorder;
    if (!r) return;
    const on = r.recording;
    const t = on ? `⏹ Parar ${fmtTime(r.elapsed)}` : '⏺ Grabar';
    if (this.recBtn.textContent !== t) this.recBtn.textContent = t;
    this.recBtn.classList.toggle('on', on);
  }

  setMode(mode, initial = false) {
    this.mode = mode;
    document.body.classList.toggle('mode-studio', mode === 'studio');
    this.studioView.el.hidden = mode !== 'studio';
    this.keyboard && (this.keyboard.disabled = mode === 'studio');
    for (const b of this.modeTabs.children) b.classList.toggle('active', b.dataset.mode === mode);
    if (!initial) { this.settings.ui.mode = mode; this.saveSettings(); }
    if (mode === 'studio') this.studioView.renderAll();
  }

  syncZoom(s) {
    for (const z of Object.values(this.zoomWaves)) z.setZoom(s);
    this.settings.ui.zoom = this.zoomWaves.A.secs;
    this.saveSettings();
  }

  renderTopbar() {
    const c = this.engine.ctx;
    if (c.state === 'running') {
      this.audioPill.textContent = `● Audio · ${(c.sampleRate / 1000).toFixed(1)} kHz · ${this.engine.latencyMs} ms`;
      this.audioPill.className = 'pill ok';
      this.audioPill.dataset.tip = 'El audio está activo. Frecuencia de muestreo y latencia de salida estimada.';
    } else {
      this.audioPill.textContent = '▶ Activar audio';
      this.audioPill.className = 'pill warn';
      this.audioPill.dataset.tip = 'Los navegadores bloquean el sonido hasta que interactúas con la página. Haz clic aquí o en cualquier control.';
    }
    const m = this.midi.status;
    this.midiPill.textContent = m === 'on' ? `MIDI · ${this.midi.inputs.length} disp.` : m === 'unsupported' ? 'MIDI no disponible' : 'MIDI';
    this.midiPill.className = 'pill' + (m === 'on' ? ' ok' : m === 'unsupported' ? ' off' : '');
  }

  renderLearn() {
    const m = this.midi;
    this.learnBanner.hidden = !m.learning;
    document.body.classList.toggle('midi-learning', m.learning);
    document.querySelectorAll('.learn-target').forEach((n) => n.classList.remove('learn-target'));
    document.querySelectorAll('.midi-mapped').forEach((n) => n.classList.remove('midi-mapped'));
    if (!m.learning) return;
    const mapped = m.mappedCtls();
    document.querySelectorAll('[data-ctl]').forEach((n) => { if (mapped.has(n.dataset.ctl)) n.classList.add('midi-mapped'); });
    this.learnBanner.innerHTML = '';
    const label = m.learnTarget ? this.registry.def(m.learnTarget)?.label : null;
    this.learnBanner.append(
      el('span', { text: label ? `Ahora mueve o pulsa el control MIDI para «${label}»…` : 'Aprendizaje MIDI: haz clic en el control de la pantalla que quieres asignar.' }),
      el('button', { class: 'btn btn-xs', type: 'button', onclick: () => { m.stopLearn(); this.saveSettings(); } }, 'Terminar'));
    if (m.learnTarget) document.querySelectorAll(`[data-ctl="${CSS.escape(m.learnTarget)}"]`).forEach((n) => n.classList.add('learn-target'));
  }

  makeDropTarget(node, deckId) {
    node.addEventListener('dragover', (e) => {
      const t = e.dataTransfer.types;
      if (t.includes('text/x-marea-track') || t.includes('Files')) { e.preventDefault(); e.stopPropagation(); node.classList.add('drop'); }
    });
    node.addEventListener('dragleave', (e) => { if (!node.contains(e.relatedTarget)) node.classList.remove('drop'); });
    node.addEventListener('drop', async (e) => {
      node.classList.remove('drop');
      const id = e.dataTransfer.getData('text/x-marea-track');
      if (id) { e.preventDefault(); e.stopPropagation(); this.decks[deckId].load(id, { force: e.shiftKey }); return; }
      if (e.dataTransfer.files?.length) {
        e.preventDefault(); e.stopPropagation();
        const { added } = await this.importFiles([...e.dataTransfer.files]);
        if (added[0]) this.decks[deckId].load(added[0].id, { force: e.shiftKey });
      }
    });
  }

  // ---------- Biblioteca ----------
  async importFiles(files) {
    if (!files.length) return { added: [], rejected: [] };
    const r = await this.library.addFiles(files);
    if (r.added.length) notify(`${r.added.length} pista${r.added.length > 1 ? 's' : ''} añadida${r.added.length > 1 ? 's' : ''}. Analizando BPM y tono…`, 'info', 2600);
    for (const x of r.rejected) notify(`«${x.name}» no se ha añadido: ${x.reason}.`, 'error', 6000);
    return r;
  }

  async addDemoTracks() {
    const existing = this.library.list.filter((t) => t.demo);
    if (existing.length >= 2) { notify('Las pistas demo ya están en tu biblioteca.', 'info'); return; }
    notify('Generando pistas demo en tu navegador…', 'info', 2000);
    try {
      const files = await generateDemoFiles();
      await this.importFiles(files);
    } catch (e) {
      notify('No se pudieron generar las pistas demo: ' + e.message, 'error');
    }
  }

  loadSelected(deckId) {
    const id = this.libraryView.selectedId;
    if (!id) { notify('Selecciona primero una pista en la biblioteca.', 'info'); return; }
    this.decks[deckId].load(id);
  }

  // ---------- Ajustes y sesión ----------
  setSetting(path, value) {
    const parts = path.split('.');
    let o = this.settings;
    for (let i = 0; i < parts.length - 1; i++) o = o[parts[i]];
    o[parts[parts.length - 1]] = value;
    switch (path) {
      case 'audio.limiter': this.engine.setLimiter(value); break;
      case 'audio.autoGain': for (const d of Object.values(this.decks)) { d.autoGain = value; d.applyAutoGain(); } break;
      case 'xfCurve': this.applyXf(); break;
      case 'allowLoadWhilePlaying': for (const d of Object.values(this.decks)) d.allowLoadWhilePlaying = value; break;
    }
    this.mixerView?.render();
    this.saveSettings();
  }

  setCueMode(mode) {
    this.engine.router.setMode(mode);
    this.settings.audio.cueMode = this.engine.router.mode;
    this.mixerView.render();
    this.saveSettings();
  }

  saveSettings = debounce(() => {
    this.settings.keys = this.keyboard?.serialize() || this.settings.keys;
    this.settings.midi.mappings = this.midi?.mappings || [];
    this.db.setKV('settings', this.settings).catch(console.error);
  }, 300);

  saveSession = debounce(() => {
    if (!this.decks) return;
    const s = { decks: {}, controls: this.registry.snapshot(), savedAt: Date.now() };
    for (const [id, d] of Object.entries(this.decks)) s.decks[id] = d.sessionState();
    this.db.setKV('session', s).catch(console.error);
  }, 800);

  async restoreSession() {
    const s = this.session;
    if (!s) return;
    this.registry.restore(s.controls);
    for (const id of ['A', 'B']) {
      const ds = s.decks?.[id];
      const d = this.decks[id];
      if (!ds) continue;
      d.range = ds.range || 8;
      d.quantize = ds.quantize ?? true;
      d.jumpBeats = ds.jumpBeats || 4;
      d.setKeylock(!!ds.keylock);
      if (ds.trackId && this.library.get(ds.trackId)) {
        const ok = await d.load(ds.trackId, { position: ds.position || 0 });
        if (ok) d.setPitch(ds.pitch || 0);
      } else d.setPitch(ds.pitch || 0);
      d.emit('state');
    }
  }

  async resetSettings() {
    const keepOnboarding = true;
    this.settings = DEFAULT_SETTINGS();
    this.settings.onboardingDone = keepOnboarding;
    this.keyboard.resetDefaults();
    this.midi.clear();
    for (const d of this.registry.list()) if (d.type === 'range') this.registry.reset(d.id);
    this.engine.setLimiter(true);
    this.engine.router.setMode('none');
    for (const d of Object.values(this.decks)) { d.autoGain = true; d.applyAutoGain(); d.allowLoadWhilePlaying = false; }
    this.applyXf();
    this.mixerView.render();
    await this.db.setKV('settings', this.settings);
    notify('Ajustes restablecidos.', 'info');
  }

  // ---------- Eventos globales ----------
  bindGlobal() {
    const unlock = () => this.engine.resume().then(() => this.renderTopbar());
    document.addEventListener('pointerdown', unlock, true);
    document.addEventListener('keydown', unlock, true);
    this.engine.ctx.onstatechange = () => this.renderTopbar();

    // Aprendizaje MIDI: capturar el clic sobre un control
    document.addEventListener('pointerdown', (e) => {
      if (!this.midi.learning) return;
      if (e.target.closest('.learn-banner, .drawer')) return;
      const t = e.target.closest('[data-ctl]');
      if (!t) return;
      e.preventDefault();
      e.stopPropagation();
      this.midi.setLearnTarget(t.dataset.ctl);
    }, true);

    // Deshacer / rehacer globales
    document.addEventListener('keydown', (e) => {
      const tag = e.target.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      const mod = e.ctrlKey || e.metaKey;
      if (this.mode === 'studio') {
        if (tag === 'SELECT' || e.target.isContentEditable) return;
        if (mod && (e.key === 'z' || e.key === 'Z')) { e.preventDefault(); if (e.shiftKey) this.studio.redo(); else this.studio.undo(); return; }
        if (mod && (e.key === 'y' || e.key === 'Y')) { e.preventDefault(); this.studio.redo(); return; }
        if (e.code === 'Space' && !e.repeat && tag !== 'BUTTON') {
          e.preventDefault();
          if (this.studio.pos.playing) this.studio.stop(); else this.studio.play('arrangement');
          return;
        }
        if (e.key !== 'Escape') return;
      }
      if (mod && (e.key === 'z' || e.key === 'Z')) {
        e.preventDefault();
        const deck = this._lastEditedDeck();
        if (!deck) { notify('No hay cambios de pista que deshacer.', 'info'); return; }
        if (e.shiftKey) deck.redo(); else deck.undo();
      } else if (mod && (e.key === 'y' || e.key === 'Y')) {
        e.preventDefault();
        this._lastEditedDeck()?.redo();
      } else if (e.key === '?' && !mod) {
        e.preventDefault();
        this.manual.toggle('atajos');
      } else if (e.key === 'Escape') {
        if (this.midi.learning) this.midi.stopLearn();
        else if (!this.settingsView.el.hidden) this.settingsView.close();
      }
    });

    window.addEventListener('beforeunload', (e) => {
      this.saveSession.flush(); this.saveSettings.flush();
      // proteger una sesión en directo de un cierre accidental
      if (Object.values(this.decks).some((d) => d.playing) || this.recorder?.recording || this.studio?.pos.playing) { e.preventDefault(); e.returnValue = ''; }
    });
    document.addEventListener('visibilitychange', () => { if (document.hidden) { this.saveSession.flush(); } });
    // evitar que el navegador abra el archivo si se suelta fuera de una zona válida
    window.addEventListener('dragover', (e) => e.preventDefault());
    window.addEventListener('drop', (e) => e.preventDefault());
  }

  _lastEditedDeck() {
    const id = this.history.lastTrack;
    return Object.values(this.decks).find((d) => d.track?.id === id) || Object.values(this.decks).find((d) => d.track && this.history.canUndo(d.track.id));
  }

  updateFxBpm(force) {
    if (!this.mixerView) return;
    const t = FX_TARGETS[this.registry.get('fx.target')];
    let deck = null;
    if (t === 'A' || t === 'B') deck = this.decks[t];
    else {
      const playing = Object.values(this.decks).filter((d) => d.playing && d.bpm);
      if (this.sync.master?.playing) deck = this.sync.master;
      else if (playing.length === 1) deck = playing[0];
      else if (playing.length === 2) {
        const x = this.registry.get('xfader');
        deck = x <= 0 ? this.decks.A : this.decks.B;
      }
    }
    const bpm = deck?.bpm ? deck.effectiveBpm : 120;
    this.engine.fx.setBpm(bpm);
    const txt = `${bpm.toFixed(1)} BPM`;
    if (force || this.mixerView.fxBpm.textContent !== txt) this.mixerView.fxBpm.textContent = txt;
  }

  // ---------- Bucle de dibujo ----------
  loop() {
    let lastFx = 0, lastSync = 0;
    const ledCache = new WeakMap();
    const ctlEls = () => document.querySelectorAll('button[data-ctl]');
    let els = ctlEls();
    let elsAge = 0;
    const frame = (now) => {
      this.studioView.frame();
      for (const v of Object.values(this.deckViews)) v.frame(now);
      for (const z of Object.values(this.zoomWaves)) z.draw();
      this.mixerView.frame(now);
      // fase
      const A = this.decks.A, B = this.decks.B;
      const show = A.loaded && B.loaded && A.bpm && B.bpm;
      this.phase.classList.toggle('active', !!show);
      if (show) {
        const d = this.sync.phaseDiff(B, A); // -0.5..0.5 beats
        const dot = this.phaseBar.lastChild;
        dot.style.left = `${50 + d * 100}%`;
        dot.classList.toggle('ok', Math.abs(d) < 0.03);
      }
      // LEDs de botones
      if (now - elsAge > 2000) { els = ctlEls(); elsAge = now; }
      for (const b of els) {
        const id = b.dataset.ctl;
        const def = this.registry.def(id);
        if (!def) continue;
        const on = !!def.active?.();
        const dis = !!def.disabled?.();
        const key = (on ? 1 : 0) + (dis ? 2 : 0);
        if (ledCache.get(b) !== key) {
          ledCache.set(b, key);
          b.classList.toggle('on', on);
          b.classList.toggle('is-disabled', dis);
          b.setAttribute('aria-pressed', String(on));
        }
      }
      if (now - lastFx > 500) { lastFx = now; this.updateFxBpm(); }
      if (now - lastSync > 100) {
        this.renderRec();
        lastSync = now;
        this.libraryView.autoView.frame();
        const a = this.autodj;
        let t = '🎛 Auto DJ';
        if (a.active) {
          if (a.phase === 'mixing') t = '🎛 Mezclando…';
          else if (a.plan && a.curDeck) t = `🎛 Mezcla en ${Math.max(0, Math.round((a.plan.mixStart - a.curDeck.position) / (a.curDeck.player.rate || 1)))} s`;
          else t = '🎛 Auto DJ activo';
        }
        if (this.autoPill.textContent !== t) this.autoPill.textContent = t;
        this.autoPill.classList.toggle('ok', a.active);
      }
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }
}

const app = new App();
window.marea = app; // útil para depurar desde la consola
app.boot().catch((e) => {
  console.error(e);
  const root = document.getElementById('app');
  root.innerHTML = '';
  root.append(el('div', { class: 'fatal' },
    el('h1', { text: 'MAREA no ha podido arrancar' }),
    el('p', { text: e.message || String(e) }),
    el('p', { text: 'Requisitos: un navegador de escritorio reciente (Chrome, Edge, Firefox o Safari) y abrir la app desde http://localhost (no como archivo suelto). Consulta el README.' })));
});
