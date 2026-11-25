// Batch-Analyse fertiger Tracks ohne Ground Truth (WAV, mit ffmpeg auch MP3/FLAC).
//   node tools/analysis-batch.mjs track1.wav track2.mp3 … [--out report.html] [--json out.json] [--file prototypes/phase1.html]
// Selbsttest-Metriken: Lock-Zeit, BPM-Stabilität, PLL-Phasenfehler, Trefferquote der Grid-Vorhersagen,
// Downbeat-Wechsel, Halftime-Anteil, Struktur-Zeitleiste, Drum-Dichte, Bass-Bewegung, Wobble.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadEngine, readAudio } from './lib.mjs';

const args = process.argv.slice(2);
const val = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const FILE = val('file', fileURLToPath(new URL('../prototypes/phase1.html', import.meta.url)));
const skip = new Set(['--out', '--json', '--file'].flatMap(k => { const i = args.indexOf(k); return i >= 0 ? [i, i + 1] : []; }));
const tracks = args.filter((a, i) => !skip.has(i) && !a.startsWith('--'));
if (!tracks.length) { console.log('Aufruf: node tools/analysis-batch.mjs track.wav … [--out report.html]'); process.exit(1); }
const { CONFIG, QZBCore, Analyzer, processorOptions } = loadEngine(FILE);

const STEP = 0.25;
function analyse(file) {
  const { L, R, sr } = readAudio(file);
  const an = new Analyzer(sr, CONFIG), core = new QZBCore(processorOptions(CONFIG), sr);
  const events = [], samples = [];
  core.post = m => an.push(m.frame, m.data);
  const bl = CONFIG.blockSize, every = Math.round(STEP * sr / bl), t0 = Date.now();
  let downSwitch = 0, lastDown = 0, lastHT = false, k = 0; const bias = {}, grid = [];
  for (let f = 0; f + bl <= L.length; f += bl) {
    core.process([L.subarray(f, f + bl), R.subarray(f, f + bl)], f);
    if (an.events.length) {
      for (const e of an.events) if (an.locked && !e.predicted && (e.type === 'kick' || e.type === 'snare') && an.state === 'DROP') {
        const pos = an.beatPos(e.t), err = (pos - Math.round(pos)) * an.P * 1000; if (Math.abs(err) < 0.15 * an.P * 1000) (bias[e.type] = bias[e.type] || []).push(err);
      }
      for (const e of an.events) if (an.locked && an.state === 'DROP' && ['kick', 'snare', 'breakSnare', 'hat'].includes(e.type)) {
        const bp = (an.beatPos(e.t) - an.down) / 4, bar = Math.floor(bp), x = (bp - bar) * 16, sl = Math.round(x);
        if (Math.abs(x - sl) < 0.35) grid.push({ bar, sl: sl % 16, type: e.type, ht: an.halftime });
      }
      events.push(...an.events); an.events.length = 0;
    }
    if (++k % every === 0) {
      const t = f / sr, bus = an.getBus(t);
      if (an.locked && (an.down !== lastDown || an.halftime !== lastHT)) { downSwitch++; lastDown = an.down; lastHT = an.halftime; }
      samples.push({ t, bpm: an.bpm, locked: an.locked, state: an.state, ht: an.halftime, phErr: an.phaseErr * 1000,
        bar: bus.clock.barIndex, sub: bus.continuous.sub, harm: an.harmLevel, rms: bus.continuous.rms,
        wob: an.wobbleConf > CONFIG.wobble.minConf ? an.wobbleDiv : 0 });
    }
  }
  const dur = L.length / sr, cpu = (Date.now() - t0) / 1000;
  const locked = samples.filter(s => s.locked);
  const bpms = locked.map(s => s.bpm).sort((a, b) => a - b), q = (a, p) => a.length ? a[Math.floor(p * (a.length - 1))] : NaN;
  const drop = locked.filter(s => s.state === 'DROP');
  const ph = drop.map(s => s.phErr).sort((a, b) => a - b);
  const ps = an.predStats;
  // Struktur-Segmente
  const segs = []; for (const s of samples) { const last = segs[segs.length - 1]; if (!last || last.state !== s.state) segs.push({ state: s.state, t0: s.t, bar: s.bar }); }
  const cnt = ty => events.filter(e => e.type === ty && !e.predicted).length;
  // DnB-Grammatik als Selbsttest: pro Drop-Takt Snare auf 2+4 (Halftime 3), Kick auf der 1, Ghosts/Hats pro Takt
  const bars = new Map(); for (const g of grid) { if (!bars.has(g.bar)) bars.set(g.bar, []); bars.get(g.bar).push(g); }
  let bb = 0, k1 = 0, gh = 0, hh = 0, nb = 0;
  for (const [, L] of bars) {
    if (L.length < 3) continue; nb++;
    const ht = L[0].ht, has = (ty, sl) => L.some(g => g.type === ty && g.sl === sl);
    if (ht ? has('snare', 8) : has('snare', 4) && has('snare', 12)) bb++;
    if (has('kick', 0)) k1++;
    gh += L.filter(g => g.type === 'breakSnare').length; hh += L.filter(g => g.type === 'hat').length;
  }
  const gram = { bars: nb, backbeat: nb ? bb / nb : NaN, kickOne: nb ? k1 / nb : NaN, ghostPerBar: nb ? gh / nb : NaN, hatPerBar: nb ? hh / nb : NaN };
  return {
    name: path.basename(file), dur, sr, cpu,
    lockS: locked.length ? locked[0].t : NaN, bpmMed: q(bpms, 0.5), bpmP05: q(bpms, 0.05), bpmP95: q(bpms, 0.95), bpmFinal: an.bpm,
    phaseMed: q(ph, 0.5), phase90: q(ph, 0.9), phaseOk: ph.length ? ph.filter(x => x < 5).length / ph.length : NaN,
    pred: { ...ps, rate: ps.sent ? ps.hit / ps.sent : NaN }, downSwitch, gram,
    bias: Object.fromEntries(Object.entries(bias).map(([k, a]) => { a.sort((x, y) => x - y); return [k, { med: q(a, 0.5), iqr: q(a, 0.75) - q(a, 0.25), n: a.length }]; })),
    htShare: drop.length ? drop.filter(s => s.ht).length / drop.length : 0,
    counts: { kick: cnt('kick'), snare: cnt('snare'), breakSnare: cnt('breakSnare'), hat: cnt('hat'), bass: cnt('bass'), fill: cnt('fill'), pred: events.filter(e => e.predicted).length },
    segs, events: events.filter(e => ['kick', 'snare', 'breakSnare', 'bass', 'fill', 'drop', 'breakdownStart', 'buildStart'].includes(e.type)).map(e => ({ t: +e.t.toFixed(3), type: e.type, p: e.predicted ? 1 : 0 })),
    samples: samples.map(s => ({ t: +s.t.toFixed(2), st: s.state[0], ht: s.ht ? 1 : 0, ph: +s.phErr.toFixed(1), sub: +s.sub.toFixed(2), harm: +s.harm.toFixed(2), rms: +s.rms.toFixed(2), wob: s.wob, bpm: +s.bpm.toFixed(2) })),
  };
}

