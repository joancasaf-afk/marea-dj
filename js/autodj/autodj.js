/*
 * Auto DJ: pincha la cola de canciones sin intervención.
 *
 * Ciclo por canción:
 *  1. Carga la siguiente pista en el deck libre y planifica la transición (planner.js).
 *  2. Un segundo antes, prepara el deck entrante (punto de entrada, SYNC, graves cortados)
 *     y programa su arranque con precisión de muestra en el hilo de audio.
 *  3. Durante la mezcla automatiza crossfader, EQ, filtro y eco según el estilo,
 *     moviendo los mismos controles que verías mover a un DJ.
 *  4. Al terminar, para la saliente, deja la mesa en neutro, anota la transición
 *     y (opcional) devuelve poco a poco la pista nueva a su tempo original.
 * Si tocas un control automatizado durante una mezcla, el Auto DJ se aparta y te deja el mando.
 */
import { Emitter } from '../core/emitter.js';
import { uid, keyName, wheelCode } from '../core/utils.js';
import { planTransition, automation, bridgeTempo, STYLE_SHORT } from './planner.js';

const DEFAULTS = { bars: 16, style: 'auto', smart: false, tempoReturn: true, repeat: false, maxPitch: 8, songLen: 90, horn: false };
const TRANSPORT = /^(A|B)\.(play|cue|stop|start|sync|jumpBack|jumpFwd)$/;

export class AutoDJ extends Emitter {
  constructor(app) {
    super();
    this.app = app;
    this.R = app.registry;
    this.decks = app.decks;
    // La playlist del Auto DJ es FIJA: las canciones no se borran al sonar.
    // pos = índice de la que suena; nextPos = índice de la que está preparada para entrar.
    this.queue = [];
    this.pos = -1;
    this.nextPos = -1;
    this.forceNext = null; // índice elegido a mano para que suene después
    this.log = [];
    this.settings = { ...DEFAULTS };
    this.active = false;
    this.cur = null;       // id del deck que suena
    this.plan = null;
    this.phase = 'idle';   // idle | loading | ready | armed | mixing
    this.ramp = null;
    this.loadingNext = false;
    this.mix = null;
    this.played = [];      // pistas de la sesión, en orden
    this.overrides = {};   // ajustes por transición de una sesión DJ: {'a>b': {style, bars}}
    this._timer = null;

    this.R.on('change', (id, v, source) => this._onControl(id, source));
    this.R.on('press', (id, source) => {
      if (source !== 'autodj' && this.phase === 'mixing' && TRANSPORT.test(id)) this.abort('has tocado el transporte de un deck');
    });
  }

  // ---------- Persistencia ----------
  async load() {
    const s = await this.app.db.getKV('autodj');
    if (s) {
      // la biblioteca aún no está cargada: se filtra cuando lo esté (evento «change»)
      this.queue = s.queue || [];
      this.pos = Number.isInteger(s.pos) && s.pos < this.queue.length ? s.pos : -1;
      this.log = s.log || [];
      this.settings = { ...DEFAULTS, ...(s.settings || {}) };
    }
    this.app.library.on('change', () => {
      if (!this.app.library.tracks.size && this.queue.length) return; // biblioteca todavía cargando
      const before = this.queue.length;
      if (!this.queue.some((id) => !this.app.library.get(id))) return;
      const keep = this.queue.map((id) => !!this.app.library.get(id));
      const shift = (i) => (i < 0 ? i : keep[i] ? keep.slice(0, i).filter(Boolean).length : -1);
      this.pos = shift(this.pos);
      this.nextPos = shift(this.nextPos);
      this.forceNext = null;
      this.queue = this.queue.filter((id) => this.app.library.get(id));
      if (before !== this.queue.length) this._changed();
    });
  }
  save() {
    clearTimeout(this._saveT);
    this._saveT = setTimeout(() => this.app.db.setKV('autodj', { queue: this.queue, pos: this.pos, log: this.log.slice(-300), settings: this.settings }).catch(console.error), 300);
  }
  _changed() { this.emit('change'); this.save(); }

