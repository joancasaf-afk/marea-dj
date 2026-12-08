/*
 * Sesiones DJ: eliges canciones → la app las ordena, planifica cada transición,
 * te enseña la nota de cada mezcla y te deja ajustarla, pincharla en directo
 * o exportarla como una sola mezcla continua.
 */
import { el, fmtTime, keyName, wheelCode, uid } from '../core/utils.js';
import { STYLES, STYLE_SHORT } from '../autodj/planner.js';
import { smartOrder, buildSet, timeline, renderMix } from '../autodj/setbuilder.js';
import { confirmDialog } from './overlay.js';

const DEFAULT_OPTS = { order: 'smart', songLen: 90, bars: 16, style: 'auto', tempoReturn: true };

export class DJSetView {
  constructor(app) {
    this.app = app;
    this.sets = [];
    this.cur = null;
    this.waves = {};
    this.built = null;
    this.exporting = false;
    this.lastMix = null;
    this.el = el('div', { class: 'djs', hidden: true });
    app.library.on('analyzed', (t) => { if (this.cur?.trackIds.includes(t.id)) this.refresh(); });
    app.library.on('change', () => { if (!this.el.hidden) this.refresh(); });
  }

  async load() {
    const s = await this.app.db.getKV('djsets');
    this.sets = s?.sets || [];
    this.cur = this.sets.find((x) => x.id === s?.currentId) || this.sets[this.sets.length - 1] || null;
  }
  save() {
    clearTimeout(this._t);
    this._t = setTimeout(() => this.app.db.setKV('djsets', { sets: this.sets, currentId: this.cur?.id }).catch(console.error), 300);
  }

  /** Nueva sesión a partir de las canciones marcadas en la biblioteca. */
  create(ids, opts = {}, name = null) {
    const n = this.sets.length + 1;
    const set = { id: uid(), name: name || `Sesión DJ ${n}`, trackIds: ids.slice(), opts: { ...DEFAULT_OPTS, ...opts }, overrides: {}, createdAt: Date.now() };
    if (set.opts.order === 'smart') set.trackIds = this._ordered(set.trackIds);
    this.sets.push(set);
    this.cur = set;
    this.save();
    this.refresh();
    return set;
  }

  _ordered(ids) {
    const lib = this.app.library;
    const ready = ids.map((id) => lib.get(id)).filter((t) => t && t.status === 'ready');
    const pending = ids.filter((id) => lib.get(id)?.status !== 'ready');
    return [...smartOrder(ready).map((t) => t.id), ...pending];
  }

  edit(fn) {
    fn(this.cur);
    this.save();
    this.refresh();
  }

  async refresh() {
    if (this.el.hidden) return;
    const token = (this._tok = (this._tok || 0) + 1);
    const set = this.cur;
    const lib = this.app.library;
    this.built = null;
    if (set) {
      set.trackIds = set.trackIds.filter((id) => lib.get(id));
      const tracks = set.trackIds.map((id) => lib.get(id));
      const ready = tracks.every((t) => t.status === 'ready');
      if (ready && tracks.length) {
        for (const t of tracks) if (!this.waves[t.id]) this.waves[t.id] = await lib.getWaveform(t.id);
        if (token !== this._tok) return;
        this.built = buildSet(tracks, this.waves, { ...set.opts, overrides: set.overrides });
        this.built.opts = set.opts;
        try { this.built.T = timeline(this.built, this.waves); } catch (e) { console.warn(e); }
      }
    }
    this.render();
  }

  render() {
    const app = this.app, set = this.cur, lib = app.library;
    this.el.innerHTML = '';
    // ---- cabecera ----
    const setSel = el('select', { class: 'sel', 'aria-label': 'Sesiones guardadas' },
      ...this.sets.map((s) => el('option', { value: s.id, text: s.name, selected: s === set ? true : null })));
    setSel.addEventListener('change', () => { this.cur = this.sets.find((s) => s.id === setSel.value); this.save(); this.refresh(); });
    const head = el('div', { class: 'djs-head' }, el('b', { class: 'djs-title', text: '🎧 Sesión DJ' }), app.helpBtn?.('sesiones'));
    if (this.sets.length) head.append(setSel);
    if (set) {
      const name = el('input', { class: 'inp', value: set.name, maxlength: 60, 'aria-label': 'Nombre de la sesión' });
      name.addEventListener('change', () => this.edit((s) => { s.name = name.value.trim() || 'Sesión DJ'; }));
      name.addEventListener('keydown', (e) => e.stopPropagation());
      head.append(name, el('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Borrar sesión', 'data-tip': 'Borrar esta sesión (las canciones no se tocan)', onclick: async () => {
        if (await confirmDialog({ title: 'Borrar sesión', message: `¿Borrar «${set.name}»? Las canciones siguen en tu biblioteca.`, confirm: 'Borrar' })) {
          this.sets = this.sets.filter((s) => s !== set); this.cur = this.sets[this.sets.length - 1] || null; this.save(); this.refresh();
        }
      } }, '🗑'));
    }
    this.el.append(head);

