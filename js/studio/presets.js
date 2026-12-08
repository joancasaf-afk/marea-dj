/*
 * Proyectos y bases de ritmo por género para el Estudio.
 * Cada base crea un proyecto completo: tempo, tonalidad, batería, bajo, acordes,
 * melodía, 4 escenas (Intro, Verso, Estribillo, Puente) y un arreglo listo para exportar.
 */
import { LANES, FX_LANES, STEPS, velFromChar } from './synth.js';
import { uid } from '../core/utils.js';

export const N_SCENES = 8;
export const SCALES = { minor: [0, 2, 3, 5, 7, 8, 10], major: [0, 2, 4, 5, 7, 9, 11] };
export const SCALE_NAMES = { minor: 'menor', major: 'mayor' };
export const ROOT_NAMES = ['Do', 'Do#', 'Re', 'Mib', 'Mi', 'Fa', 'Fa#', 'Sol', 'Lab', 'La', 'Sib', 'Si'];

export const TRACK_DEFS = [
  { id: 'drums', type: 'drums', name: 'Batería' },
  { id: 'bass', type: 'bass', name: 'Bajo' },
  { id: 'chords', type: 'chords', name: 'Acordes' },
  { id: 'lead', type: 'lead', name: 'Melodía' },
  { id: 'fx', type: 'fx', name: 'Efectos' },
];

export const INST_DEFAULTS = {
  bass: { wave: 'saw', cutoff: 0.35, reso: 1.2, attack: 0.003, decay: 0.25, sustain: 0.5, release: 0.06, envAmt: 2, glide: 0 },
  chords: { wave: 'pad', cutoff: 0.5, reso: 0.6, attack: 0.08, decay: 0.6, sustain: 0.6, release: 0.35, envAmt: 0.5 },
  lead: { wave: 'pluck', cutoff: 0.55, reso: 1, attack: 0.002, decay: 0.25, sustain: 0.2, release: 0.15, envAmt: 3, glide: 0 },
};

export function degreeNote(root, scale, deg, octave) {
  const sc = SCALES[scale] || SCALES.minor;
  const o = Math.floor(deg / 7);
  const d = ((deg % 7) + 7) % 7;
  return 12 * (octave + 1) + root + sc[d] + 12 * o;
}

export function emptyDrumClip(bars = 1) {
  return { bars, steps: Object.fromEntries(LANES.map((l) => [l, new Array(bars * STEPS).fill(0)])) };
}
export function emptyNoteClip(bars = 1) { return { bars, notes: [] }; }
export function emptyFxClip(bars = 4) {
  return { bars, steps: Object.fromEntries(FX_LANES.map((l) => [l, new Array(bars * STEPS).fill(0)])) };
}

/** Pone al día proyectos guardados con versiones anteriores (pista de efectos, sonidos nuevos). */
export function migrateProject(p) {
  for (const def of TRACK_DEFS) {
    if (!p.tracks.some((t) => t.id === def.id)) p.tracks.push({ ...def, vol: 0.8, mute: false, solo: false, inst: {} });
    if (!p.clips[def.id]) p.clips[def.id] = new Array(N_SCENES).fill(null);
  }
  for (const c of p.clips.drums) if (c) for (const l of LANES) if (!c.steps[l]) c.steps[l] = new Array(c.bars * STEPS).fill(0);
  for (const c of p.clips.fx) if (c) for (const l of FX_LANES) if (!c.steps[l]) c.steps[l] = new Array(c.bars * STEPS).fill(0);
  return p;
}