  // ---------- Cola ----------
  /** Añade canciones al final de la playlist (o justo después de la que suena, con front). */
  enqueue(ids, { front = false } = {}) {
    const add = ids.filter((id) => this.app.library.get(id));
    if (!add.length) return 0;
    if (front) {
      const at = this.pos + 1;
      this.queue.splice(at, 0, ...add);
      if (this.nextPos >= at) this.nextPos += add.length;
      this.forceNext = at;
      // si ya hay una mezcla planificada y aún no está armada, se prepara la nueva
      if (this.active && this.phase === 'ready') this._unloadNext();
    } else this.queue.push(...add);
    this._changed();
    return add.length;
  }
  /** Estado de cada fila: 'played' | 'playing' | 'next' | 'up' */
  rowState(i) {
    if (this.active && i === this.pos) return 'playing';
    if (this.active && i === this.nextPos && this.nextDeck?.track) return 'next';
    return this.played.includes(this.queue[i]) ? 'played' : 'up';
  }
  /** Índice de la canción que entrará después de la actual. */
  upcomingIndex() {
    if (this.forceNext != null && this.forceNext < this.queue.length) return this.forceNext;
    const n = this.pos + 1;
    if (n < this.queue.length) return n;
    return this.settings.repeat && this.queue.length > 1 ? 0 : -1;
  }
  dequeue(i) {
    if (this.active && (i === this.pos || (i === this.nextPos && this.phase === 'mixing'))) {
      this.app.notify('Esa canción está sonando: no se puede quitar ahora.', 'info', 2500);
      return;
    }
    const wasNext = this.active && i === this.nextPos;
    this.queue.splice(i, 1);
    const fix = (k) => (k > i ? k - 1 : k);
    this.pos = fix(this.pos);
    this.nextPos = wasNext ? -1 : fix(this.nextPos);
    if (this.forceNext != null) this.forceNext = this.forceNext === i ? null : fix(this.forceNext);
    if (wasNext && (this.phase === 'ready' || this.phase === 'armed' || this.phase === 'loading')) this._unloadNext();
    this._changed();
  }
  move(i, dir) {
    const j = i + dir;
    if (j < 0 || j >= this.queue.length) return;
    [this.queue[i], this.queue[j]] = [this.queue[j], this.queue[i]];
    const sw = (k) => (k === i ? j : k === j ? i : k);
    this.pos = sw(this.pos);
    this.nextPos = sw(this.nextPos);
    if (this.forceNext != null) this.forceNext = sw(this.forceNext);
    this._changed();
    // la que iba a entrar ya no es la siguiente en la lista: preparar la correcta
    if (this.active && this.phase === 'ready' && this.forceNext == null && this.nextPos !== this.pos + 1) this._unloadNext();
  }
  /** Elegir a mano qué canción suena después (o, parado, desde cuál empezar). */
  playNext(i) {
    if (i < 0 || i >= this.queue.length) return;
    if (!this.active) { this.pos = i - 1; this.nextPos = -1; this.forceNext = null; this._changed(); this.start(); return; }
    if (i === this.pos || (i === this.nextPos && this.phase !== 'ready')) return;
    this.forceNext = i;
    if (this.phase === 'ready' || this.phase === 'loading') this._unloadNext();
    this._changed();
  }
  clearQueue() {
    if (this.active) {
      // se queda solo la que suena (y la que está entrando)
      const keep = [this.pos, this.phase === 'mixing' || this.phase === 'armed' ? this.nextPos : -1].filter((k) => k >= 0);
      this.queue = keep.map((k) => this.queue[k]);
      this.pos = 0; this.nextPos = keep.length > 1 ? 1 : -1;
      if (this.phase === 'ready') this._unloadNext();
    } else { this.queue = []; this.pos = -1; this.nextPos = -1; }
    this.forceNext = null;
    this._changed();
  }
  /**
   * Sustituye la playlist por estas canciones (en este orden). Si el Auto DJ está sonando,
   * se conservan la canción actual (y la que ya está entrando) al principio.
   */
  setPlaylist(ids) {
    ids = ids.filter((id) => this.app.library.get(id));
    if (this.active && this.pos >= 0) {
      const keepTo = Math.max(this.pos, this.phase === 'mixing' || this.phase === 'armed' ? this.nextPos : -1);
      const head = this.queue.slice(this.pos, keepTo + 1);
      this.queue = [...head, ...ids.filter((id) => !head.includes(id))];
      this.nextPos = this.nextPos >= 0 && this.nextPos <= keepTo ? this.nextPos - this.pos : -1;
      this.pos = 0;
      if (this.phase === 'ready' || this.phase === 'loading') this._unloadNext();
    } else {
      this.queue = ids.slice();
      this.pos = -1; this.nextPos = -1;
    }
    this.forceNext = null;
    this._changed();
  }
  /** Reordena la playlist (visiblemente) para que cada canción encaje con la siguiente. */
  smartSort(orderFn) {
    const lib = this.app.library;
    const fixedTo = this.active ? Math.max(this.pos, this.phase === 'mixing' || this.phase === 'armed' ? this.nextPos : -1) : -1;
    const head = this.queue.slice(0, fixedTo + 1);
    const rest = this.queue.slice(fixedTo + 1).map((id) => lib.get(id)).filter(Boolean);
    const ready = rest.filter((t) => t.status === 'ready'), pending = rest.filter((t) => t.status !== 'ready');
    const anchor = head.length ? lib.get(head[head.length - 1]) : null;
    const ordered = anchor && anchor.status === 'ready' ? orderFn([anchor, ...ready]).slice(1) : orderFn(ready);
    this.queue = [...head, ...ordered.map((t) => t.id), ...pending.map((t) => t.id)];
    this.forceNext = null;
    if (this.active && this.phase === 'ready') this._unloadNext();
    this._changed();
  }
  setSetting(k, v) {
    this.settings[k] = v;
    this._changed();
    if (this.active && this.phase === 'ready') this._replan();
  }

