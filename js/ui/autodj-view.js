/*
 * Vista del Auto DJ: controles, cola, próxima mezcla en directo y lista de transiciones.
 */
import { el, fmtTime } from '../core/utils.js';
import { STYLES, STYLE_SHORT } from '../autodj/planner.js';
import { keyLabel } from '../autodj/autodj.js';
import { confirmDialog } from './overlay.js';
import { smartOrder } from '../autodj/setbuilder.js';

// orden en la rueda armónica (1A,1B,2A…) para desempatar canciones con el mismo BPM
const wheelOrder = (k) => (k >= 0 ? k : 99);

export class AutoDJView {
  constructor(app) {
    this.app = app;
    const a = app.autodj;
    this.a = a;

    this.startBtn = el('button', { class: 'btn btn-auto', type: 'button', onclick: () => a.toggle() });
    this.status = el('div', { class: 'adj-status' });
    const sel = (key, opts, tip) => {
      const s = el('select', { class: 'sel', 'data-tip': tip }, ...opts.map(([v, t]) => el('option', { value: v, text: t })));
      s.value = String(a.settings[key]);
      s.addEventListener('change', () => a.setSetting(key, key === 'bars' || key === 'songLen' ? Number(s.value) : s.value));
      return s;
    };
    const chk = (key, label, tip) => el('label', { class: 'chk', 'data-tip': tip },
      el('input', { type: 'checkbox', checked: a.settings[key] ? true : null, onchange: (e) => a.setSetting(key, e.target.checked) }), label);
    this.fileInput = el('input', { type: 'file', multiple: true, hidden: true, accept: 'audio/*,.mp3,.wav,.ogg,.oga,.opus,.flac,.m4a,.aac,.aif,.aiff' });
    this.fileInput.addEventListener('change', () => { this.addFiles([...this.fileInput.files]); this.fileInput.value = ''; });
    // Carpeta entera → playlist ordenada por BPM
    this.dirInput = el('input', { type: 'file', multiple: true, webkitdirectory: true, hidden: true });
    this.dirInput.addEventListener('change', () => { const f = [...this.dirInput.files]; this.dirInput.value = ''; this.loadFolderByBpm(f); });

    const controls = el('div', { class: 'adj-controls' },
      this.startBtn, app.helpBtn?.('autodj'),
      el('div', { class: 'adj-opts' },
        el('label', { class: 'adj-opt' }, 'Cada canción', sel('songLen', [['45', '45 s'], ['60', '1 min'], ['90', '1:30'], ['120', '2 min'], ['180', '3 min'], ['0', 'Entera']], 'Cuánto suena cada canción antes de empezar a mezclar la siguiente (siempre en un inicio de frase). «Entera» espera casi al final.')),
        el('label', { class: 'adj-opt' }, 'Mezcla', sel('bars', [['8', '8 compases'], ['16', '16 compases'], ['32', '32 compases']], 'Cuánto dura cada mezcla cuando las canciones encajan. Con tonos poco compatibles se acorta sola.')),
        el('label', { class: 'adj-opt' }, 'Estilo', sel('style', Object.entries(STYLES), 'Automático elige según tempo y tono: mezcla larga con cambio de graves, filtro si los tonos chocan, o eco si los tempos están muy lejos.')),
        chk('tempoReturn', 'Volver al tempo original', 'Tras cada mezcla, la canción nueva recupera poco a poco su velocidad original (32 compases).'),
        chk('repeat', 'Repetir la playlist', 'Al acabar la última canción, vuelve a empezar por la primera.'),
        chk('horn', '📯 Bocina en cada mezcla', 'Dispara la bocina de DJ al empezar cada transición, como en los sets de reguetón.')),
      el('div', { class: 'adj-actions' },
        el('button', { class: 'btn', type: 'button', onclick: () => a.mixNow(), 'data-tip': 'Empieza la mezcla en el siguiente compás' }, '⏩ Mezclar ya'),
        el('button', { class: 'btn', type: 'button', onclick: () => a.skipNext(), 'data-tip': 'No pone la siguiente de la lista y pasa a la de después (la canción sigue en la playlist)' }, '⤼ Saltar siguiente')));

    // Próxima mezcla
    this.next = el('div', { class: 'adj-next' });

    // Cola
    this.queueList = el('ol', { class: 'adj-queue' });
    this.drop = el('div', { class: 'adj-drop', tabindex: 0, role: 'button', onclick: () => this.fileInput.click(), onkeydown: (e) => { if (e.key === 'Enter') this.fileInput.click(); } },
      el('b', { text: 'Suelta aquí tus canciones' }), el('span', { text: 'o haz clic para elegirlas. Se añaden al final de la playlist.' }));
    for (const ev of ['dragover', 'dragenter']) this.drop.addEventListener(ev, (e) => {
      const t = e.dataTransfer.types;
      if (t.includes('Files') || t.includes('text/x-marea-track')) { e.preventDefault(); e.stopPropagation(); this.drop.classList.add('over'); }
    });
    this.drop.addEventListener('dragleave', () => this.drop.classList.remove('over'));
    this.drop.addEventListener('drop', (e) => {
      this.drop.classList.remove('over');
      e.preventDefault(); e.stopPropagation();
      const id = e.dataTransfer.getData('text/x-marea-track');
      if (id) a.enqueue([id]);
      else if (e.dataTransfer.files?.length) this.addFiles([...e.dataTransfer.files]);
    });
    this.queueInfo = el('span', { class: 'adj-q-info' });
    const queueCol = el('div', { class: 'adj-col' },
      el('div', { class: 'adj-col-head' }, el('span', { class: 'sec-title', text: 'Playlist' }), this.queueInfo),
      el('div', { class: 'adj-col-head adj-q-tools' },
        el('button', { class: 'btn btn-xs btn-primary', type: 'button', onclick: () => this.dirInput.click(), 'data-tip': 'Elige una carpeta de tu ordenador: se cargan todas sus canciones (también las de las subcarpetas), se analizan y la playlist se crea ordenada por BPM, de más lento a más rápido, para que las transiciones sean suaves.' }, '📁 Carpeta → playlist por BPM'), this.dirInput,
        el('button', { class: 'btn btn-xs', type: 'button', onclick: () => { const n = a.enqueue(app.library.list.filter((t) => !a.queue.includes(t.id)).map((t) => t.id)); app.notify(n ? `${n} canciones añadidas al final de la playlist.` : 'Ya están todas en la playlist.', 'info', 2000); }, 'data-tip': 'Añade al final todas las canciones de tu colección que aún no estén' }, '+ Toda la colección'),
        el('button', { class: 'btn btn-xs', type: 'button', onclick: () => { a.smartSort(smartOrder); app.notify('Playlist reordenada para que cada canción encaje con la siguiente (tempo y tono). Puedes moverlas con ▲ ▼.', 'info', 4000); }, 'data-tip': 'Reordena las canciones que faltan por sonar para que las mezclas salgan mejor. Verás el nuevo orden en la lista.' }, '✨ Ordenar para mezclar'),
        el('button', { class: 'btn btn-xs', type: 'button', onclick: async () => { if (!a.queue.length) return; if (await confirmDialog({ title: 'Vaciar playlist', message: '¿Quitar todas las canciones de la playlist del Auto DJ? No se borran de tu colección.', confirm: 'Vaciar' })) a.clearQueue(); }, 'data-tip': 'Quita todas las canciones de la playlist (no las borra de tu colección)' }, 'Vaciar'),
        el('button', { class: 'btn btn-xs btn-export', type: 'button', onclick: () => this.makeFixedMix(), 'data-tip': 'Mezcla toda la playlist, en este orden, en un solo archivo de audio y lo descarga (con la lista de canciones y sus minutos)' }, '📼 Descargar mezcla')),
      this.drop, this.fileInput, this.queueList);

    // Transiciones
    this.logList = el('ol', { class: 'adj-log' });
    const copyBtn = el('button', { class: 'btn btn-xs', type: 'button', onclick: async () => {
      try { await navigator.clipboard.writeText(a.exportText()); app.notify('Lista de transiciones copiada.', 'info', 2000); } catch { app.notify('El navegador no permite copiar aquí. Usa «Descargar CSV».', 'warn'); }
    } }, 'Copiar');
    const csvBtn = el('button', { class: 'btn btn-xs', type: 'button', onclick: () => {
      try {
        const url = URL.createObjectURL(new Blob(['﻿' + a.exportCsv()], { type: 'text/csv' }));
        const link = el('a', { href: url, download: `marea-transiciones-${new Date().toISOString().slice(0, 10)}.csv` });
        document.body.append(link); link.click(); link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 2000);
      } catch { app.notify('No se pudo descargar el archivo en este navegador.', 'warn'); }
    } }, 'Descargar CSV');
    const saveBtn = el('button', { class: 'btn btn-xs', type: 'button', 'data-tip': 'Crea una lista de reproducción con las canciones en el orden en que sonaron', onclick: async () => {
      const ids = [];
      for (const e of a.log) { if (!ids.length) ids.push(e.from.id); ids.push(e.to.id); }
      const valid = ids.filter((id, i) => app.library.get(id) && ids.indexOf(id) === i);
      if (!valid.length) { app.notify('Todavía no hay transiciones.', 'info'); return; }
      const p = await app.library.createPlaylist(`Sesión Auto DJ ${new Date().toLocaleString([], { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}`);
      for (const id of valid) await app.library.addToPlaylist(p.id, id);
      app.notify(`Guardada la lista «${p.name}» con ${valid.length} canciones.`, 'info', 3500);
    } }, 'Guardar como lista');
    const clearBtn = el('button', { class: 'btn btn-xs', type: 'button', onclick: async () => {
      if (!a.log.length) return;
      if (await confirmDialog({ title: 'Borrar historial', message: '¿Borrar la lista de transiciones? Las canciones no se tocan.', confirm: 'Borrar' })) a.clearLog();
    } }, 'Borrar');
    const logCol = el('div', { class: 'adj-col adj-col-log' },
      el('div', { class: 'adj-col-head' }, el('span', { class: 'sec-title', text: 'Transiciones' }), copyBtn, csvBtn, saveBtn, clearBtn),
      this.next, this.logList);

