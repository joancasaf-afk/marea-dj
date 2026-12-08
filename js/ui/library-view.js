/*
 * Biblioteca: colección, listas de reproducción, búsqueda, orden y carga en decks.
 */
import { el, fmtTime, keyName, wheelCode, keysCompatible, escapeHtml } from '../core/utils.js';
import { confirmDialog } from './overlay.js';
import { AutoDJView } from './autodj-view.js';
import { DJSetView } from './djset-view.js';
import { PlayHistory } from './history-view.js';
import { compatScore } from '../autodj/planner.js';

const starsOf = (v) => { const n = Math.round(v); return el('span', { class: 'match-stars', text: '★'.repeat(n) + '☆'.repeat(5 - n) }); };

const COLS = [
  { key: 'title', label: 'Título' },
  { key: 'artist', label: 'Artista' },
  { key: 'bpm', label: 'BPM', num: true },
  { key: 'key', label: 'Tono' },
  { key: 'duration', label: 'Duración', num: true },
  { key: 'match', label: 'Encaje', num: true },
  { key: 'addedAt', label: 'Añadida', num: true },
];

export class LibraryView {
  constructor(app) {
    this.app = app;
    const lib = app.library;
    this.lib = lib;
    this.sort = app.settings.ui.sort || { key: 'addedAt', dir: -1 };
    this.listId = app.settings.ui.list || 'all';
    this.query = '';
    this.selectedId = null;
    this.checked = new Set(); // canciones marcadas para una sesión DJ

    // --- Barra lateral ---
    this.collectionItem = el('button', { class: 'side-item', type: 'button', onclick: () => this.selectList('all') });
    this.histItem = el('button', { class: 'side-item', type: 'button', onclick: () => this.selectList('history'), 'data-tip': 'Las canciones que has pinchado, con hora' });
    this.setItem = el('button', { class: 'side-item side-auto', type: 'button', onclick: () => this.selectList('djset'), 'data-tip': 'Elige canciones y la app te arma una sesión de DJ con las mejores transiciones' });
    this.autoItem = el('button', { class: 'side-item side-auto', type: 'button', onclick: () => this.selectList('autodj'), 'data-tip': 'El Auto DJ pincha tu cola y mezcla cada canción con la siguiente, y anota cada transición.' });
    this.plList = el('div', { class: 'pl-list' });
    this.newPlInput = el('input', { class: 'inp', type: 'text', placeholder: 'Nombre de la lista', maxlength: 60, 'aria-label': 'Nombre de la nueva lista' });
    const createPl = async () => {
      const name = this.newPlInput.value.trim();
      if (!name) { this.newPlInput.focus(); return; }
      const p = await lib.createPlaylist(name);
      this.newPlInput.value = '';
      this.selectList(p.id);
    };
    this.newPlInput.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') createPl(); });
    this.storageEl = el('div', { class: 'storage', 'data-tip': 'Espacio usado por la biblioteca en este navegador. Tus archivos no se suben a ningún servidor.' });
    const side = el('aside', { class: 'lib-side' },
      el('div', { class: 'sec-title', text: 'Biblioteca' }),
      this.collectionItem,
      this.setItem,
      this.histItem,
      this.autoItem,
      el('div', { class: 'sec-title', text: 'Listas' }),
      this.plList,
      el('div', { class: 'new-pl' }, this.newPlInput, el('button', { class: 'btn btn-xs', type: 'button', onclick: createPl, 'data-tip': 'Crear una lista de reproducción' }, '+ Lista')),
      this.storageEl);

    // --- Barra de herramientas ---
    this.search = el('input', { class: 'inp search', type: 'search', placeholder: 'Buscar título, artista, BPM o tono…', 'aria-label': 'Buscar en la biblioteca' });
    this.search.addEventListener('input', () => { this.query = this.search.value.trim().toLowerCase(); this.renderRows(); });
    this.search.addEventListener('keydown', (e) => e.stopPropagation());
    this.dirInput = el('input', { type: 'file', multiple: true, webkitdirectory: true, hidden: true });
    this.dirInput.addEventListener('change', () => {
      const files = [...this.dirInput.files].filter((f) => /\.(mp3|wav|wave|ogg|oga|opus|flac|m4a|aac|aif|aiff|webm)$/i.test(f.name));
      this.dirInput.value = '';
      if (!files.length) { app.notify('En esa carpeta no hay archivos de audio.', 'warn'); return; }
      app.importFiles(files);
    });
    this.fileInput = el('input', { type: 'file', multiple: true, accept: 'audio/*,.mp3,.wav,.ogg,.oga,.opus,.flac,.m4a,.aac,.aif,.aiff,.webm', hidden: true });
    this.fileInput.addEventListener('change', () => { app.importFiles([...this.fileInput.files]); this.fileInput.value = ''; });
    this.status = el('span', { class: 'lib-status' });
    this.compatToggle = el('label', { class: 'chk', 'data-tip': 'Resalta las pistas con BPM cercano (±6 %) y tono compatible con el deck que suena.' },
      el('input', { type: 'checkbox', checked: app.settings.highlightCompatible ? true : null, onchange: (e) => { app.setSetting('highlightCompatible', e.target.checked); this.renderRows(); } }),
      'Resaltar compatibles');
    this.makeSetBtn = el('button', { class: 'btn btn-auto', type: 'button', hidden: true, onclick: () => this.createSet(), 'data-tip': 'Ordena las canciones marcadas y prepara todas las transiciones' });
    this.clearChecks = el('button', { class: 'btn btn-xs', type: 'button', hidden: true, onclick: () => { this.checked.clear(); this.renderRows(); this.renderChecks(); } }, 'Desmarcar');
    this.demoBtn = el('button', { class: 'btn', type: 'button', onclick: () => app.addDemoTracks(), 'data-tip': 'Genera dos pistas de práctica originales (sin copyright) directamente en tu navegador.' }, '✦ Pistas demo');
    const toolbar = el('div', { class: 'lib-toolbar' },
      this.search,
      el('button', { class: 'btn btn-primary', type: 'button', onclick: () => this.fileInput.click(), 'data-tip': 'Añadir archivos de audio desde tu ordenador (también puedes arrastrarlos aquí)' }, '+ Añadir archivos'),
      el('button', { class: 'btn', type: 'button', onclick: () => this.dirInput.click(), 'data-tip': 'Añade de golpe todas las canciones de una carpeta (y sus subcarpetas)' }, '📁 Añadir carpeta'), this.dirInput,
      app.helpBtn?.('biblioteca'), this.fileInput, this.makeSetBtn, this.clearChecks, this.demoBtn, this.compatToggle, this.status);

    // --- Tabla ---
    this.thead = el('thead');
    this.tbody = el('tbody');
    this.empty = el('div', { class: 'lib-empty' });
    this.tableWrap = el('div', { class: 'lib-table-wrap' }, el('table', { class: 'lib-table' }, this.thead, this.tbody), this.empty);
    this.listTitle = el('div', { class: 'list-title' });
    this.autoView = new AutoDJView(app);
    this.setView = new DJSetView(app);
    this.history = new PlayHistory(app);
    this.toolbar = toolbar;
    this.el = el('section', { class: 'library', 'aria-label': 'Biblioteca musical' },
      side, el('div', { class: 'lib-main' }, toolbar, this.listTitle, this.tableWrap, this.autoView.el, this.setView.el, this.history.el));
    app.autodj.on('change', () => this.renderSide());

    // soltar archivos del sistema
    this.el.addEventListener('dragover', (e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); this.el.classList.add('drop'); } });
    this.el.addEventListener('dragleave', (e) => { if (!this.el.contains(e.relatedTarget)) this.el.classList.remove('drop'); });
    this.el.addEventListener('drop', (e) => {
      this.el.classList.remove('drop');
      if (e.dataTransfer.files?.length) { e.preventDefault(); app.importFiles([...e.dataTransfer.files]); }
    });

    this.renderHead();
    lib.on('change', () => { this.renderSide(); this.renderRows(); });
    lib.on('playlists', () => { this.renderSide(); this.renderRows(); });
    lib.on('track', (t) => this.updateRow(t));
    lib.on('busy', (n) => { this.status.textContent = n > 0 ? `Analizando ${n} pista${n > 1 ? 's' : ''}…` : ''; });
    for (const d of Object.values(app.decks)) d.on('play', () => this.renderRows());
    this.renderSide();
    this.renderRows();
    setInterval(() => this.renderStorage(), 15000);
    this.renderStorage();
  }

  async renderStorage() {
    const est = await this.lib.storageEstimate();
    if (!est) { this.storageEl.textContent = ''; return; }
    const mb = (b) => (b / 1048576).toFixed(0);
    this.storageEl.textContent = `Almacenamiento: ${mb(est.usage)} MB de ${mb(est.quota)} MB`;
  }

  selectList(id) {
    this.listId = id;
    this.app.settings.ui.list = id;
    this.app.saveSettings();
    this.renderSide();
    this.renderRows();
  }

  renderSide() {
    const lib = this.lib;
    const isSet = this.listId === 'djset';
    const isHist = this.listId === 'history';
    const auto = this.listId === 'autodj' || isSet || isHist;
    this.histItem.textContent = `🕘 Historial (${this.history.entries.length})`;
    this.histItem.classList.toggle('active', isHist);
    const hHidden = this.history.el.hidden;
    this.history.el.hidden = !isHist;
    if (isHist && hHidden) this.history.render();
    const a = this.app.autodj;
    this.setItem.textContent = `🎧 Sesiones DJ (${this.setView.sets.length})`;
    this.setItem.classList.toggle('active', isSet);
    const wasHidden = this.setView.el.hidden;
    this.setView.el.hidden = !isSet;
    if (isSet && wasHidden) this.setView.refresh();
    this.autoItem.textContent = `🎛 Auto DJ${a.active ? ' · en marcha' : ''} (${a.queue.length} en la playlist)`;
    this.autoItem.classList.toggle('active', this.listId === 'autodj');
    this.autoItem.classList.toggle('running', a.active);
    this.autoView.el.hidden = this.listId !== 'autodj';
    this.toolbar.hidden = auto;
    this.listTitle.hidden = auto;
    this.tableWrap.hidden = auto;
    this.collectionItem.textContent = `♪ Colección (${lib.tracks.size})`;
    this.collectionItem.classList.toggle('active', this.listId === 'all');
    this.plList.innerHTML = '';
    if (!['all', 'autodj', 'djset', 'history'].includes(this.listId) && !lib.playlists.has(this.listId)) this.listId = 'all';
    for (const p of [...lib.playlists.values()].sort((a, b) => a.createdAt - b.createdAt)) {
      const name = el('span', { class: 'pl-name', text: `${p.name} (${p.trackIds.length})` });
      const item = el('div', { class: 'side-item pl' + (this.listId === p.id ? ' active' : ''), tabindex: 0, role: 'button', 'data-tip': 'Clic: abrir · Doble clic: renombrar · Arrastra pistas aquí para añadirlas' },
        name,
        el('button', { class: 'icon-btn sm', type: 'button', 'aria-label': `Borrar lista ${p.name}`, 'data-tip': 'Borrar esta lista (las pistas siguen en la colección)', onclick: async (e) => {
          e.stopPropagation();
          const ok = await confirmDialog({ title: 'Borrar lista', message: `¿Borrar la lista «${p.name}»? Las pistas no se eliminan de la colección.`, confirm: 'Borrar lista' });
          if (ok) await lib.deletePlaylist(p.id);
        } }, '×'));
      item.addEventListener('click', () => this.selectList(p.id));
      item.addEventListener('keydown', (e) => { if (e.key === 'Enter') this.selectList(p.id); });
      item.addEventListener('dblclick', () => {
        const inp = el('input', { class: 'inp', value: p.name, maxlength: 60 });
        name.replaceWith(inp);
        inp.focus(); inp.select();
        const done = (save) => { if (save && inp.value.trim()) lib.renamePlaylist(p.id, inp.value.trim()); else this.renderSide(); };
        inp.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') done(true); if (e.key === 'Escape') done(false); });
        inp.addEventListener('blur', () => done(true));
      });
      item.addEventListener('dragover', (e) => { if (e.dataTransfer.types.includes('text/x-marea-track')) { e.preventDefault(); item.classList.add('drop'); } });
      item.addEventListener('dragleave', () => item.classList.remove('drop'));
      item.addEventListener('drop', async (e) => {
        item.classList.remove('drop');
        const tid = e.dataTransfer.getData('text/x-marea-track');
        if (tid) { e.preventDefault(); const ok = await lib.addToPlaylist(p.id, tid); this.app.notify(ok ? `Añadida a «${p.name}».` : 'La pista ya estaba en esa lista.', 'info', 2000); }
      });
      this.plList.append(item);
    }
    const cur = lib.playlists.get(this.listId);
    this.listTitle.textContent = cur ? `Lista: ${cur.name}` : 'Colección completa';
  }

  renderHead() {
    const all = el('input', { type: 'checkbox', 'aria-label': 'Marcar todas las visibles', 'data-tip': 'Marcar todas las canciones visibles' });
    all.addEventListener('change', () => { for (const t of this._rows()) { if (all.checked) this.checked.add(t.id); else this.checked.delete(t.id); } this.renderRows(); this.renderChecks(); });
    const tr = el('tr', {}, el('th', { class: 'c-chk' }, all), el('th', { class: 'c-load', text: 'Cargar' }));
    for (const c of COLS) {
      const th = el('th', { class: `c-${c.key} sortable`, 'aria-sort': this.sort.key === c.key ? (this.sort.dir > 0 ? 'ascending' : 'descending') : 'none', tabindex: 0 },
        c.label, this.sort.key === c.key ? (this.sort.dir > 0 ? ' ▲' : ' ▼') : '');
      const go = () => {
        if (this.sort.key === c.key) this.sort.dir *= -1; else this.sort = { key: c.key, dir: c.num && c.key !== 'addedAt' ? 1 : c.key === 'addedAt' ? -1 : 1 };
        this.app.settings.ui.sort = this.sort;
        this.app.saveSettings();
        this.renderHead();
        this.renderRows();
      };
      th.addEventListener('click', go);
      th.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
      tr.append(th);
    }
    tr.append(el('th', { class: 'c-act', text: '' }));
    this.thead.innerHTML = '';
    this.thead.append(tr);
  }

  /** 0-5: encaje de una pista con la que suena (tempo cercano y tono compatible) */
  _match(t, ref) {
    if (!ref?.track || t.status !== 'ready' || ref.track.id === t.id) return -1;
    return Math.max(0, Math.min(5, compatScore(ref.track, ref.effectiveBpm, ref.effectiveKey, t) / 16 * 5));
  }

  visibleIds() { return this._rows().map((t) => t.id); }

  renderChecks() {
    const n = this.checked.size;
    this.makeSetBtn.hidden = n < 2;
    this.clearChecks.hidden = n < 1;
    this.makeSetBtn.textContent = `🎧 Crear sesión DJ (${n})`;
  }

  createSet() {
    // respeta el orden en que aparecen en la tabla; la primera marcada abre la sesión
    const ids = this._rows().map((t) => t.id).filter((id) => this.checked.has(id));
    for (const id of this.checked) if (!ids.includes(id)) ids.push(id);
    if (ids.length < 2) { this.app.notify('Marca al menos dos canciones.', 'info'); return; }
    this.setView.create(ids);
    this.checked.clear();
    this.selectList('djset');
    this.renderChecks();
    this.el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  _rows() {
    const lib = this.lib;
    let list;
    const pl = lib.playlists.get(this.listId);
    if (pl) list = pl.trackIds.map((id) => lib.get(id)).filter(Boolean);
    else list = lib.list;
    if (this.query) {
      const q = this.query;
      list = list.filter((t) => `${t.title} ${t.artist} ${t.album} ${t.fileName} ${t.bpm ? t.bpm.toFixed(0) : ''} ${keyName(t.keyIndex)} ${wheelCode(t.keyIndex)}`.toLowerCase().includes(q));
    }
    const { key, dir } = this.sort;
    const ref = key === 'match' ? this._reference() : null;
    const val = (t) => key === 'match' ? -this._match(t, ref) * dir * dir : key === 'key' ? (t.keyIndex >= 0 ? parseInt(wheelCode(t.keyIndex)) * 2 + (wheelCode(t.keyIndex).endsWith('B') ? 1 : 0) : 999)
      : key === 'title' || key === 'artist' ? (t[key] || '').toLowerCase() : (t[key] || 0);
    if (!(pl && key === 'addedAt')) {
      list = [...list].sort((a, b) => { const va = val(a), vb = val(b); return va < vb ? -dir : va > vb ? dir : 0; });
    }
    return list;
  }

  _reference() {
    // deck que suena (o el único cargado) como referencia de compatibilidad
    const ds = Object.values(this.app.decks).filter((d) => d.loaded);
    const playing = ds.filter((d) => d.playing);
    return playing[0] || ds[0] || null;
  }

  renderRows() {
    const rows = this._rows();
    this.tbody.innerHTML = '';
    const frag = document.createDocumentFragment();
    const ref = this.app.settings.highlightCompatible ? this._reference() : null;
    for (const t of rows) frag.append(this._row(t, ref));
    this.tbody.append(frag);
    const total = this.lib.tracks.size;
    this.empty.innerHTML = '';
    if (!rows.length) {
      if (!total) {
        this.empty.append(
          el('p', { text: 'Tu biblioteca está vacía.' }),
          el('p', { text: 'Pulsa «+ Añadir archivos» o arrastra canciones (MP3, WAV, OGG, FLAC…) a esta zona. Se guardan solo en este navegador.' }),
          el('p', {}, 'Para practicar sin música propia, usa ', el('button', { class: 'btn btn-xs', type: 'button', onclick: () => this.app.addDemoTracks() }, '✦ Pistas demo'), '.'));
      } else if (this.lib.playlists.has(this.listId) && !this.query) {
        this.empty.append(el('p', { text: 'Lista vacía. Arrastra pistas desde la colección hasta el nombre de la lista, o usa el botón ＋ de cada fila.' }));
      } else this.empty.append(el('p', { text: 'Ninguna pista coincide con la búsqueda.' }));
    }
    this.empty.hidden = rows.length > 0;
  }

  _row(t, ref) {
    const app = this.app;
    const ready = t.status === 'ready';
    const statusTxt = t.status === 'analyzing' ? 'analizando…' : t.status === 'pending' ? 'en cola…' : t.status === 'error' ? 'error' : '';
    const loadBtn = (deckId) => el('button', {
      class: `btn btn-load load-${deckId}`, type: 'button',
      'data-tip': `Cargar en el Deck ${deckId} (Mayús para cargar aunque esté sonando)`,
      onclick: (e) => app.decks[deckId].load(t.id, { force: e.shiftKey }),
    }, deckId);
    const keyCell = el('td', { class: 'c-key' });
    if (t.keyIndex >= 0) keyCell.append(el('span', { class: 'key-chip', text: wheelCode(t.keyIndex) }), ' ', keyName(t.keyIndex));
    else keyCell.textContent = statusTxt || '—';
    const pl = this.lib.playlists.get(this.listId);
    const actions = el('td', { class: 'c-act' },
      el('button', { class: 'icon-btn sm', type: 'button', 'data-tip': 'Añadir a una lista', 'aria-label': 'Añadir a una lista', onclick: (e) => this.playlistMenu(e.currentTarget, t) }, '＋'),
      pl
        ? el('button', { class: 'icon-btn sm', type: 'button', 'data-tip': 'Quitar de esta lista', 'aria-label': 'Quitar de la lista', onclick: () => this.lib.removeFromPlaylist(pl.id, t.id) }, '−')
        : el('button', { class: 'icon-btn sm', type: 'button', 'data-tip': 'Eliminar de la biblioteca', 'aria-label': 'Eliminar pista', onclick: async () => {
          const inDeck = Object.values(app.decks).some((d) => d.track?.id === t.id);
          if (inDeck) { app.notify('Esta pista está cargada en un deck. Expúlsala antes de eliminarla.', 'warn'); return; }
          const ok = await confirmDialog({ title: 'Eliminar pista', message: `¿Eliminar «${t.title}» de la biblioteca? Se borrarán sus hot cues y ajustes. El archivo original de tu ordenador no se toca.`, confirm: 'Eliminar' });
          if (ok) await this.lib.removeTrack(t.id);
        } }, '🗑'));
    const tr = el('tr', {
      class: 'trk' + (this.selectedId === t.id ? ' sel' : '') + (ready ? '' : ' pending'),
      draggable: 'true',
      dataset: { id: t.id },
    },
      el('td', { class: 'c-chk' }, el('input', { type: 'checkbox', checked: this.checked.has(t.id) ? true : null, 'aria-label': `Marcar ${t.title} para una sesión DJ`, onclick: (e) => e.stopPropagation(), onchange: (e) => { if (e.target.checked) this.checked.add(t.id); else this.checked.delete(t.id); this.renderChecks(); } })),
      el('td', { class: 'c-load' }, loadBtn('A'), loadBtn('B')),
      el('td', { class: 'c-title', title: t.fileName }, t.title || t.fileName, t.demo ? el('span', { class: 'tag', text: 'demo' }) : null),
      el('td', { class: 'c-artist', text: t.artist || '—' }),
      el('td', { class: 'c-bpm num', text: t.bpm ? t.bpm.toFixed(2) : statusTxt || '—' }),
      keyCell,
      el('td', { class: 'c-duration num', text: t.duration ? fmtTime(t.duration) : '—' }),
      el('td', { class: 'c-match', 'data-tip': ref ? `Cómo encaja con «${ref.track.title}» (Deck ${ref.id}): tempo y tono` : 'Carga o pon a sonar una canción para ver qué otras encajan con ella' }, ref && ready && ref.track?.id !== t.id ? starsOf(this._match(t, ref)) : '—'),
      el('td', { class: 'c-addedAt num', text: new Date(t.addedAt).toLocaleDateString() }),
      actions);
    if (ref && ref.track?.id !== t.id && ready) {
      const refBpm = ref.effectiveBpm;
      if (refBpm && t.bpm && [0.5, 1, 2].some((m) => Math.abs(t.bpm * m / refBpm - 1) < 0.06)) tr.classList.add('bpm-ok');
      if (keysCompatible(ref.effectiveKey, t.keyIndex)) tr.classList.add('key-ok');
    }
    for (const d of Object.values(app.decks)) if (d.track?.id === t.id) tr.classList.add('in-' + d.id);
    tr.addEventListener('click', () => this.select(t.id));
    tr.addEventListener('dblclick', (e) => {
      if (e.target.closest('button')) return;
      const target = !app.decks.A.loaded ? 'A' : !app.decks.B.loaded ? 'B' : !app.decks.A.playing ? 'A' : !app.decks.B.playing ? 'B' : null;
      if (target) app.decks[target].load(t.id);
      else app.notify('Los dos decks están sonando. Pausa uno para cargar.', 'warn');
    });
    tr.addEventListener('dragstart', (e) => {
      e.dataTransfer.setData('text/x-marea-track', t.id);
      e.dataTransfer.setData('text/plain', t.title);
      e.dataTransfer.effectAllowed = 'copy';
      document.body.classList.add('dragging-track');
    });
    tr.addEventListener('dragend', () => document.body.classList.remove('dragging-track'));
    return tr;
  }

  select(id) {
    this.selectedId = id;
    for (const r of this.tbody.children) r.classList.toggle('sel', r.dataset.id === id);
  }

  /** Mueve la selección (para MIDI/teclado) */
  moveSelection(dir) {
    const rows = [...this.tbody.children];
    if (!rows.length) return;
    let i = rows.findIndex((r) => r.dataset.id === this.selectedId);
    i = Math.max(0, Math.min(rows.length - 1, i + dir));
    this.select(rows[i].dataset.id);
    rows[i].scrollIntoView({ block: 'nearest' });
  }

  updateRow(t) {
    const old = this.tbody.querySelector(`tr[data-id="${CSS.escape(t.id)}"]`);
    if (!old) return;
    const ref = this.app.settings.highlightCompatible ? this._reference() : null;
    old.replaceWith(this._row(t, ref));
  }

  playlistMenu(anchor, t) {
    document.querySelector('.menu')?.remove();
    const lists = [...this.lib.playlists.values()];
    const menu = el('div', { class: 'menu', role: 'menu' });
    menu.append(el('button', { class: 'menu-item', type: 'button', role: 'menuitem', onclick: () => {
      menu.remove();
      this.app.autodj.enqueue([t.id]);
      this.app.notify(`«${t.title}» añadida al final de la playlist del Auto DJ.`, 'info', 2000);
    } }, '🎛 Playlist Auto DJ'));
    if (!lists.length) menu.append(el('div', { class: 'menu-empty', text: 'No hay listas. Crea una en el panel izquierdo.' }));
    for (const p of lists) {
      menu.append(el('button', { class: 'menu-item', type: 'button', role: 'menuitem', onclick: async () => {
        menu.remove();
        const ok = await this.lib.addToPlaylist(p.id, t.id);
        this.app.notify(ok ? `«${t.title}» añadida a «${p.name}».` : 'La pista ya estaba en esa lista.', 'info', 2000);
      } }, p.name));
    }
    document.body.append(menu);
    const r = anchor.getBoundingClientRect();
    const mr = menu.getBoundingClientRect();
    menu.style.left = Math.min(window.innerWidth - mr.width - 8, r.left) + 'px';
    menu.style.top = (r.top - mr.height - 4 < 0 ? r.bottom + 4 : r.top - mr.height - 4) + 'px';
    setTimeout(() => document.addEventListener('pointerdown', function h(e) { if (!menu.contains(e.target)) { menu.remove(); document.removeEventListener('pointerdown', h); } }), 0);
  }
}