  get curDeck() { return this.cur ? this.decks[this.cur] : null; }
  get nextDeck() { return this.cur ? this.decks[this.cur === 'A' ? 'B' : 'A'] : null; }
  get nextTrack() { return this.phase === 'ready' || this.phase === 'armed' || this.phase === 'mixing' ? this.nextDeck?.track : null; }

  // ---------- Encendido ----------
  async start() {
    if (this.active) return;
    const D = this.decks;
    const lib = this.app.library;
    const playing = Object.values(D).filter((d) => d.playing);
    if (!playing.length && !this.queue.length) {
      // sin playlist: usar toda la colección en el orden de la biblioteca
      const ok = (id) => lib.get(id) && lib.get(id).status !== 'error';
      const ids = this.app.libraryView.visibleIds().filter(ok);
      this.queue = ids.length ? ids : lib.list.map((t) => t.id).filter(ok);
    }
    if (!playing.length && !this.queue.length) {
      this.app.notify('Añade al menos dos canciones: suéltalas en la zona «Suelta aquí tus canciones».', 'warn', 6000);
      return;
    }
    if (!playing.length && this.pos >= this.queue.length - 1 && !this.settings.repeat) this.pos = -1; // ya se escuchó entera: desde el principio
    if (!playing.length && this.queue.length === 1) this.app.notify('Solo hay una canción en la playlist: sonará, y mezclará en cuanto añadas otra.', 'info', 6000);
    await this.app.engine.resume();
    this.active = true;
    this.played = [];
    this.app.notify('Auto DJ en marcha. Si tocas el crossfader o la EQ durante una mezcla, te cede el control.', 'info', 5000);
    if (playing.length) {
      // continuar desde lo que ya suena (el deck con más volumen en el crossfader)
      const x = this.R.get('xfader');
      const d = playing.length === 1 ? playing[0] : (x <= 0 ? D.A : D.B);
      this.cur = d.id;
      this._other(d).pause();
      this._neutral(d.id);
      this._setC('xfader', d.id === 'A' ? -1 : 1);
      this.played.push(d.track.id);
      // la que suena pasa a ser la posición actual de la playlist
      let k = this.queue.indexOf(d.track.id);
      if (k < 0) { this.queue.splice(Math.max(0, this.pos + 1), 0, d.track.id); k = Math.max(0, this.pos + 1); }
      this.pos = k; this.nextPos = -1; this.forceNext = null;
      this.entryPos = d.position;
      this.phase = 'idle';
    } else {
      const idx = this.forceNext ?? Math.max(0, this.pos + 1);
      this.forceNext = null;
      this.pos = idx; this.nextPos = -1;
      const id = this.queue[idx];
      const deck = !D.A.playing ? D.A : D.B;
      this.phase = 'loading';
      this.emit('change');
      const ok = await deck.load(id, { force: true });
      if (!ok || !this.active) { this.stop(); return; }
      this.cur = deck.id;
      this._neutral('A'); this._neutral('B');
      this.R.set('A.fader', Math.max(0.85, this.R.get('A.fader')), 'autodj');
      this.R.set('B.fader', Math.max(0.85, this.R.get('B.fader')), 'autodj');
      this._setC('xfader', deck.id === 'A' ? -1 : 1);
      const t = deck.track;
      const startAt = Math.max(0, t.cuePoint ?? t.firstBeat ?? 0);
      deck.seek(startAt);
      deck.play();
      this.entryPos = startAt;
      this.played.push(id);
      this.phase = 'idle';
    }
    this._timer = setInterval(() => this.tick(), 100); // respaldo: el reloj principal son los informes del hilo de audio
    this._changed();
  }

