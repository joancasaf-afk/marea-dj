/*
 * Almacenamiento local con IndexedDB. Nada sale del navegador.
 * Almacenes:
 *   tracks    – metadatos y ajustes de cada pista (ligero)
 *   blobs     – el archivo de audio original (Blob)
 *   waveforms – forma de onda analizada
 *   playlists – listas de reproducción
 *   kv        – ajustes, sesión, atajos, asignaciones MIDI
 */
const DB_NAME = 'marea-dj';
const DB_VERSION = 1;

function req2p(r) {
  return new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
}

export class DB {
  static async open() {
    if (!('indexedDB' in window)) throw new Error('IndexedDB no está disponible en este navegador.');
    const db = await new Promise((resolve, reject) => {
      const r = indexedDB.open(DB_NAME, DB_VERSION);
      r.onupgradeneeded = () => {
        const d = r.result;
        for (const s of ['tracks', 'blobs', 'waveforms', 'playlists']) if (!d.objectStoreNames.contains(s)) d.createObjectStore(s, { keyPath: 'id' });
        if (!d.objectStoreNames.contains('kv')) d.createObjectStore('kv', { keyPath: 'key' });
      };
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
      r.onblocked = () => reject(new Error('La base de datos está bloqueada por otra pestaña de MAREA. Ciérrala y recarga.'));
    });
    const inst = new DB();
    inst.db = db;
    return inst;
  }

  _store(name, mode = 'readonly') { return this.db.transaction(name, mode).objectStore(name); }
  get(store, id) { return req2p(this._store(store).get(id)); }
  getAll(store) { return req2p(this._store(store).getAll()); }
  put(store, value) { return req2p(this._store(store, 'readwrite').put(value)); }
  delete(store, id) { return req2p(this._store(store, 'readwrite').delete(id)); }
  clear(store) { return req2p(this._store(store, 'readwrite').clear()); }

  async getKV(key, fallback = null) {
    const r = await this.get('kv', key);
    return r ? r.value : fallback;
  }
  setKV(key, value) { return this.put('kv', { key, value }); }
}
