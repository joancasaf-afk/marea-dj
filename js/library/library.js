/*
 * Biblioteca musical: importación, análisis, persistencia y listas de reproducción.
 */
import { Emitter } from '../core/emitter.js';
import { uid } from '../core/utils.js';
import { readMetadata } from './metadata.js';

export const AUDIO_EXT = ['mp3', 'wav', 'wave', 'ogg', 'oga', 'opus', 'flac', 'm4a', 'aac', 'mp4', 'webm', 'aif', 'aiff'];

export class Library extends Emitter {
  constructor(db, engine, analyzer) {
    super();
    this.db = db;
    this.engine = engine;
    this.analyzer = analyzer;
    this.tracks = new Map();
    this.playlists = new Map();
    this._saveTimers = new Map();
    this.queue = Promise.resolve();
    this.busy = 0;
  }

  async load() {
    for (const t of await this.db.getAll('tracks')) {
      if (t.status === 'analyzing') t.status = 'pending'; // análisis interrumpido
      this.tracks.set(t.id, t);
    }
    for (const p of await this.db.getAll('playlists')) this.playlists.set(p.id, p);
    // reanudar análisis pendientes
    for (const t of this.tracks.values()) if (t.status === 'pending') this._enqueueAnalysis(t);
    this.emit('change');
  }

  get list() { return [...this.tracks.values()]; }
  get(id) { return this.tracks.get(id); }

  static isAudioFile(file) {
    const ext = (file.name.split('.').pop() || '').toLowerCase();
    return (file.type && file.type.startsWith('audio/')) || AUDIO_EXT.includes(ext);
  }

  /**
   * Importa archivos. Devuelve { added: [track], rejected: [{name, reason}] }.
   * Las pistas aparecen al momento y se analizan en segundo plano.
   */
  async addFiles(files, { onAnalyzed } = {}) {
    const added = [], rejected = [];
    for (const file of files) {
      if (!Library.isAudioFile(file)) {
        rejected.push({ name: file.name, reason: 'no es un archivo de audio' });
        continue;
      }
      const meta = await readMetadata(file);
      // pistas creadas por la propia app (Estudio) traen su BPM y nombre exactos
      if (file.bpmHint) meta.taggedBpm = file.bpmHint;
      if (file.titleHint) meta.title = file.titleHint;
      if (file.artistHint) meta.artist = file.artistHint;
      const t = {
        id: uid(),
        title: meta.title,
        artist: meta.artist,
        album: meta.album,
        fileName: file.name,
        mime: file.type || '',
        size: file.size,
        duration: 0,
        bpm: meta.taggedBpm || 0,
        taggedBpm: meta.taggedBpm || 0,
        exactBpm: !!file.bpmHint,
        firstBeat: 0,
        keyIndex: -1,
        gainDb: 0,
        addedAt: Date.now(),
        status: 'pending',
        hotcues: Array(8).fill(null),
        cuePoint: null,
        demo: !!file.demo,
      };
      try {
        await this.db.put('blobs', { id: t.id, blob: file });
      } catch (e) {
        rejected.push({ name: file.name, reason: 'sin espacio en el almacenamiento del navegador' });
        continue;
      }
      this.tracks.set(t.id, t);
      await this.db.put('tracks', t);
      added.push(t);
      this._enqueueAnalysis(t, onAnalyzed);
    }
    this.emit('change');
    return { added, rejected };
  }