  /** Pincha una sesión DJ tal como se planificó (orden fijo y ajustes por transición). */
  async playSet(set) {
    if (this.active) this.stop();
    for (const d of Object.values(this.decks)) if (d.playing) d.pause();
    Object.assign(this.settings, { bars: set.opts.bars, style: set.opts.style, songLen: set.opts.songLen, tempoReturn: set.opts.tempoReturn, smart: false, repeat: false });
    this.overrides = { ...(set.overrides || {}) };
    this.queue = set.trackIds.filter((id) => this.app.library.get(id));
    this.pos = -1; this.nextPos = -1; this.forceNext = null;
    this._changed();
    await this.start();
  }

  stop(reason) {
    if (!this.active) return;
    clearInterval(this._timer);
    this._timer = null;
    if (this.phase === 'armed') this.nextDeck?.pause();
    if (this.phase !== 'mixing') this.nextPos = -1;
    this.active = false;
    this.phase = 'idle';
    this.plan = null;
    this.mix = null;
    this.ramp = null;
    for (const d of Object.values(this.decks)) { d.marks = []; d.setSyncNudge?.(0); }
    if (this._waitOff) { this._waitOff(); this._waitOff = null; }
    if (reason) this.app.notify(`Auto DJ detenido: ${reason}.`, 'info', 5000);
    this._changed();
  }

  toggle() {
    if (this.active) this.stop();
    else { this.overrides = {}; this.start(); }
  }

  /** Mezclar ya, en el siguiente compás. */
  mixNow() {
    if (!this.active) { this.app.notify('Inicia antes el Auto DJ.', 'info'); return; }
    if (this.phase !== 'ready') { this.app.notify(this.phase === 'mixing' ? 'Ya está mezclando.' : 'Preparando la siguiente canción…', 'info'); return; }
    this._replan(true);
  }

  /** Cambiar la siguiente canción por la que viene después en la cola. */
  skipNext() {
    if (!this.active || !(this.phase === 'ready' || this.phase === 'loading')) return;
    const skipped = this.nextDeck?.track;
    const after = this.nextPos >= 0 ? this.nextPos + 1 : this.pos + 2;
    this._unloadNext();
    this.forceNext = after < this.queue.length ? after : (this.settings.repeat ? 0 : null);
    if (this.forceNext === this.pos) this.forceNext = null;
    if (skipped) this.app.notify(`Saltada: «${skipped.title}».`, 'info', 2500);
  }