    if (!set) {
      this.el.append(el('div', { class: 'djs-empty' },
        el('p', {}, el('b', { text: 'Crea tu sesión en 3 pasos:' })),
        el('ol', {},
          el('li', { text: 'Ve a «Colección» y marca con ☐ las canciones que quieras (añade las tuyas con «+ Añadir archivos»).' }),
          el('li', { text: 'Pulsa «🎧 Crear sesión DJ».' }),
          el('li', { text: 'La app ordena las canciones para que encajen, prepara cada transición y te dice qué tal quedará. Luego la pinchas en directo o la exportas como una mezcla continua.' })),
        el('button', { class: 'btn btn-primary', type: 'button', onclick: () => app.libraryView.selectList('all') }, 'Ir a la colección')));
      return;
    }

    // ---- opciones ----
    const opt = (key, label, options, tip) => {
      const s = el('select', { class: 'sel sel-sm' }, ...options.map(([v, t]) => el('option', { value: v, text: t })));
      s.value = String(set.opts[key]);
      s.addEventListener('change', () => this.edit((x) => {
        x.opts[key] = ['songLen', 'bars'].includes(key) ? Number(s.value) : s.value;
        if (key === 'order' && s.value === 'smart') x.trackIds = this._ordered(x.trackIds);
      }));
      return el('label', { class: 'adj-opt', 'data-tip': tip }, label, s);
    };
    this.el.append(el('div', { class: 'adj-opts djs-opts' },
      opt('order', 'Orden', [['smart', 'Inteligente (mejores mezclas)'], ['manual', 'El mío']], 'Inteligente: reordena para que cada canción encaje en tempo y tono con la siguiente. La primera se mantiene.'),
      opt('songLen', 'Cada canción', [['45', '45 s'], ['60', '1 min'], ['90', '1:30'], ['120', '2 min'], ['180', '3 min'], ['0', 'Entera']], 'Cuánto suena cada canción antes de mezclar la siguiente'),
      opt('bars', 'Mezcla', [['8', '8 compases'], ['16', '16 compases'], ['32', '32 compases']], 'Duración de cada transición cuando las canciones encajan'),
      opt('style', 'Estilo', Object.entries(STYLES), 'Automático elige la mejor técnica para cada par de canciones'),
      el('label', { class: 'chk', 'data-tip': 'Tras cada mezcla, la canción nueva vuelve poco a poco a su tempo original' },
        el('input', { type: 'checkbox', checked: set.opts.tempoReturn ? true : null, onchange: (e) => this.edit((x) => { x.opts.tempoReturn = e.target.checked; }) }), 'Volver al tempo original')));

    // ---- resumen y acciones ----
    const b = this.built;
    const stars = b ? b.items.filter((i) => i.quality).map((i) => i.quality.stars) : [];
    const avg = stars.length ? stars.reduce((x, y) => x + y, 0) / stars.length : 0;
    const dur = b?.T ? b.T[b.T.length - 1].stop : 0;
    const pending = set.trackIds.filter((id) => lib.get(id)?.status !== 'ready').length;
    this.exportBtn = el('button', { class: 'btn btn-export', type: 'button', disabled: !b || this.exporting ? true : null, 'data-tip': 'Crea un único archivo de audio con toda la sesión mezclada, transición a transición. Se añade a tu biblioteca y puedes descargarlo.', onclick: () => this.exportMix() }, this.exporting ? 'Exportando…' : '⇪ Exportar mezcla continua');
    this.el.append(el('div', { class: 'djs-summary' },
      el('span', { text: `${set.trackIds.length} canciones${dur ? ` · ${fmtTime(dur)} de sesión` : ''}${stars.length ? ` · nota media de las transiciones ${avg.toFixed(1)} ★` : ''}${pending ? ` · analizando ${pending}…` : ''}` }),
      el('div', { class: 'djs-actions' },
        el('button', { class: 'btn btn-auto', type: 'button', disabled: !b ? true : null, 'data-tip': 'El Auto DJ pincha la sesión tal como está planificada, en directo por la salida master', onclick: () => { app.autodj.playSet(set); app.notify('Sesión en marcha. Puedes seguirla en la vista Auto DJ.', 'info', 3500); } }, '▶ Pinchar sesión'),
        this.exportBtn,
        this.lastMix ? el('button', { class: 'btn', type: 'button', onclick: () => this.download() }, '⇩ Descargar WAV') : null,
        b ? el('button', { class: 'btn btn-xs', type: 'button', 'data-tip': 'Descarga un .txt con el orden de las canciones y el minuto en que entra cada una', onclick: () => this.downloadTracklist() }, '⇩ Lista (.txt)') : null,
        el('button', { class: 'btn btn-xs', type: 'button', 'data-tip': 'Añade a la sesión las canciones marcadas en la colección', onclick: () => {
          const ids = [...app.libraryView.checked].filter((id) => !set.trackIds.includes(id));
          if (!ids.length) { app.notify('Marca canciones en la Colección con ☐ para añadirlas.', 'info'); return; }
          this.edit((x) => { x.trackIds.push(...ids); if (x.opts.order === 'smart') x.trackIds = this._ordered(x.trackIds); });
        } }, '+ Añadir marcadas'))));