const mmss = t => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
const results = [];
for (const f of tracks) {
  const r = analyse(f); results.push(r);
  console.log(`\n== ${r.name}  (${mmss(r.dur)}, ${r.sr} Hz, CPU ${r.cpu.toFixed(1)} s)`);
  console.log(`BPM Median ${r.bpmMed.toFixed(2)} (p5 ${r.bpmP05.toFixed(2)} … p95 ${r.bpmP95.toFixed(2)}), Lock ${r.lockS.toFixed(1)} s`);
  console.log(`PLL-Phasenfehler im Drop: Median ${r.phaseMed.toFixed(1)} ms, p90 ${r.phase90.toFixed(1)} ms, < 5 ms in ${(r.phaseOk * 100).toFixed(0)} %`);
  console.log(`Vorhersagen ${r.pred.sent}, bestätigt ${(r.pred.rate * 100).toFixed(0)} %, verfehlt ${r.pred.miss} · Downbeat/Halftime-Wechsel ${r.downSwitch} · Halftime-Anteil im Drop ${(r.htShare * 100).toFixed(0)} %`);
  console.log(`Raster-Versatz (signiert, Median): ${Object.entries(r.bias).map(([k, b]) => `${k} ${b.med.toFixed(1)} ms (IQR ${b.iqr.toFixed(1)}, n ${b.n})`).join(' · ')}`);
  console.log(`Grammatik (Drop-Takte ${r.gram.bars}): Snare auf Backbeat ${(r.gram.backbeat * 100).toFixed(0)} % · Kick auf der 1 ${(r.gram.kickOne * 100).toFixed(0)} % · Ghosts/Takt ${r.gram.ghostPerBar.toFixed(1)} · Hats/Takt ${r.gram.hatPerBar.toFixed(1)}`);
  console.log(`Events: Kick ${r.counts.kick}, Snare ${r.counts.snare}, Break-Snare ${r.counts.breakSnare}, Hat ${r.counts.hat}, Bass ${r.counts.bass}, Fill ${r.counts.fill}, vorhergesagt ${r.counts.pred}`);
  console.log('Struktur: ' + r.segs.map(s => `${s.state}@${mmss(s.t0)}`).join(' → '));
}
if (val('json')) fs.writeFileSync(val('json'), JSON.stringify(results));
if (val('out')) {
  const tpl = fs.readFileSync(fileURLToPath(new URL('./batch-report.template.html', import.meta.url)), 'utf8');
  const data = JSON.stringify(results).replace(/</g, '\\u003c');
  fs.writeFileSync(val('out'), tpl.replace('/*__DATA__*/[]', data));
  console.log('\nReport: ' + val('out'));
}