  // ---------- Bucle ----------
  tick() {
    if (!this.active) return;
    const cur = this.curDeck;
    if (!cur?.loaded) return;
    const nxt = this.nextDeck;
    const pos = cur.position;

    if (this.phase === 'mixing') { this._mixTick(); return; }

    // vuelta gradual al tempo original tras una mezcla
    // rampas de tempo: vuelta al tempo original tras una mezcla, o «puente» hacia la siguiente
    if (this.ramp && cur.playing) {
      const r = this.ramp;
      const prog = Math.max(0, Math.min(1, (pos - r.from) / r.len));
      const e = prog * prog * (3 - 2 * prog); // suave al empezar y al terminar
      cur.setPitch(r.fromPitch + (r.toPitch - r.fromPitch) * e, { fromSync: true });
      if (prog >= 1) {
        this.ramp = null;
        if (Math.abs(r.toPitch) < 0.05) this._keylock(cur, false);
      }
    }

    if (this.phase === 'idle') {
      if (!cur.playing && pos >= cur.duration - 0.2) { this.stop('fin de la playlist'); return; }
      if (this.upcomingIndex() >= 0) this._loadNext();
      else if (!cur.playing && !cur.startPending) { /* esperando a que vuelva a sonar */ }
      return;
    }

    if (this.phase === 'ready' && this.plan) {
      if (!cur.playing) return; // pausado por el usuario: esperamos
      if (pos > this.plan.mixStart + 0.3) { this._replan(); return; } // saltó más allá del punto
      if (pos >= this.plan.mixStart - 1.0) this._arm();
      return;
    }

    if (this.phase === 'armed') {
      // el usuario movió la saliente tras armar: cancelar y replanificar
      const expected = this.plan.inStartOut;
      if (!cur.playing || pos > expected + 0.6 || pos < this.mix.armedAt - 0.5) {
        nxt.pause();
        nxt.setSyncNudge(0);
        this._prepareIncomingSeek();
        this._replan();
        return;
      }
      if (pos >= this.plan.mixStart - 0.02) {
        this.phase = 'mixing';
        if (this.settings.horn) this.app.studio?.oneshot('fx_horn', 0.8);
        this.emit('change');
        this._mixTick();
      }
    }
  }

  _loadNext() {
    if (this.loadingNext) return;
    const nxt = this.nextDeck;
    const idx = this.upcomingIndex();
    if (idx < 0) return;
    this.forceNext = null;
    this.nextPos = idx;
    const id = this.queue[idx];
    this.loadingNext = true;
    this.phase = 'loading';
    this.emit('change');
    if (nxt.playing) nxt.pause();
    nxt.load(id, { force: true }).then((ok) => {
      this.loadingNext = false;
      if (!this.active) return;
      if (!ok) {
        // no se pudo cargar: se salta esa canción (sigue en la lista)
        this.forceNext = idx + 1 < this.queue.length ? idx + 1 : null;
        this.nextPos = -1; this.phase = 'idle'; this.emit('change'); return;
      }
      this._replan();
    });
  }

  _unloadNext() {
    const nxt = this.nextDeck;
    if (this.phase === 'armed') nxt.pause();
    if (nxt?.track && this.phase !== 'mixing') {
      nxt.marks = [];
      this.curDeck.marks = [];
    }
    this.plan = null;
    this.nextPos = -1;
    this.phase = 'idle';
    this.emit('change');
  }

