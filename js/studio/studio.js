/*
 * Controlador del Estudio: proyectos guardados, deshacer, nodo de audio en directo y exportación.
 * Toda edición pasa por edit(), que guarda una copia para deshacer, envía el proyecto
 * al hilo de audio y lo guarda en IndexedDB.
 */
import { Emitter } from '../core/emitter.js';
import { uid } from '../core/utils.js';
import { emptyProject, genreProject, GENRES, N_SCENES, migrateProject } from './presets.js';
import { encodeWav } from '../library/demo-tracks.js';

export class Studio extends Emitter {
  constructor(app) {
    super();
    this.app = app;
    this.projects = [];
    this.p = null;
    this.undoStack = [];
    this.redoStack = [];
    this.pos = { step: 0, playing: false, active: {}, queued: {}, block: -1, mode: 'session', launch: {} };
    this.node = null;
    this.ready = false;
  }

  async init() {
    const ctx = this.app.engine.ctx;
    try {
      await ctx.audioWorklet.addModule(new URL('./studio-processor.js', import.meta.url));
      this.node = new AudioWorkletNode(ctx, 'studio-processor', { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [2] });
      this.out = ctx.createGain();
      this.out.gain.value = 0.9;
      this.node.connect(this.out).connect(this.app.engine.masterBus);
      this.node.port.onmessage = (e) => {
        const m = e.data;
        if (m.type === 'pos') {
          const wasPlaying = this.pos.playing;
          this.pos = m;
          if (wasPlaying && !m.playing && m.ended) this.emit('ended');
        }
      };
      this.ready = true;
    } catch (e) {
      console.error(e);
      this.error = 'No se pudo iniciar el motor del Estudio en este navegador.';
    }
    const saved = await this.app.db.getKV('studio');
    this.projects = saved?.projects?.length ? saved.projects : [];
    const cur = this.projects.find((x) => x.id === saved?.currentId);
    if (cur) this._setCurrent(cur);
    else this.newProject('reggaeton', { silent: true });
  }

  _send(msg) { if (this.node) this.node.port.postMessage(msg); }
  _push() { this._send({ type: 'project', project: this.p }); }

  _setCurrent(p) {
    this.p = migrateProject(p);
    this.undoStack = [];
    this.redoStack = [];
    this._push();
    this.emit('project');
  }

  save() {
    clearTimeout(this._st);
    this._st = setTimeout(() => {
      const i = this.projects.findIndex((x) => x.id === this.p.id);
      if (i >= 0) this.projects[i] = this.p; else this.projects.push(this.p);
      this.app.db.setKV('studio', { projects: this.projects, currentId: this.p.id }).catch(console.error);
    }, 400);
  }

  /** Aplica un cambio con deshacer. light=true para cambios continuos (no crea paso de deshacer). */
  edit(fn, { undo = true } = {}) {
    if (undo) {
      this.undoStack.push(JSON.stringify(this.p));
      if (this.undoStack.length > 80) this.undoStack.shift();
      this.redoStack = [];
    }
    fn(this.p);
    this.p.updatedAt = Date.now();
    this._push();
    this.save();
    this.emit('change', { light: !undo });
  }
  undo() {
    const s = this.undoStack.pop();
    if (!s) return false;
    this.redoStack.push(JSON.stringify(this.p));
    this.p = JSON.parse(s);
    this._push(); this.save(); this.emit('project');
    return true;
  }
  redo() {
    const s = this.redoStack.pop();
    if (!s) return false;
    this.undoStack.push(JSON.stringify(this.p));
    this.p = JSON.parse(s);
    this._push(); this.save(); this.emit('project');
    return true;
  }

