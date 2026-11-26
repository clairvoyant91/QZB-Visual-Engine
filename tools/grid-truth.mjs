// Pseudo-Referenz ohne Stems: Track allein analysieren, Raster (BPM, Phase, die 1) global aus allen erkannten
// Kicks/Snares im Drop schätzen (Mehrheit über den ganzen Track) und im stems-truth-Format speichern.
// Zweck: DJ-Mix-Test (analysis-harness --wav a --truth a.json --wav b --truth b.json …) – misst, wie viel ein Mix
// gegenüber dem Einzel-Track verliert. Keine echte Ground Truth: Kick/Snare-Events sind die der Analyse.
//   node tools/grid-truth.mjs track.wav [--out track.json] [--file prototypes/phase2.html]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadEngine, readAudio, fitGrid } from './lib.mjs';
const args = process.argv.slice(2);
const val = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const FILE = val('file', fileURLToPath(new URL('../prototypes/phase2.html', import.meta.url)));
const wav = args.find(a => !a.startsWith('--') && /\.(wav|mp3|flac|aif+)$/i.test(a));
const { CONFIG, QZBCore, Analyzer, processorOptions } = loadEngine(FILE);
const w = readAudio(wav), an = new Analyzer(w.sr, CONFIG), core = new QZBCore(processorOptions(CONFIG), w.sr);
core.post = m => an.push(m.frame, m.data);
const ev = [], bl = CONFIG.blockSize, bpms = [];
for (let f = 0; f + bl <= w.L.length; f += bl) {
  core.process([w.L.subarray(f, f + bl), w.R.subarray(f, f + bl)], f);
  for (const e of an.events) if (!e.predicted && ['kick', 'snare', 'breakSnare', 'hat'].includes(e.type)) ev.push({ t: e.t, type: e.type === 'breakSnare' ? 'ghost' : e.type, state: an.state, locked: an.locked });
  an.events.length = 0;
  if (an.locked && an.state === 'DROP' && f % (bl * 94) === 0) bpms.push(an.bpm);
}
bpms.sort((a, b) => a - b);
const bpm0 = bpms[bpms.length >> 1] || 174;
const inDrop = ev.filter(e => e.locked && e.state === 'DROP');
const grid = fitGrid(inDrop.filter(e => e.type === 'kick'), inDrop.filter(e => e.type === 'snare'), Math.round(bpm0 * 10) / 10);
const beat = grid.beat, bar = 4 * beat, len = w.L.length / w.sr, bars = [];
for (let b = Math.floor(-grid.down / bar) - 1; grid.down + b * bar < len; b++) {
  const t0 = grid.down + b * bar, inBar = ev.filter(e => e.t >= t0 - 0.02 && e.t < t0 + bar - 0.02);
  const nK = inBar.filter(e => e.type === 'kick').length, nS = inBar.filter(e => e.type === 'snare').length;
  if (t0 + bar < 0) continue;
  bars.push({ bar: b, t: +t0.toFixed(4), kick: nK, snare: nS, drums: nK >= 1 && nS >= 1 });
}
const out = { source: { analysis: path.basename(wav), pseudo: true }, offsetS: 0, bpm: +grid.bpm.toFixed(3), beat, downbeatT: +grid.down.toFixed(5), coherence: grid.coherence, bars, events: ev.map(({ t, type }) => ({ t, type })) };
const of = val('out', wav.replace(/\.[^.]+$/, '') + '.grid.json'); fs.writeFileSync(of, JSON.stringify(out));
console.log(`${path.basename(wav)}: BPM ${grid.bpm.toFixed(3)} · erste 1 ${grid.down.toFixed(3)} s · Takte mit Drums ${bars.filter(b => b.drums).length}/${bars.length} → ${of}`);