  _replan(now = false) {
    const cur = this.curDeck, nxt = this.nextDeck;
    if (!cur?.track || !nxt?.track) { this.phase = 'idle'; return; }
    // sin análisis (BPM, compases, forma de onda) no se puede planificar: esperar
    const pending = [cur.track, nxt.track].filter((t) => t.status !== 'ready');
    if (pending.length) {
      this.phase = 'loading';
      this.emit('change');
      if (!this._waitOff) {
        this._waitOff = this.app.library.on('analyzed', () => {
          if ([this.curDeck?.track, this.nextDeck?.track].every((t) => t?.status === 'ready')) {
            this._waitOff(); this._waitOff = null;
            if (this.active && this.phase === 'loading') this._replan(now);
          }
        });
      }
      return;
    }
    const ov = this.overrides[`${cur.track.id}>${nxt.track.id}`] || {};
    const style = ov.style || this.settings.style;
    const mk = (outEffBpm, outKey) => planTransition({
      outTrack: cur.track, outWave: cur.wave, outEffBpm, outPos: cur.position, outKey,
      inTrack: nxt.track, inWave: nxt.wave,
      bars: ov.bars || this.settings.bars, style,
      maxPitch: this.settings.maxPitch, now,
      limitEnd: this.settings.songLen ? (this.entryPos || 0) + this.settings.songLen * cur.rate : Infinity,
      maxMixSec: this.settings.songLen ? this.settings.songLen * 0.45 * cur.rate : 0,
    });
    // si había un puente en marcha hacia otra canción, se parte del tempo actual
    if (this.ramp?.bridge) this.ramp = null;
    let p = mk(cur.effectiveBpm, cur.effectiveKey);
    // tempos demasiado lejos: «puente de tempo» (la saliente se acerca poco a poco, con Key lock)
    if (!now && p.style === 'echo' && style !== 'echo' && style !== 'fade') {
      const br = bridgeTempo(cur.bpm, nxt.bpm, this.settings.maxPitch);
      if (br) {
        const p2 = mk(br.target, cur.keyIndex);
        const room = p2.mixStart - cur.position;
        const bar = 240 / cur.effectiveBpm;
        if (p2.sync && p2.style !== 'echo' && room >= 12 * bar) {
          p = p2;
          p.bridge = Math.round(br.outPitch * 10) / 10;
          p.notes.push(`Tempos lejanos: la canción que sale se acerca poco a poco (${p.bridge > 0 ? '+' : ''}${p.bridge} %) antes de mezclar.`);
          this._keylock(cur, true);
          this.ramp = { fromPitch: cur.pitch, toPitch: br.outPitch, from: cur.position, len: Math.min(32 * bar, room * 0.7), bridge: true };
        }
      }
    }
    this.plan = p;
    this.phase = 'ready';
    this._prepareIncomingSeek();
    cur.marks = [{ t: p.mixStart, label: 'MEZCLA' }, { t: p.mixStart + p.mixLen, label: 'FIN' }];
    nxt.marks = [{ t: p.inPoint, label: 'ENTRADA' }];
    this.emit('change');
    this._changed();
  }

  _prepareIncomingSeek() {
    const nxt = this.nextDeck;
    if (nxt?.loaded && this.plan && !nxt.playing) nxt.seek(this.plan.inPoint);
  }

  /** Prepara la entrante y programa su arranque exacto. */
  _arm() {
    const cur = this.curDeck, nxt = this.nextDeck, p = this.plan;
    const inId = nxt.id, outId = cur.id;
    // el puente de tempo tiene que haber llegado a su destino antes de calcular el arranque
    if (this.ramp?.bridge) cur.setPitch(this.ramp.toPitch, { fromSync: true });
    this.ramp = null;
    // mesa preparada
    this._neutral(inId);
    this.R.set(`${inId}.fader`, this.R.get(`${outId}.fader`), 'autodj');
    const a0 = automation(p, 0);
    this._setC(`${inId}.eq.low`, a0.inLow);
    this._setC(`${inId}.eq.mid`, a0.inMid);
    this._setC(`${inId}.eq.high`, a0.inHigh);
    this._setC(`${inId}.filter`, a0.inFilter);
    this._setC('xfader', outId === 'A' ? -1 : 1);
    // tempo
    if (cur.sync) this.app.sync.disable(cur);
    if (p.sync) { if (!nxt.sync) this.app.sync.enable(nxt); else this.app.sync.matchTempo(nxt, cur); }
    else { if (nxt.sync) this.app.sync.disable(nxt); nxt.setPitch(0, { fromSync: true }); }
    // con cambios de tempo apreciables, Key lock para que la canción no suene más aguda o grave
    this._keylock(nxt, p.sync && Math.abs(p.pitch) > 2.5);
    nxt.seek(p.inPoint);
    // instante exacto en que la saliente llega al punto de entrada
    const ctx = this.app.engine.ctx;
    const when = ctx.currentTime + (p.inStartOut - cur.position) / cur.player.rate;
    nxt.playAt(when);
    this.mix = {
      id: uid(), armedAt: cur.position, startedAt: Date.now(), out: outId, in: inId,
      fromTrack: cur.track, toTrack: nxt.track, plan: p, echoOn: false, killed: false,
      fxTargetBefore: this.R.get('fx.target'),
    };
    this.phase = 'armed';
    this.emit('change');
  }