  // ---------- Proyectos ----------
  newProject(genreId, { silent = false, drumsOnly = false } = {}) {
    this.stop();
    const p = genreId ? genreProject(genreId) : emptyProject();
    if (drumsOnly) {
      for (const t of ['bass', 'chords', 'lead', 'fx']) p.clips[t] = new Array(N_SCENES).fill(null);
      p.name = p.name.replace('Base', 'Ritmo');
    }
    p.id = uid();
    let name = p.name, n = 2;
    while (this.projects.some((x) => x.name === name)) name = `${p.name} ${n++}`;
    p.name = name;
    this.projects.push(p);
    this._setCurrent(p);
    this.save();
    if (!silent) this.app.notify(`Proyecto «${p.name}» creado a ${p.bpm} BPM. Pulsa ▶ en una escena para escucharlo.`, 'info', 3500);
  }
  open(id) {
    const p = this.projects.find((x) => x.id === id);
    if (!p) return;
    this.stop();
    this._setCurrent(p);
    this.save();
  }
  deleteCurrent() {
    this.stop();
    this.projects = this.projects.filter((x) => x.id !== this.p.id);
    if (this.projects.length) this._setCurrent(this.projects[this.projects.length - 1]);
    else this.newProject(null, { silent: true });
    this.save();
  }
  /** Sustituye solo el ritmo del proyecto actual por el de un género. */
  applyGenreDrums(genreId) {
    const g = genreProject(genreId);
    this.edit((p) => { p.clips.drums = g.clips.drums; p.clips.fx = g.clips.fx; p.kit = g.kit; p.bpm = g.bpm; p.swing = g.swing; });
  }

  // ---------- Transporte ----------
  async play(mode = 'session', opts = {}) {
    await this.app.engine.resume();
    this._send({ type: 'play', mode, opts });
  }
  stop() { this._send({ type: 'stop' }); }
  launchScene(i) { this.app.engine.resume(); this._send({ type: 'launchScene', idx: i }); }
  launchClip(track, idx) { this.app.engine.resume(); this._send({ type: 'launchClip', track, idx }); }
  stopTrack(track) { this._send({ type: 'launchClip', track, idx: null }); }
  /** Botonera: dispara un sonido al momento (aunque el Estudio esté parado). */
  oneshot(lane, vel = 0.9) { this.app.engine.resume(); this._send({ type: 'oneshot', lane, vel }); }
  setSfxGain(g) { this._send({ type: 'sfxGain', g }); }
  preview(track, what) { this.app.engine.resume(); this._send({ type: 'preview', track, what }); }

  totalBars() { return (this.p.arrangement || []).reduce((a, b) => a + b.bars, 0); }

  // ---------- Exportar ----------
  /** Renderiza el arreglo a WAV. Devuelve un File. */
  render(onProgress) {
    return new Promise((resolve, reject) => {
      if (!this.totalBars()) { reject(new Error('El arreglo está vacío: añade escenas al arreglo.')); return; }
      const w = new Worker(new URL('./export-worker.js', import.meta.url), { type: 'module' });
      w.onmessage = (e) => {
        const m = e.data;
        if (m.type === 'progress') onProgress?.(m.p);
        else if (m.type === 'done') {
          w.terminate();
          const buf = { numberOfChannels: 2, sampleRate: m.sr, length: m.L.length, getChannelData: (c) => (c ? m.R : m.L) };
          const blob = encodeWav(buf);
          const safe = this.p.name.replace(/[\\/:*?"<>|]/g, '').trim() || 'cancion';
          const f = new File([blob], `MAREA Estudio - ${safe}.wav`, { type: 'audio/wav' });
          f.bpmHint = this.p.bpm;
          f.titleHint = this.p.name;
          f.artistHint = 'MAREA Estudio';
          resolve(f);
        } else if (m.type === 'error') { w.terminate(); reject(new Error(m.message)); }
      };
      w.onerror = (e) => { w.terminate(); reject(new Error(e.message || 'Error en el exportador')); };
      w.postMessage({ project: JSON.parse(JSON.stringify(this.p)), sr: 44100 });
    });
  }

  genres() { return GENRES; }
}