    // ---- lista con transiciones ----
    const list = el('ol', { class: 'djs-list' });
    set.trackIds.forEach((id, i) => {
      const t = lib.get(id);
      if (!t) return;
      const it = b?.items[i];
      const T = b?.T?.[i];
      const meta = t.status === 'ready'
        ? `${t.bpm ? t.bpm.toFixed(1) + ' BPM' : 'sin BPM'} · ${t.keyIndex >= 0 ? `${keyName(t.keyIndex)} (${wheelCode(t.keyIndex)})` : '—'}${T ? ` · suena ${fmtTime(Math.max(0, (T.M ?? T.stop) - T.start))} desde el ${fmtTime(it.entry)}` : ''}`
        : 'analizando…';
      const mv = (d) => this.edit((x) => { const j = i + d; if (j < 0 || j >= x.trackIds.length) return; [x.trackIds[i], x.trackIds[j]] = [x.trackIds[j], x.trackIds[i]]; x.opts.order = 'manual'; });
      list.append(el('li', { class: 'djs-song' },
        el('span', { class: 'adj-n', text: String(i + 1) }),
        el('div', { class: 'adj-q-main' }, el('div', { class: 'adj-q-title', text: t.title || t.fileName }), el('div', { class: 'adj-q-meta', text: `${t.artist ? t.artist + ' · ' : ''}${meta}` })),
        el('button', { class: 'icon-btn sm', type: 'button', 'aria-label': 'Subir', onclick: () => mv(-1) }, '▲'),
        el('button', { class: 'icon-btn sm', type: 'button', 'aria-label': 'Bajar', onclick: () => mv(1) }, '▼'),
        el('button', { class: 'icon-btn sm', type: 'button', 'aria-label': 'Quitar de la sesión', onclick: () => this.edit((x) => { x.trackIds.splice(i, 1); }) }, '×')));
      if (it?.plan && i < set.trackIds.length - 1) {
        const p = it.plan, q = it.quality;
        const key = `${id}>${set.trackIds[i + 1]}`;
        const ov = set.overrides[key] || {};
        const st = el('select', { class: 'sel sel-sm', 'aria-label': 'Estilo de esta transición' }, el('option', { value: '', text: 'Estilo: el de la sesión' }), ...Object.entries(STYLES).filter(([k]) => k !== 'auto').map(([k, v]) => el('option', { value: k, text: v })));
        st.value = ov.style || '';
        st.addEventListener('change', () => this.edit((x) => { x.overrides[key] = { ...(x.overrides[key] || {}), style: st.value || undefined }; }));
        const bs = el('select', { class: 'sel sel-sm', 'aria-label': 'Compases de esta transición' }, el('option', { value: '', text: 'Compases: auto' }), ...[4, 8, 16, 32].map((n) => el('option', { value: n, text: `${n} compases` })));
        bs.value = ov.bars ? String(ov.bars) : '';
        bs.addEventListener('change', () => this.edit((x) => { x.overrides[key] = { ...(x.overrides[key] || {}), bars: Number(bs.value) || undefined }; }));
        const pitch = p.sync && Math.abs(p.pitch) > 0.05 ? ` · la siguiente al ${p.pitch > 0 ? '+' : ''}${p.pitch.toFixed(1)} %` : '';
        list.append(el('li', { class: 'djs-trans' + (q.stars <= 2 ? ' weak' : '') },
          el('div', { class: 'djs-stars', 'aria-label': `${q.stars} de 5`, text: '★'.repeat(q.stars) + '☆'.repeat(5 - q.stars) }),
          el('div', { class: 'adj-e-main' },
            el('div', { class: 'djs-trans-title', text: `${STYLE_SHORT[p.style]}${p.bars ? ` · ${p.bars} compases` : ''}${T?.M != null ? ` · empieza en el ${fmtTime(T.M)} de la sesión` : ''}` }),
            el('div', { class: 'adj-e-meta', text: `${q.why.join(' · ')}${pitch} · ${p.outKeyLabel} → ${p.inKeyLabel}` }),
            ...p.notes.map((n) => el('div', { class: 'adj-note', text: n }))),
          el('div', { class: 'djs-ov' }, st, bs)));
      }
    });
    this.el.append(list);
    if (this.exportProg) this.el.append(this.exportProg);
  }

  /** Espera a que todas las canciones estén analizadas y la sesión planificada. */
  async whenBuilt(timeoutMs = 600000) {
    const t0 = performance.now();
    while (performance.now() - t0 < timeoutMs) {
      const set = this.cur;
      if (!set) return false;
      const lib = this.app.library;
      if (set.trackIds.every((id) => lib.get(id)?.status === 'ready' || lib.get(id)?.status === 'error')) {
        set.trackIds = set.trackIds.filter((id) => lib.get(id)?.status === 'ready');
        if (set.trackIds.length < 2) return false;
        await this.refresh();
        if (this.built) return true;
      }
      await new Promise((r) => setTimeout(r, 700));
    }
    return false;
  }

  /** Lista de canciones con la hora a la que entra cada una en la mezcla. */
  tracklistText() {
    const b = this.built, set = this.cur;
    if (!b || !set) return '';
    const lines = [`${set.name} — mezcla continua (MAREA)`, ''];
    b.items.forEach((it, i) => {
      const t = it.track;
      const at = b.T?.[i]?.start ?? 0;
      lines.push(`${fmtTime(at)}  ${i + 1}. ${t.artist ? t.artist + ' – ' : ''}${t.title}${t.bpm ? `  (${t.bpm.toFixed(0)} BPM, ${wheelCode(t.keyIndex)})` : ''}`);
    });
    return lines.join('\n');
  }

  downloadTracklist() {
    const txt = this.tracklistText();
    if (!txt) return;
    const safe = (this.cur?.name || 'sesion').replace(/[\\/:*?"<>|]/g, '').trim();
    this._save(new File([txt], `${safe} (lista).txt`, { type: 'text/plain' }));
  }

  _save(file) {
    try {
      const url = URL.createObjectURL(file);
      const a = el('a', { href: url, download: file.name });
      document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
    } catch { this.app.notify('El navegador no permite descargar aquí. Prueba desde la versión de GitHub o local.', 'warn'); }
  }

  async exportMix({ autoDownload = false } = {}) {
    if (!this.built || this.exporting) return;
    const app = this.app, set = this.cur;
    this.exporting = true;
    this.exportProg = el('div', { class: 'adj-prog djs-prog' }, el('div', { class: 'adj-prog-fill' }));
    this.render();
    try {
      const { blob, seconds } = await renderMix(this.built, this.waves, async (id) => {
        const f = await app.library.getBlob(id);
        return app.engine.decode(await f.arrayBuffer());
      }, { onProgress: (p) => { const f = this.exportProg?.firstChild; if (f) f.style.width = `${Math.round(p * 100)}%`; if (this.exportBtn) this.exportBtn.textContent = `Exportando… ${Math.round(p * 100)} %`; } });
      const safe = set.name.replace(/[\\/:*?"<>|]/g, '').trim() || 'sesion';
      const file = new File([blob], `${safe} (mezcla).wav`, { type: 'audio/wav' });
      file.titleHint = `${set.name} (mezcla continua)`;
      file.artistHint = 'MAREA Sesión DJ';
      this.lastMix = file;
      const { added } = await app.importFiles([file]);
      app.notify(`Mezcla exportada: ${fmtTime(seconds)} con ${set.trackIds.length - 1} transiciones. ${added.length ? 'Ya está en tu biblioteca.' : ''}${autoDownload ? ' Descargando…' : ''}`, 'info', 6000);
      if (autoDownload) { this.download(); setTimeout(() => this.downloadTracklist(), 800); }
    } catch (e) {
      console.error(e);
      app.notify('No se pudo exportar la mezcla: ' + (e.message || e), 'error');
    } finally {
      this.exporting = false;
      this.exportProg = null;
      this.render();
    }
  }

  download() {
    if (this.lastMix) this._save(this.lastMix);
  }
}