    this.el = el('div', { class: 'adj', hidden: true },
      el('div', { class: 'adj-top' }, controls, this.status),
      el('div', { class: 'adj-cols' }, queueCol, logCol));

    a.on('change', () => this.render());
    a.on('transition', (e) => app.notify(`Mezcla hecha: «${e.from.title}» → «${e.to.title}»`, 'info', 3000));
    app.library.on('change', () => this.renderQueue());
    app.library.on('track', () => this.renderQueue());
    this.render();
  }

  /**
   * Carga todas las canciones de una carpeta (sin duplicar las que ya estaban en la biblioteca),
   * espera a que se analicen y crea la playlist ordenada por BPM (de menor a mayor).
   */
  async loadFolderByBpm(files) {
    const app = this.app, lib = app.library, a = this.a;
    const audio = files.filter((f) => /\.(mp3|wav|wave|ogg|oga|opus|flac|m4a|aac|aif|aiff|webm|mp4)$/i.test(f.name));
    if (!audio.length) { app.notify('En esa carpeta no hay archivos de audio (MP3, WAV, M4A, FLAC, OGG…).', 'warn', 5000); return; }
    // las que ya están en la biblioteca (mismo nombre y tamaño) no se vuelven a importar
    const known = new Map(lib.list.map((t) => [`${t.fileName}|${t.size}`, t.id]));
    const ids = [], fresh = [];
    for (const f of audio) {
      const id = known.get(`${f.name}|${f.size}`);
      if (id) { if (!ids.includes(id)) ids.push(id); } else fresh.push(f);
    }
    if (fresh.length) {
      const { added } = await app.importFiles(fresh);
      ids.push(...added.map((t) => t.id));
    }
    if (!ids.length) return;
    // esperar al análisis (BPM y tono), mostrando el progreso
    const pending = () => ids.filter((id) => { const t = lib.get(id); return t && (t.status === 'pending' || t.status === 'analyzing'); }).length;
    this.folderBusy = true;
    const t0 = Date.now();
    while (pending() > 0 && Date.now() - t0 < 30 * 60 * 1000) {
      this.queueInfo.textContent = `Analizando la carpeta: ${ids.length - pending()} de ${ids.length} canciones…`;
      await new Promise((r) => setTimeout(r, 600));
    }
    this.folderBusy = false;
    const tracks = ids.map((id) => lib.get(id)).filter((t) => t && t.status === 'ready');
    const failed = ids.length - tracks.length;
    // por BPM ascendente; a igual BPM, por tono (rueda armónica) para que encajen mejor
    tracks.sort((x, y) => (x.bpm || 999) - (y.bpm || 999) || (wheelOrder(x.keyIndex) - wheelOrder(y.keyIndex)));
    a.setPlaylist(tracks.map((t) => t.id));
    const lo = tracks.find((t) => t.bpm)?.bpm, hi = [...tracks].reverse().find((t) => t.bpm)?.bpm;
    app.notify(`Playlist creada con ${tracks.length} canciones, ordenada por BPM${lo ? ` (${lo.toFixed(0)} → ${hi.toFixed(0)})` : ''}.${failed ? ` ${failed} no se pudieron leer.` : ''} Pulsa «Iniciar Auto DJ».`, 'info', 7000);
    this.render();
  }

  async addFiles(files) {
    const { added } = await this.app.importFiles(files);
    if (added.length) this.a.enqueue(added.map((t) => t.id));
  }

  render() {
    const a = this.a;
    this.startBtn.textContent = a.active ? '■ Detener Auto DJ' : '▶ Iniciar Auto DJ';
    this.startBtn.classList.toggle('on', a.active);
    this.renderQueue();
    this.renderLog();
    this.frame();
  }

  renderQueue() {
    const a = this.a, lib = this.app.library;
    this.queueList.innerHTML = '';
    const total = a.queue.reduce((s, id) => s + (lib.get(id)?.duration || 0), 0);
    const done = a.queue.filter((_, i) => a.rowState(i) === 'played').length;
    this.drop.classList.toggle('compact', a.queue.length > 0);
    if (!this.folderBusy) this.queueInfo.textContent = a.queue.length ? `${a.queue.length} canciones · ${fmtTime(total)}${done ? ` · ${done} ya sonaron` : ''}` : '';
    if (!a.queue.length) {
      this.queueList.append(el('li', { class: 'adj-empty', text: 'La playlist está vacía. Suelta canciones arriba, pulsa «+ Toda la colección» o usa «＋ → Playlist Auto DJ» en tu colección. Las canciones se quedan en la lista y suenan en este orden, de arriba abajo.' }));
      return;
    }
    const LABEL = { played: '✓', playing: '▶', next: '⏭' };
    const BADGE = { playing: 'SONANDO', next: 'SIGUIENTE' };
    let focus = null;
    a.queue.forEach((id, i) => {
      const t = lib.get(id);
      if (!t) return;
      const st = a.rowState(i);
      const queuedNext = a.active && st === 'up' && a.forceNext === i;
      const meta = t.status === 'ready' ? `${t.bpm ? t.bpm.toFixed(1) + ' BPM' : 'sin BPM'} · ${keyLabel(t.keyIndex)} · ${fmtTime(t.duration)}` : 'analizando…';
      const playTip = a.active ? 'Que suene justo después de la actual' : 'Empezar el Auto DJ desde esta canción';
      const row = el('li', { class: `adj-q is-${st}${queuedNext ? ' is-queued' : ''}` },
        el('span', { class: 'adj-q-n', text: LABEL[st] || String(i + 1) }),
        el('div', { class: 'adj-q-main' },
          el('div', { class: 'adj-q-title' }, BADGE[st] ? el('span', { class: 'adj-q-badge', text: BADGE[st] }) : null, queuedNext ? el('span', { class: 'adj-q-badge', text: 'DESPUÉS' }) : null, t.title || t.fileName),
          el('div', { class: 'adj-q-meta', text: `${t.artist ? t.artist + ' · ' : ''}${meta}` })),
        st === 'playing' ? null : el('button', { class: 'icon-btn sm', type: 'button', 'aria-label': playTip, 'data-tip': playTip, onclick: () => a.playNext(i) }, a.active ? '⏭' : '▶'),
        el('button', { class: 'icon-btn sm', type: 'button', 'aria-label': 'Subir', onclick: () => a.move(i, -1) }, '▲'),
        el('button', { class: 'icon-btn sm', type: 'button', 'aria-label': 'Bajar', onclick: () => a.move(i, 1) }, '▼'),
        el('button', { class: 'icon-btn sm', type: 'button', 'aria-label': 'Quitar de la playlist', 'data-tip': 'Quitar de la playlist (no se borra de tu colección)', onclick: () => a.dequeue(i) }, '×'));
      if (st === 'playing') focus = row;
      this.queueList.append(row);
    });
    // mantener a la vista la que suena
    if (focus && this._focusPos !== a.pos) {
      this._focusPos = a.pos;
      const L = this.queueList, top = focus.offsetTop - L.offsetTop - 40;
      if (L.scrollHeight > L.clientHeight) L.scrollTop = Math.max(0, top);
    }
  }

  renderLog() {
    const a = this.a;
    this.logList.innerHTML = '';
    if (!a.log.length) {
      this.logList.append(el('li', { class: 'adj-empty', text: 'Aquí se irá creando la lista de transiciones de tu sesión.' }));
      return;
    }
    a.log.forEach((e, i) => {
      const ok = e.status === 'hecha';
      const keyTxt = `${e.outKey} → ${e.inKey}${e.compatible === true ? ' ✓' : e.compatible === false ? ' ⚠' : ''}`;
      this.logList.append(el('li', { class: 'adj-entry' + (ok ? '' : ' warn') },
        el('div', { class: 'adj-n', text: String(i + 1) }),
        el('div', { class: 'adj-e-main' },
          el('div', { class: 'adj-e-tracks' }, el('span', { text: e.from.title }), el('span', { class: 'adj-arrow', text: ' → ' }), el('b', { text: e.to.title })),
          el('div', { class: 'adj-e-meta', text: `${new Date(e.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} · ${e.styleLabel}${e.bars ? ` · ${e.bars} compases (${e.seconds} s)` : ` · ${e.seconds} s`} · ${e.tempoBpm} BPM${e.pitch ? ` · entrante ${e.pitch > 0 ? '+' : ''}${e.pitch}%` : ''} · ${keyTxt}` }),
          el('div', { class: 'adj-e-meta', text: `Salida en ${fmtTime(e.outAt)} · entrada desde ${fmtTime(e.inAt)}${ok ? '' : ' · ' + e.status}` }))));
    });
    this.logList.lastElementChild?.scrollIntoView({ block: 'nearest' });
  }

  /** Actualización frecuente: estado y cuenta atrás. */
  frame() {
    const a = this.a;
    let txt;
    const cur = a.curDeck, nxt = a.nextDeck, p = a.plan;
    if (!a.active) txt = a.log.length ? 'Auto DJ parado.' : 'Pulsa «Iniciar Auto DJ»: pincha la playlist de arriba abajo y mezcla cada canción con la siguiente.';
    else if (a.phase === 'loading') {
      const nt = [cur?.track, a.nextDeck?.track].find((t) => t && t.status !== 'ready');
      txt = `Sonando: «${cur?.track?.title ?? '…'}». ${nt ? `Analizando «${nt.title}» (BPM, compases y tono) para preparar la mezcla…` : 'Preparando la siguiente canción…'}`;
    }
    else if (a.phase === 'idle') txt = cur?.track ? `Sonando: «${cur.track.title}»${a.upcomingIndex() >= 0 ? '' : ' · última canción de la playlist'}` : 'Cargando…';
    else txt = `Sonando: «${cur?.track?.title}»`;
    if (this.status.textContent !== txt) this.status.textContent = txt;

    // tarjeta de próxima mezcla
    if (a.active && p && nxt?.track && (a.phase === 'ready' || a.phase === 'armed' || a.phase === 'mixing')) {
      const wait = (p.mixStart - cur.position) / (cur.player.rate || 1);
      const prog = a.phase === 'mixing' ? Math.max(0, Math.min(1, (cur.position - p.mixStart) / p.mixLen)) : 0;
      const key = `${nxt.track.id}|${p.style}|${p.bars}|${a.phase}`;
      if (this._nextKey !== key) {
        this._nextKey = key;
        this.next.hidden = false;
        this.next.innerHTML = '';
        this.nextCount = el('span', { class: 'adj-count' });
        this.nextBar = el('div', { class: 'adj-prog-fill' });
        this.next.append(
          el('div', { class: 'adj-next-head' }, el('span', { class: 'adj-badge', text: a.phase === 'mixing' ? 'MEZCLANDO' : 'PRÓXIMA MEZCLA' }), this.nextCount),
          el('div', { class: 'adj-e-tracks' }, el('span', { text: cur.track.title }), el('span', { class: 'adj-arrow', text: ' → ' }), el('b', { text: nxt.track.title })),
          el('div', { class: 'adj-e-meta', text: `${STYLE_SHORT[p.style]}${p.bars ? ` · ${p.bars} compases` : ''} · ${cur.effectiveBpm.toFixed(1)} BPM${p.sync ? ` · entrante ${p.pitch >= 0 ? '+' : ''}${p.pitch.toFixed(1)}%` : ''} · ${p.outKeyLabel} → ${p.inKeyLabel}${p.compatible === true ? ' ✓' : p.compatible === false ? ' ⚠' : ''}` }),
          ...p.notes.map((n) => el('div', { class: 'adj-note', text: n })),
          el('div', { class: 'adj-prog' }, this.nextBar));
      }
      this.nextCount.textContent = a.phase === 'mixing' ? `${Math.round(prog * 100)} %` : `en ${fmtTime(Math.max(0, wait))}`;
      this.nextBar.style.width = `${prog * 100}%`;
    } else if (!this.next.hidden) { this.next.hidden = true; this._nextKey = ''; }
  }

  /** Fija la cola actual como sesión, la mezcla en un archivo y lo descarga. */
  async makeFixedMix() {
    const app = this.app, a = app.autodj, lv = app.libraryView;
    let ids = a.queue.slice();
    if (ids.length < 2) ids = app.library.list.filter((t) => t.status === 'ready').map((t) => t.id);
    if (ids.length < 2) { app.notify('Añade al menos dos canciones a la playlist (o a tu colección) para crear la mezcla.', 'info'); return; }
    const d = new Date();
    const name = `Playlist Auto DJ ${d.toLocaleDateString('es-ES').replace(/\//g, '-')} ${d.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' }).replace(':', '.')}`;
    const st = a.settings;
    const set = lv.setView.create(ids, { order: 'manual', bars: st.bars, style: st.style, songLen: st.songLen, tempoReturn: st.tempoReturn }, name);
    lv.selectList('djset');
    lv.el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    app.notify(`«${set.name}»: preparando ${set.trackIds.length} canciones y sus transiciones…`, 'info', 4000);
    const ok = await lv.setView.whenBuilt();
    if (!ok) { app.notify('No se pudo planificar la playlist: hacen falta al menos dos canciones analizadas.', 'error'); return; }
    await lv.setView.exportMix({ autoDownload: true });
  }
}