  _mixTick() {
    const m = this.mix, p = m.plan;
    const out = this.decks[m.out], inn = this.decks[m.in];
    const pos = out.position;
    const prog = Math.max(0, Math.min(1, (pos - p.mixStart) / p.mixLen));
    // la saliente terminó sola: cerrar la mezcla
    const outEnded = !out.playing && pos >= out.duration - 0.2;
    if (!out.playing && !outEnded) { this.abort('has pausado la canción saliente'); return; }
    if (!inn.playing && !inn.startPending && pos > p.inStartOut + 0.3) { this.abort('has pausado la canción entrante'); return; }
    this._automate(m, prog);
    if (prog >= 1 || outEnded) this._finish();
  }

  _automate(m, p) {
    const pl = m.plan;
    const outSide = m.out === 'A' ? -1 : 1, inSide = -outSide;
    const O = m.out, I = m.in;
    const a = automation(pl, p);
    this._setC('xfader', outSide + (inSide - outSide) * a.x);
    if (pl.style === 'echo') {
      if (!a.kill) {
        this._setC(`${O}.filter`, a.outFilter);
        this._setC(`${O}.eq.low`, a.outLow);
        this._setC(`${O}.eq.mid`, a.outMid);
      }
      if (a.echo && !m.echoOn) {
        m.echoOn = true;
        this.R.set('fx.target', O === 'A' ? 0 : 1, 'autodj');
        this.R.set('fx.echo.param', 1, 'autodj');
        this.R.set('fx.echo.amount', 0.6, 'autodj');
        const fx = this.app.engine.fx.effects.echo;
        if (!fx.enabled) fx.setEnabled(true);
      }
      if (a.kill && !m.killed) {
        m.killed = true;
        for (const band of ['low', 'mid', 'high']) this._setC(`${O}.eq.${band}`, -1);
        this.app.engine.fx.effects.echo.setEnabled(false); // la cola sigue sonando
      }
      return;
    }
    this._setC(`${I}.eq.low`, a.inLow);
    this._setC(`${O}.eq.low`, a.outLow);
    this._setC(`${I}.eq.mid`, a.inMid);
    this._setC(`${O}.eq.mid`, a.outMid);
    this._setC(`${I}.eq.high`, a.inHigh);
    this._setC(`${O}.eq.high`, a.outHigh);
    this._setC(`${I}.filter`, a.inFilter);
    this._setC(`${O}.filter`, a.outFilter);
  }

  _finish() {
    const m = this.mix;
    const out = this.decks[m.out], inn = this.decks[m.in];
    out.pause();
    this._neutral(m.out);
    this._neutral(m.in);
    this._setC('xfader', m.in === 'A' ? -1 : 1);
    if (m.plan.style === 'echo') {
      this.app.engine.fx.effects.echo.setEnabled(false);
      this.R.set('fx.target', m.fxTargetBefore, 'autodj');
    }
    const pitch = inn.pitch;
    if (inn.sync) this.app.sync.disable(inn);
    if (out.sync) this.app.sync.disable(out);
    inn.setSyncNudge(0);
    this._record(m, 'hecha');
    out.marks = [];
    inn.marks = [];
    this.cur = m.in;
    if (this.nextPos >= 0) this.pos = this.nextPos;
    this.nextPos = -1;
    this.entryPos = m.plan.inPoint;
    this.mix = null;
    this.plan = null;
    this.phase = 'idle';
    this.played.push(inn.track.id);
    if (this.settings.tempoReturn && Math.abs(pitch) > 0.05 && inn.bpm) {
      this.ramp = { fromPitch: pitch, toPitch: 0, from: inn.position, len: 32 * 240 / inn.bpm };
    }
    this.emit('transition', this.log[this.log.length - 1]);
    this._changed();
  }

  abort(reason) {
    if (this.phase !== 'mixing' && this.phase !== 'armed') return;
    const m = this.mix;
    if (this.phase === 'armed') this.decks[m.in].pause();
    if (m?.plan.style === 'echo') this.app.engine.fx.effects.echo.setEnabled(false);
    if (m && this.phase === 'mixing') this._record(m, `interrumpida: ${reason}`);
    this.mix = null;
    this.stop(`${reason}; la mezcla queda en tus manos`);
  }