export function emptyProject(name = 'Canción nueva') {
  const clips = {};
  for (const t of TRACK_DEFS) clips[t.id] = new Array(N_SCENES).fill(null);
  return {
    id: uid(),
    name,
    bpm: 120,
    swing: 0,
    root: 9,
    scale: 'minor',
    kit: 'house',
    tracks: TRACK_DEFS.map((t) => ({ ...t, vol: t.type === 'fx' ? 0.7 : 0.8, mute: false, solo: false, inst: t.type === 'drums' || t.type === 'fx' ? {} : { ...INST_DEFAULTS[t.type] } })),
    clips,
    scenes: ['Intro', 'Verso', 'Estribillo', 'Puente', 'Escena 5', 'Escena 6', 'Escena 7', 'Escena 8'].map((name) => ({ name })),
    arrangement: [],
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
}

function drumClip(pattern, bars = 1) {
  const c = emptyDrumClip(bars);
  for (const lane of LANES) {
    const s = (pattern[lane] || '').replace(/\s/g, '');
    if (!s) continue;
    for (let i = 0; i < bars * STEPS; i++) c.steps[lane][i] = velFromChar(s[i % s.length]);
  }
  return c;
}

const triad = (g, deg, oct, seventh) => {
  const ds = seventh ? [0, 2, 4, 6] : [0, 2, 4];
  return ds.map((x) => degreeNote(g.root, g.scale, deg + x, oct));
};

function build(g) {
  const p = emptyProject(g.title);
  Object.assign(p, { bpm: g.bpm, swing: g.swing || 0, root: g.root, scale: g.scale, kit: g.kit, genre: g.id });
  for (const t of p.tracks) if (g.inst?.[t.type]) t.inst = { ...INST_DEFAULTS[t.type], ...g.inst[t.type] };
  const bars = g.prog.length;
  // acordes
  const chords = { bars, notes: [] };
  g.prog.forEach((deg, b) => {
    for (const [s, l] of g.chordRhythm) for (const n of triad(g, deg, g.chordOct ?? 4, g.seventh)) chords.notes.push({ s: b * 16 + s, n, l, v: 0.8 });
  });
  // bajo
  const bass = { bars, notes: [] };
  g.prog.forEach((deg, b) => {
    const root = degreeNote(g.root, g.scale, deg, g.bassOct ?? 1);
    for (const [s, l, off = 0] of g.bassRhythm) bass.notes.push({ s: b * 16 + s, n: root + off, l, v: 0.85 });
  });
  // melodía: motivo sobre notas del acorde de cada compás
  const lead = { bars, notes: [] };
  g.prog.forEach((deg, b) => {
    const rh = g.leadRhythm[b % g.leadRhythm.length];
    for (const [s, l, d] of rh) lead.notes.push({ s: b * 16 + s, n: degreeNote(g.root, g.scale, deg + d, g.leadOct ?? 5), l, v: 0.8 });
  });
  const full = drumClip(g.drums.full);
  const light = drumClip(g.drums.light);
  const brk = drumClip(g.drums.break || g.drums.light);
  const chorus = drumClip(g.drums.chorus || g.drums.full);
  p.clips.drums = [light, full, chorus, brk, null, null, null, null];
  p.clips.bass = [null, bass, structuredClone(bass), null, null, null, null, null];
  p.clips.chords = [structuredClone(chords), g.chordsInVerse ? structuredClone(chords) : null, chords, structuredClone(chords), null, null, null, null];
  p.clips.lead = [null, null, lead, structuredClone(lead), null, null, null, null];
  // efectos: subida al final de la intro, impacto (y bocina en géneros urbanos) al entrar el estribillo
  const fxIntro = emptyFxClip(bars);
  fxIntro.steps.fx_riser[(bars - 1) * 16] = 0.8;
  const fxChorus = emptyFxClip(bars);
  fxChorus.steps.fx_impact[0] = 0.9;
  if (g.horn) fxChorus.steps.fx_horn[0] = 0.8;
  const fxBridge = emptyFxClip(bars);
  fxBridge.steps.fx_reverse[(bars - 1) * 16 + 8] = 0.8;
  if (g.ey) fxChorus.steps.fx_ey[(bars - 1) * 16 + 12] = 0.8;
  p.clips.fx = [fxIntro, null, fxChorus, fxBridge, null, null, null, null];
  const ph = bars; // las frases duran múltiplos de la progresión
  p.arrangement = [
    { scene: 0, bars: ph * 2 }, { scene: 1, bars: ph * 4 }, { scene: 2, bars: ph * 4 },
    { scene: 3, bars: ph * 2 }, { scene: 2, bars: ph * 4 }, { scene: 1, bars: ph * 2 },
  ];
  return p;
}

const MOTIF_A = [[[0, 2, 4], [3, 2, 2], [6, 3, 0], [10, 2, 2], [12, 4, 4]], [[0, 3, 2], [4, 2, 4], [8, 4, 7], [14, 2, 4]]];
const MOTIF_SPARSE = [[[0, 4, 4], [8, 6, 2]], [[0, 3, 7], [6, 2, 4], [10, 6, 2]]];
const MOTIF_16 = [[[0, 1, 0], [2, 1, 7], [3, 1, 0], [6, 1, 4], [8, 1, 0], [10, 1, 7], [11, 1, 2], [14, 1, 4]]];

export const GENRES = [
  {
    id: 'reggaeton', title: 'Base de reguetón', label: 'Reguetón', bpm: 95, root: 9, scale: 'minor', kit: '808',
    drums: {
      full: { kick: 'x...x...x...x...', snare: '...x..x....x..x.', hat: 'o.o.o.o.o.o.o.o.', rim: '......x.......x.', guiro: 'x.o.x.o.x.o.x.o.', shaker: '.o.o.o.o.o.o.o.o' },
      light: { snare: '...x..x....x..x.', hat: 'o.o.o.o.o.o.o.o.', shaker: '.o.o.o.o.o.o.o.o' },
      break: { rim: '...x..x....x..x.', hat: 'o...o...o...o...', guiro: 'x.o.x.o.x.o.x.o.' },
      chorus: { kick: 'x...x...x...x...', snare: '...x..x....x..x.', clap: '...x..x....x..x.', hat: 'oxoxoxoxoxoxoxox', rim: '......x.......x.', guiro: 'x.o.x.o.x.o.x.o.', timbal: '..............xx', timbalLo: '............x...' },
    },
    horn: true,
    ey: true,
    prog: [0, 5, 2, 6],
    bassRhythm: [[0, 3], [3, 3], [6, 2], [8, 3], [11, 3], [14, 2]],
    chordRhythm: [[0, 16]],
    leadRhythm: MOTIF_A,
    inst: {
      bass: { wave: '808', cutoff: 0.55, attack: 0.002, decay: 0.5, sustain: 0.7, release: 0.08, glide: 0.25 },
      chords: { wave: 'pad', cutoff: 0.42, attack: 0.25, release: 0.5 },
      lead: { wave: 'pluck', cutoff: 0.5, decay: 0.3 },
    },
  },
  {
    id: 'perreo', title: 'Base de perreo', label: 'Perreo', bpm: 100, root: 1, scale: 'minor', kit: '808',
    drums: {
      full: { kick: 'x...x...x...x...', snare: '...x..x....x..x.', clap: '...x..x....x..x.', hat: 'oxoxoxoxoxoxoxox', rim: '......x.......x.', guiro: 'x.o.x.o.x.o.x.o.', timbal: '..............xx' },
      light: { snare: '...x..x....x..x.', rim: '...x..x....x..x.', shaker: '.o.o.o.o.o.o.o.o' },
      break: { rim: '...x..x....x..x.', guiro: 'x.o.x.o.x.o.x.o.', snap: '....x.......x...' },
      chorus: { kick: 'x...x...x...x...', snare: '...x..x....x..x.', clap: '...x..x....x..x.', hat: 'XoxoXoxoXoxoXoxo', rim: '......x.......x.', guiro: 'x.o.x.o.x.o.x.o.', timbal: '..........x.x.xx', timbalLo: '............x...', cowbell: 'x.......x.......' },
    },
    prog: [0, 5, 2, 6],
    bassRhythm: [[0, 3], [3, 3], [6, 2], [8, 3], [11, 3], [14, 2]],
    chordRhythm: [[0, 2], [3, 2], [6, 2], [8, 2], [11, 2], [14, 2]],
    chordsInVerse: true,
    leadRhythm: [[[0, 1, 4], [2, 1, 4], [3, 2, 2], [6, 2, 4], [8, 1, 7], [10, 2, 4], [12, 3, 2]], [[0, 2, 2], [3, 2, 4], [6, 3, 0], [10, 2, 2], [12, 4, 0]]],
    horn: true,
    ey: true,
    inst: {
      bass: { wave: '808', cutoff: 0.65, attack: 0.002, decay: 0.45, sustain: 0.75, release: 0.08, glide: 0.3 },
      chords: { wave: 'supersaw', cutoff: 0.5, reso: 0.8, attack: 0.002, decay: 0.18, sustain: 0.2, release: 0.12, envAmt: 2 },
      lead: { wave: 'vox', attack: 0.005, decay: 0.3, sustain: 0.5, release: 0.1 },
    },
  },
  {
    id: 'romantico', title: 'Base de reguetón romántico', label: 'Reguetón romántico', bpm: 88, root: 4, scale: 'minor', kit: '808',
    drums: {
      full: { kick: 'x.......x.......', rim: '...x..x....x..x.', hat: 'o.o.o.o.o.o.o.o.', shaker: '.o.o.o.o.o.o.o.o' },
      light: { rim: '...x..x....x..x.', shaker: '.o.o.o.o.o.o.o.o' },
      break: { shaker: '.o.o.o.o.o.o.o.o', snap: '....x.......x...' },
      chorus: { kick: 'x...x...x...x...', snare: '...x..x....x..x.', hat: 'o.o.o.o.o.o.o.o.', shaker: '.o.o.o.o.o.o.o.o', crash: 'x...............' },
    },
    prog: [0, 5, 2, 6],
    bassRhythm: [[0, 6], [6, 2], [8, 6], [14, 2]],
    chordRhythm: [[0, 2], [2, 2], [4, 2], [6, 2], [8, 2], [10, 2], [12, 2], [14, 2]],
    chordOct: 3,
    chordsInVerse: true,
    leadRhythm: MOTIF_SPARSE,
    inst: {
      bass: { wave: '808', cutoff: 0.45, decay: 0.7, sustain: 0.7, glide: 0.2 },
      chords: { wave: 'guitar', attack: 0.002, decay: 1.2, sustain: 0.4, release: 0.3 },
      lead: { wave: 'piano', attack: 0.002, decay: 1.2, sustain: 0.3, release: 0.4 },
    },
  },
  {
    id: 'dembow', title: 'Base de dembow dominicano', label: 'Dembow dominicano', bpm: 122, root: 7, scale: 'minor', kit: '808',
    drums: {
      full: { kick: 'x...x...x...x...', snare: '...x..x....x..x.', hat: 'x.x.x.x.x.x.x.x.', conga: 'x..x..x.x..x..x.', cowbell: 'x.x.x.x.x.x.x.x.', guiro: 'x.o.x.o.x.o.x.o.' },
      light: { conga: 'x..x..x.x..x..x.', hat: 'x.x.x.x.x.x.x.x.' },
      break: { conga: 'x..x..x.x..x..x.', bongo: '..x...x...x...xx', timbal: '..............xx' },
      chorus: { kick: 'x...x...x...x...', snare: '...x..x....x..x.', clap: '...x..x....x..x.', hat: 'x.x.x.x.x.x.x.x.', conga: 'x..x..x.x..x..x.', cowbell: 'x.x.x.x.x.x.x.x.', timbal: '..........x.x.xx' },
    },
    prog: [0, 0, 5, 6],
    bassRhythm: [[0, 2], [3, 2], [6, 2], [8, 2], [11, 2], [14, 2]],
    chordRhythm: [[0, 1], [3, 1], [6, 1], [8, 1], [11, 1], [14, 1]],
    leadRhythm: MOTIF_16,
    horn: true,
    ey: true,
    inst: {
      bass: { wave: '808', cutoff: 0.7, decay: 0.25, sustain: 0.4, glide: 0.1 },
      chords: { wave: 'brass', cutoff: 0.55, attack: 0.01, decay: 0.2, sustain: 0.3, release: 0.08, envAmt: 1.5 },
      lead: { wave: 'flute', attack: 0.01, decay: 0.3, sustain: 0.6 },
    },
  },
  {
    id: 'house', title: 'Base house', label: 'House', bpm: 124, root: 0, scale: 'minor', kit: 'house',
    drums: {
      full: { kick: 'x...x...x...x...', clap: '....x.......x...', hat: 'o.X.o.X.o.X.o.X.', perc: '...x.....x....x.' },
      light: { kick: 'x...x...x...x...', hat: '..x...x...x...x.' },
      break: { hat: 'o.x.o.x.o.x.o.x.', clap: '....x.......x...' },
      chorus: { kick: 'x...x...x...x...', clap: '....x.......x...', hat: 'o.X.o.X.o.X.o.X.', open: '..x...x...x...x.', perc: '...x.....x....x.' },
    },
    prog: [0, 5, 3, 4],
    bassRhythm: [[2, 2], [6, 2], [10, 2], [14, 2]],
    chordRhythm: [[3, 2], [10, 3]],
    seventh: true,
    chordsInVerse: true,
    leadRhythm: MOTIF_SPARSE,
    inst: { bass: { wave: 'saw', cutoff: 0.32, envAmt: 2.5 }, chords: { wave: 'keys', attack: 0.002, decay: 0.5, sustain: 0.2, release: 0.2 }, lead: { wave: 'bell' } },
  },
  {
    id: 'techno', title: 'Base techno', label: 'Techno', bpm: 130, root: 4, scale: 'minor', kit: 'techno',
    drums: {
      full: { kick: 'x...x...x...x...', clap: '....o.......o...', hat: 'o.o.o.o.o.o.o.o.', open: '..x...x...x...x.', perc: 'x..x..x..x..x.x.' },
      light: { kick: 'x...x...x...x...', hat: 'o.o.o.o.o.o.o.o.' },
      break: { open: '..x...x...x...x.', perc: 'x..x..x..x..x.x.' },
    },
    prog: [0, 0, 0, 5],
    bassRhythm: [[1, 1], [2, 1], [3, 1], [5, 1], [6, 1], [7, 1], [9, 1], [10, 1], [11, 1], [13, 1], [14, 1], [15, 1]],
    chordRhythm: [[0, 3]],
    leadRhythm: MOTIF_16,
    leadOct: 4,
    inst: { bass: { wave: 'saw', cutoff: 0.22, reso: 1.6, envAmt: 3, decay: 0.12 }, chords: { wave: 'pad', cutoff: 0.35, attack: 0.002, decay: 0.3, sustain: 0.1 }, lead: { wave: 'acid', cutoff: 0.3, reso: 3.5, envAmt: 4, decay: 0.15 } },
  },
  {
    id: 'hiphop', title: 'Base hip hop', label: 'Hip hop', bpm: 90, swing: 0.18, root: 2, scale: 'minor', kit: 'acoustic',
    drums: {
      full: { kick: 'x......x..x.....', snare: '....x.......x...', hat: 'x.x.x.x.x.x.x.x.' },
      light: { hat: 'x.x.x.x.x.x.x.x.', perc: '....x.......x...' },
      break: { kick: 'x.........x.....', hat: 'x...x...x...x...' },
    },
    prog: [0, 3, 5, 4],
    bassRhythm: [[0, 6], [7, 3], [10, 5]],
    chordRhythm: [[0, 8], [8, 8]],
    seventh: true,
    chordsInVerse: true,
    leadRhythm: MOTIF_SPARSE,
    inst: { bass: { wave: 'sine', decay: 0.6, sustain: 0.8 }, chords: { wave: 'keys', attack: 0.003, decay: 1.2, sustain: 0.3, release: 0.3 }, lead: { wave: 'bell', decay: 0.6 } },
  },
  {
    id: 'trap', title: 'Base trap', label: 'Trap', bpm: 140, root: 6, scale: 'minor', kit: '808',
    drums: {
      full: { kick: 'x.........x.....', clap: '........x.......', hat: 'xoxoxoxoxoxoxxxx', open: '' },
      light: { hat: 'x.x.x.x.x.x.x.x.', clap: '........x.......' },
      break: { hat: 'xoxoxoxoxoxoxxxx' },
      chorus: { kick: 'x......x..x.....', clap: '........x.......', snare: '........x.......', hat: 'xoxoxoxoxoxoxxxx', perc: '.......x.......x' },
    },
    prog: [0, 0, 5, 6],
    bassRhythm: [[0, 6], [7, 3], [10, 6]],
    chordRhythm: [[0, 16]],
    leadRhythm: MOTIF_SPARSE,
    inst: { bass: { wave: '808', cutoff: 0.7, decay: 0.9, sustain: 0.8, release: 0.1, glide: 0.4 }, chords: { wave: 'pad', cutoff: 0.32, attack: 0.3, release: 0.6 }, lead: { wave: 'bell', decay: 0.5 } },
  },
  {
    id: 'pop', title: 'Base pop', label: 'Pop', bpm: 110, root: 7, scale: 'major', kit: 'acoustic',
    drums: {
      full: { kick: 'x.......x.x.....', snare: '....x.......x...', hat: 'x.x.x.x.x.x.x.x.' },
      light: { kick: 'x.......x.......', hat: 'x...x...x...x...' },
      break: { hat: 'x.x.x.x.x.x.x.x.', clap: '....x.......x...' },
      chorus: { kick: 'x.......x.x.....', snare: '....x.......x...', clap: '....x.......x...', hat: 'x.x.x.x.x.x.x.x.', open: '..............x.' },
    },
    prog: [0, 4, 5, 3],
    bassRhythm: [[0, 2], [2, 2], [4, 2], [6, 2], [8, 2], [10, 2], [12, 2], [14, 2]],
    chordRhythm: [[0, 4], [4, 4], [8, 4], [12, 4]],
    chordsInVerse: true,
    leadRhythm: MOTIF_A,
    inst: { bass: { wave: 'square', cutoff: 0.28, decay: 0.3, envAmt: 1 }, chords: { wave: 'keys', attack: 0.003, decay: 0.8, sustain: 0.3 }, lead: { wave: 'pluck', cutoff: 0.6 } },
  },
  {
    id: 'disco', title: 'Base disco funk', label: 'Disco / Funk', bpm: 118, root: 4, scale: 'minor', kit: 'house',
    drums: {
      full: { kick: 'x...x...x...x...', snare: '....x.......x...', hat: 'x.x.x.x.x.x.x.x.', open: '..x...x...x...x.' },
      light: { hat: 'x.x.x.x.x.x.x.x.', open: '..x...x...x...x.' },
      break: { kick: 'x...x...x...x...', perc: 'x..x..x...x..x..' },
    },
    prog: [0, 3, 0, 4],
    bassRhythm: [[0, 1, 0], [2, 1, 12], [4, 1, 0], [6, 1, 12], [8, 1, 0], [10, 1, 12], [12, 1, 0], [14, 1, 12]],
    chordRhythm: [[2, 2], [6, 2], [10, 2], [14, 2]],
    seventh: true,
    chordsInVerse: true,
    leadRhythm: MOTIF_A,
    inst: { bass: { wave: 'saw', cutoff: 0.4, decay: 0.15, sustain: 0.3, envAmt: 2 }, chords: { wave: 'keys', attack: 0.002, decay: 0.25, sustain: 0.1 }, lead: { wave: 'square', cutoff: 0.5, decay: 0.3, sustain: 0.4 } },
  },
  {
    id: 'dnb', title: 'Base drum & bass', label: 'Drum & Bass', bpm: 174, root: 5, scale: 'minor', kit: 'acoustic',
    drums: {
      full: { kick: 'x.........x.....', snare: '....x.......x...', hat: 'x.x.x.x.x.x.x.x.', perc: '..x.......x...x.' },
      light: { hat: 'x.x.x.x.x.x.x.x.' },
      break: { snare: '....x.......x...', hat: 'x.x.x.x.x.x.x.x.' },
    },
    prog: [0, 5, 3, 4],
    bassRhythm: [[0, 10], [10, 6]],
    chordRhythm: [[0, 16]],
    leadRhythm: MOTIF_SPARSE,
    inst: { bass: { wave: 'sine', decay: 1, sustain: 0.9 }, chords: { wave: 'pad', cutoff: 0.4, attack: 0.4, release: 0.8 }, lead: { wave: 'bell' } },
  },
  {
    id: 'lofi', title: 'Base lo-fi', label: 'Lo-fi', bpm: 80, swing: 0.28, root: 5, scale: 'major', kit: 'acoustic',
    drums: {
      full: { kick: 'x......x.x......', snare: '....x.......x...', hat: 'o.x.o.x.o.x.o.x.' },
      light: { hat: 'o.x.o.x.o.x.o.x.' },
      break: { kick: 'x.........x.....', hat: 'o...o...o...o...' },
    },
    prog: [1, 4, 0, 5],
    bassRhythm: [[0, 7], [8, 6]],
    chordRhythm: [[0, 16]],
    seventh: true,
    chordsInVerse: true,
    leadRhythm: MOTIF_SPARSE,
    inst: { bass: { wave: 'sine', decay: 0.8, sustain: 0.6 }, chords: { wave: 'keys', attack: 0.004, decay: 1.6, sustain: 0.4, release: 0.5 }, lead: { wave: 'keys', decay: 0.8 } },
  },
];

export function genreProject(id) {
  const g = GENRES.find((x) => x.id === id);
  return g ? build(g) : emptyProject();
}