  _enqueueAnalysis(t, onAnalyzed) {
    this.busy++;
    this.emit('busy', this.busy);
    const job = async () => {
      if (!this.tracks.has(t.id)) return;
      t.status = 'analyzing';
      this.emit('track', t);
      try {
        const rec = await this.db.get('blobs', t.id);
        if (!rec) throw new Error('archivo no encontrado');
        const ab = await rec.blob.arrayBuffer();
        let buf;
        try { buf = await this.engine.decode(ab); } catch { throw new Error('el navegador no puede decodificar este formato o el archivo está dañado'); }
        const r = await this.analyzer.analyze(buf);
        await this.db.put('waveforms', { id: t.id, ...r.waveform });
        t.duration = r.duration;
        if (!t.bpmLocked) {
          // si la etiqueta del archivo indica el doble o la mitad, usamos la octava de la etiqueta
          const tagged = t.taggedBpm || 0;
          let bpm = r.bpm || tagged;
          if (tagged && r.bpm) {
            if (Math.abs(r.bpm * 2 - tagged) < 2) bpm = r.bpm * 2;
            else if (Math.abs(r.bpm / 2 - tagged) < 2) bpm = r.bpm / 2;
          }
          t.bpm = t.exactBpm ? t.taggedBpm : bpm;
          t.firstBeat = t.exactBpm ? 0 : r.firstBeat;
        }
        t.keyIndex = r.keyIndex;
        t.gainDb = r.gainDb;
        t.loudnessDb = r.loudnessDb;
        t.status = 'ready';
        delete t.error;
        await this.db.put('tracks', t);
        this.emit('track', t);
        this.emit('analyzed', t);
        onAnalyzed?.(t, null);
      } catch (e) {
        t.status = 'error';
        t.error = e.message || String(e);
        this.emit('track', t);
        this.emit('error', t, t.error);
        onAnalyzed?.(t, e);
        // archivos ilegibles: se eliminan para no dejar entradas rotas
        await this.removeTrack(t.id, { silent: true });
      }
    };
    this.queue = this.queue.then(job, job).finally(() => {
      this.busy--;
      this.emit('busy', this.busy);
    });
    return this.queue;
  }

  async reanalyze(id) {
    const t = this.tracks.get(id);
    if (!t) return;
    t.bpmLocked = false;
    t.status = 'pending';
    return this._enqueueAnalysis(t);
  }

  async getBlob(id) { return (await this.db.get('blobs', id))?.blob || null; }
  async getWaveform(id) { return await this.db.get('waveforms', id); }

  updateTrack(id, patch) {
    const t = this.tracks.get(id);
    if (!t) return;
    Object.assign(t, patch);
    this.emit('track', t);
    clearTimeout(this._saveTimers.get(id));
    this._saveTimers.set(id, setTimeout(() => this.db.put('tracks', t).catch(console.error), 250));
  }

  async removeTrack(id, { silent = false } = {}) {
    this.tracks.delete(id);
    await Promise.all([this.db.delete('tracks', id), this.db.delete('blobs', id), this.db.delete('waveforms', id)]);
    for (const p of this.playlists.values()) {
      if (p.trackIds.includes(id)) {
        p.trackIds = p.trackIds.filter((x) => x !== id);
        await this.db.put('playlists', p);
      }
    }
    if (!silent) this.emit('change');
    else this.emit('change');
  }

  async clearAll() {
    for (const s of ['tracks', 'blobs', 'waveforms', 'playlists']) await this.db.clear(s);
    this.tracks.clear();
    this.playlists.clear();
    this.emit('change');
    this.emit('playlists');
  }

  // ---- Listas ----
  async createPlaylist(name) {
    const p = { id: uid(), name: name || 'Nueva lista', trackIds: [], createdAt: Date.now() };
    this.playlists.set(p.id, p);
    await this.db.put('playlists', p);
    this.emit('playlists');
    return p;
  }
  async renamePlaylist(id, name) {
    const p = this.playlists.get(id);
    if (!p || !name) return;
    p.name = name;
    await this.db.put('playlists', p);
    this.emit('playlists');
  }
  async deletePlaylist(id) {
    this.playlists.delete(id);
    await this.db.delete('playlists', id);
    this.emit('playlists');
  }
  async addToPlaylist(pid, tid) {
    const p = this.playlists.get(pid);
    if (!p || !this.tracks.has(tid)) return false;
    if (p.trackIds.includes(tid)) return false;
    p.trackIds.push(tid);
    await this.db.put('playlists', p);
    this.emit('playlists');
    return true;
  }
  async removeFromPlaylist(pid, tid) {
    const p = this.playlists.get(pid);
    if (!p) return;
    p.trackIds = p.trackIds.filter((x) => x !== tid);
    await this.db.put('playlists', p);
    this.emit('playlists');
  }

  async storageEstimate() {
    if (!navigator.storage?.estimate) return null;
    try { return await navigator.storage.estimate(); } catch { return null; }
  }
}