  _record(m, status) {
    const p = m.plan;
    const tr = (t) => ({ id: t.id, title: t.title || t.fileName, artist: t.artist || '', bpm: t.bpm, key: t.keyIndex });
    this.log.push({
      id: m.id,
      at: Date.now(),
      from: tr(m.fromTrack),
      to: tr(m.toTrack),
      style: p.style,
      styleLabel: STYLE_SHORT[p.style],
      bars: p.bars,
      seconds: Math.round(p.mixLen / this.decks[m.out].rate),
      outAt: p.mixStart,
      inAt: p.inPoint,
      tempoBpm: Math.round(this.decks[m.out].effectiveBpm * 100) / 100,
      pitch: p.sync ? Math.round(this.decks[m.in].pitch * 100) / 100 : 0,
      compatible: p.compatible,
      outKey: p.outKeyLabel,
      inKey: p.inKeyLabel,
      notes: p.notes,
      status,
    });
  }

  clearLog() { this.log = []; this._changed(); }

  // ---------- Utilidades ----------
  /** Key lock puesto por el Auto DJ (solo quita el que puso él). */
  _keylock(d, on) {
    this.klBy ||= new Set();
    if (on && !d.keylock) { d.setKeylock(true); this.klBy.add(d.id); }
    else if (!on && this.klBy.has(d.id)) { if (d.keylock) d.setKeylock(false); this.klBy.delete(d.id); }
  }
  _other(d) { return d.id === 'A' ? this.decks.B : this.decks.A; }
  _setC(id, v) { if (Math.abs((this.R.get(id) ?? 0) - v) > 0.003) this.R.set(id, v, 'autodj'); }
  _neutral(id) {
    for (const b of ['high', 'mid', 'low']) this._setC(`${id}.eq.${b}`, 0);
    this._setC(`${id}.filter`, 0);
  }

  _onControl(id, source) {
    if (source === 'autodj' || source === 'init' || source === 'restore' || source === 'reflect') return;
    if (!this.active) return;
    if (this.phase === 'mixing' && /^(xfader|[AB]\.(eq\.(low|mid|high)|filter|fader|tempo))$/.test(id)) {
      this.abort('has tomado el control manual');
    } else if (this.ramp && id === `${this.cur}.tempo`) {
      this.ramp = null;
    }
  }

  /** Texto de la lista de transiciones (para copiar/descargar). */
  exportText() {
    const lines = ['MAREA · Sesión Auto DJ', ''];
    this.log.forEach((e, i) => {
      lines.push(`${i + 1}. ${new Date(e.at).toLocaleTimeString()}  ${e.from.artist ? e.from.artist + ' – ' : ''}${e.from.title}  →  ${e.to.artist ? e.to.artist + ' – ' : ''}${e.to.title}`);
      lines.push(`   ${e.styleLabel}${e.bars ? ` · ${e.bars} compases` : ''} · ${e.tempoBpm} BPM${e.pitch ? ` (entrante ${e.pitch > 0 ? '+' : ''}${e.pitch}%)` : ''} · ${e.outKey} → ${e.inKey}${e.compatible === true ? ' ✓' : e.compatible === false ? ' ⚠' : ''} · ${e.status}`);
    });
    return lines.join('\n');
  }
  exportCsv() {
    const q = (s) => `"${String(s ?? '').replace(/"/g, '""')}"`;
    const rows = [['n', 'hora', 'desde', 'hacia', 'estilo', 'compases', 'bpm', 'pitch_entrante_%', 'tono_desde', 'tono_hacia', 'compatible', 'salida_s', 'entrada_s', 'estado']];
    this.log.forEach((e, i) => rows.push([i + 1, new Date(e.at).toLocaleString(), `${e.from.artist} - ${e.from.title}`, `${e.to.artist} - ${e.to.title}`, e.styleLabel, e.bars, e.tempoBpm, e.pitch, e.outKey, e.inKey, e.compatible, e.outAt.toFixed(2), e.inAt.toFixed(2), e.status]));
    return rows.map((r) => r.map(q).join(',')).join('\n');
  }
}

export const keyLabel = (k) => (k >= 0 ? `${keyName(k)} · ${wheelCode(k)}` : '—');
