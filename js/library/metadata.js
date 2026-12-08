/*
 * Lectura mínima de etiquetas: ID3v2 (MP3), Vorbis Comment (FLAC, OGG/Opus).
 * Si no hay etiquetas se deduce "Artista - Título" del nombre del archivo.
 */
import { parseFilenameMeta } from '../core/utils.js';

const td = (enc) => { try { return new TextDecoder(enc); } catch { return new TextDecoder('utf-8'); } };

function decodeText(bytes, encByte) {
  let s;
  if (encByte === 0) s = td('latin1').decode(bytes);
  else if (encByte === 1) {
    if (bytes[0] === 0xff && bytes[1] === 0xfe) s = td('utf-16le').decode(bytes.subarray(2));
    else if (bytes[0] === 0xfe && bytes[1] === 0xff) s = td('utf-16be').decode(bytes.subarray(2));
    else s = td('utf-16le').decode(bytes);
  } else if (encByte === 2) s = td('utf-16be').decode(bytes);
  else s = td('utf-8').decode(bytes);
  return s.replace(/\u0000+$/g, '').split('\u0000')[0].trim();
}

function parseID3(b) {
  if (b.length < 10 || b[0] !== 0x49 || b[1] !== 0x44 || b[2] !== 0x33) return null;
  const ver = b[3];
  const size = (b[6] << 21) | (b[7] << 14) | (b[8] << 7) | b[9];
  const end = Math.min(b.length, 10 + size);
  const out = {};
  let p = 10;
  if (b[5] & 0x40 && ver >= 3) { // cabecera extendida
    const es = ver === 4 ? ((b[p] << 21) | (b[p + 1] << 14) | (b[p + 2] << 7) | b[p + 3]) : ((b[p] << 24) | (b[p + 1] << 16) | (b[p + 2] << 8) | b[p + 3]) + 4;
    p += es;
  }
  const map3 = { TT2: 'title', TP1: 'artist', TAL: 'album', TBP: 'bpm', TKE: 'key' };
  const map4 = { TIT2: 'title', TPE1: 'artist', TALB: 'album', TBPM: 'bpm', TKEY: 'key' };
  while (p < end - 6) {
    let id, fsize, hdr;
    if (ver === 2) {
      id = String.fromCharCode(b[p], b[p + 1], b[p + 2]);
      fsize = (b[p + 3] << 16) | (b[p + 4] << 8) | b[p + 5];
      hdr = 6;
    } else {
      id = String.fromCharCode(b[p], b[p + 1], b[p + 2], b[p + 3]);
      fsize = ver === 4
        ? (b[p + 4] << 21) | (b[p + 5] << 14) | (b[p + 6] << 7) | b[p + 7]
        : ((b[p + 4] << 24) >>> 0) + (b[p + 5] << 16) + (b[p + 6] << 8) + b[p + 7];
      hdr = 10;
    }
    if (!/^[A-Z0-9]{3,4}$/.test(id) || fsize <= 0) break;
    const key = (ver === 2 ? map3 : map4)[id];
    if (key) {
      const data = b.subarray(p + hdr, Math.min(end, p + hdr + fsize));
      if (data.length > 1) out[key] = decodeText(data.subarray(1), data[0]);
    }
    p += hdr + fsize;
  }
  return out;
}

function parseVorbisComment(b, p) {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const out = {};
  try {
    const vlen = dv.getUint32(p, true); p += 4 + vlen;
    const n = dv.getUint32(p, true); p += 4;
    const dec = td('utf-8');
    for (let i = 0; i < n && p < b.length; i++) {
      const l = dv.getUint32(p, true); p += 4;
      const s = dec.decode(b.subarray(p, p + l)); p += l;
      const eq = s.indexOf('=');
      if (eq < 0) continue;
      const k = s.slice(0, eq).toUpperCase(), v = s.slice(eq + 1).trim();
      if (k === 'TITLE') out.title = v;
      else if (k === 'ARTIST') out.artist = v;
      else if (k === 'ALBUM') out.album = v;
      else if (k === 'BPM' || k === 'TEMPO') out.bpm = v;
      else if (k === 'INITIALKEY' || k === 'KEY') out.key = v;
    }
  } catch {}
  return out;
}

function parseFLAC(b) {
  if (b[0] !== 0x66 || b[1] !== 0x4c || b[2] !== 0x61 || b[3] !== 0x43) return null;
  let p = 4;
  while (p + 4 < b.length) {
    const last = b[p] & 0x80, type = b[p] & 0x7f;
    const len = (b[p + 1] << 16) | (b[p + 2] << 8) | b[p + 3];
    if (type === 4) return parseVorbisComment(b, p + 4);
    p += 4 + len;
    if (last) break;
  }
  return null;
}

function parseOgg(b) {
  if (b[0] !== 0x4f || b[1] !== 0x67 || b[2] !== 0x67 || b[3] !== 0x53) return null;
  const find = (sig) => {
    outer: for (let i = 0; i < b.length - sig.length; i++) {
      for (let j = 0; j < sig.length; j++) if (b[i + j] !== sig[j]) continue outer;
      return i;
    }
    return -1;
  };
  let i = find([0x03, 0x76, 0x6f, 0x72, 0x62, 0x69, 0x73]); // \x03vorbis
  if (i >= 0) return parseVorbisComment(b, i + 7);
  i = find([0x4f, 0x70, 0x75, 0x73, 0x54, 0x61, 0x67, 0x73]); // OpusTags
  if (i >= 0) return parseVorbisComment(b, i + 8);
  return null;
}

export async function readMetadata(file) {
  const fallback = parseFilenameMeta(file.name);
  let tags = null;
  try {
    const head = new Uint8Array(await file.slice(0, 256 * 1024).arrayBuffer());
    tags = parseID3(head) || parseFLAC(head) || parseOgg(head);
  } catch {}
  tags = tags || {};
  const bpm = parseFloat(String(tags.bpm || '').replace(',', '.'));
  return {
    title: tags.title || fallback.title,
    artist: tags.artist || fallback.artist,
    album: tags.album || '',
    taggedBpm: isFinite(bpm) && bpm > 40 && bpm < 250 ? bpm : null,
    taggedKey: tags.key || '',
  };
}
