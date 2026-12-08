/*
 * Historial de pinchadas: cada canción que suena al público 30 segundos o más
 * queda anotada (como el historial de los programas de DJ profesionales).
 */
import { el, keyName, wheelCode, uid } from '../core/utils.js';
import { confirmDialog } from './overlay.js';

const MIN_SECONDS = 30;

export class PlayHistory {
  constructor(app) {
    this.app = app;
    this.entries = [];
    this.acc = {}; // por deck: {trackId, secs, logged}
    this.el = el('div', { class: 'hist', hidden: true });
  }
  async load() { this.entries = (await this.app.db.getKV('playlog')) || []; }
  save() { this.app.db.setKV('playlog', this.entries.slice(-2000)).catch(console.error); }

  /** Llamar 1 vez por segundo. */
  tick() {
    const R = this.app.registry;
    for (const d of Object.values(this.app.decks)) {
      const a = this.acc[d.id] || (this.acc[d.id] = { trackId: null, secs: 0, logged: false });
      const id = d.track?.id || null;
      if (a.trackId !== id) { a.trackId = id; a.secs = 0; a.logged = false; }
      if (!id || !d.playing || d.cuePreview) continue;
      // ¿lo oye el público? (fader y crossfader abiertos)
      const xf = R.get('xfader');
      const xfGain = d.id === 'A' ? (xf < 0.9 ? 1 : 0) : (xf > -0.9 ? 1 : 0);
      if (R.get(`${d.id}.fader`) < 0.05 || !xfGain) continue;
      a.secs++;
      if (!a.logged && a.secs >= MIN_SECONDS) {
        a.logged = true;
        const t = d.track;
        this.entries.push({ id: uid(), at: Date.now() - MIN_SECONDS * 1000, trackId: t.id, title: t.title || t.fileName, artist: t.artist || '', bpm: t.bpm, key: t.keyIndex, deck: d.id });
        this.save();
        if (!this.el.hidden) this.render();
        this.app.libraryView?.renderSide();
      }
    }
  }

  text() {
    return this.entries.map((e) => `${new Date(e.at).toLocaleString([], { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}  ${e.artist ? e.artist + ' – ' : ''}${e.title}${e.bpm ? `  (${e.bpm.toFixed(0)} BPM${e.key >= 0 ? ', ' + keyName(e.key) : ''})` : ''}`).join('\n');
  }

  render() {
    const app = this.app;
    this.el.innerHTML = '';
    const copy = el('button', { class: 'btn btn-xs', type: 'button', onclick: async () => {
      try { await navigator.clipboard.writeText(this.text()); app.notify('Historial copiado.', 'info', 2000); } catch { app.notify('El navegador no permite copiar aquí.', 'warn'); }
    } }, 'Copiar');
    const savePl = el('button', { class: 'btn btn-xs', type: 'button', 'data-tip': 'Crea una lista de reproducción con lo que pinchaste hoy, en orden', onclick: async () => {
      const today = new Date().toDateString();
      const ids = [...new Set(this.entries.filter((e) => new Date(e.at).toDateString() === today).map((e) => e.trackId))].filter((id) => app.library.get(id));
      if (!ids.length) { app.notify('Hoy todavía no hay canciones en el historial.', 'info'); return; }
      const p = await app.library.createPlaylist(`Pinchado el ${new Date().toLocaleDateString()}`);
      for (const id of ids) await app.library.addToPlaylist(p.id, id);
      app.notify(`Lista «${p.name}» creada con ${ids.length} canciones.`, 'info', 3000);
    } }, 'Guardar lo de hoy como lista');
    const clear = el('button', { class: 'btn btn-xs', type: 'button', onclick: async () => {
      if (!this.entries.length) return;
      if (await confirmDialog({ title: 'Borrar historial', message: '¿Borrar todo el historial de canciones pinchadas? No afecta a la biblioteca.', confirm: 'Borrar' })) { this.entries = []; this.save(); this.render(); app.libraryView.renderSide(); }
    } }, 'Borrar');
    this.el.append(el('div', { class: 'djs-head' }, el('b', { class: 'djs-title', text: '🕘 Historial de pinchadas' }), copy, savePl, clear, app.helpBtn?.('historial')));
    this.el.append(el('p', { class: 'st-help', text: `Se anota cada canción que suena al público (fader y crossfader abiertos) durante ${MIN_SECONDS} segundos o más. Útil para recordar tu set o declarar la música que pinchaste.` }));
    if (!this.entries.length) { this.el.append(el('div', { class: 'djs-empty', text: 'Todavía no has pinchado nada. ¡Dale al play!' })); return; }
    const list = el('ol', { class: 'adj-log' });
    let lastDay = '';
    [...this.entries].reverse().forEach((e) => {
      const d = new Date(e.at);
      const day = d.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' });
      if (day !== lastDay) { lastDay = day; list.append(el('li', { class: 'hist-day', text: day })); }
      list.append(el('li', { class: 'adj-entry' },
        el('div', { class: 'hist-time', text: d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) }),
        el('div', { class: 'adj-e-main' },
          el('div', { class: 'adj-e-tracks' }, el('b', { text: e.title }), e.artist ? el('span', { text: ` · ${e.artist}` }) : null),
          el('div', { class: 'adj-e-meta', text: `Deck ${e.deck}${e.bpm ? ` · ${e.bpm.toFixed(1)} BPM` : ''}${e.key >= 0 ? ` · ${keyName(e.key)} (${wheelCode(e.key)})` : ''}` }))));
    });
    this.el.append(list);
  }
}
