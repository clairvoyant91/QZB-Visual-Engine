// Offline-Test der Analyse gegen das synthetische Testsignal (Ground Truth).
// Aufruf: node tools/analysis-harness.mjs [prototypes/phase0.html] [--loops 2.2] [--sr 48000] [--noise 0] [--verbose]
// Lädt DSP-Kern, Analyse und Testsignal direkt aus der HTML-Datei – kein Build, keine Kopie des Codes.
import fs from 'node:fs';
import vm from 'node:vm';

const args = process.argv.slice(2);
const file = args.find(a => a.endsWith('.html')) || new URL('../prototypes/phase0.html', import.meta.url).pathname;
const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? Number(args[i + 1]) : d; };
const LOOPS = opt('loops', 2.2), SR = opt('sr', 48000), NOISE = opt('noise', 0), VERBOSE = args.includes('--verbose');

const html = fs.readFileSync(file, 'utf8');
const grab = id => { const m = html.match(new RegExp(`<script id="${id}"[^>]*>([\\s\\S]*?)</script>`)); if (!m) throw new Error('script ' + id); return m[1]; };
const ctx = vm.createContext({ console });
vm.runInContext(grab('cfg') + grab('dsp') + grab('analysis') + grab('testsignal') +
  '\nglobalThis.X = { CONFIG, BAND_NAMES, QZBCore, Analyzer, genTestSignal, processorOptions };', ctx);
const { CONFIG, QZBCore, Analyzer, genTestSignal, processorOptions } = ctx.X;

const { L, R, truth } = genTestSignal(SR);
const len = L.length, total = Math.round(len * LOOPS);
const an = new Analyzer(SR, CONFIG);
const core = new QZBCore(processorOptions(CONFIG), SR);
core.post = m => an.push(m.frame, m.data);
const bl = CONFIG.blockSize, bufL = new Float32Array(bl), bufR = new Float32Array(bl);
let seed = 7; const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296 * 2 - 1; };
const events = [], clockLog = [];
const t0 = Date.now();
for (let f = 0; f + bl <= total; f += bl) {
  for (let i = 0; i < bl; i++) { const j = (f + i) % len; bufL[i] = L[j] + NOISE * rnd(); bufR[i] = R[j] + NOISE * rnd(); }
  core.process([bufL, bufR], f);
  if (an.events.length) { events.push(...an.events); an.events.length = 0; }
  if (f % (bl * 94) === 0) {
    const t = f / SR, w = x => x - Math.round(x);
    clockLog.push({ t, bpm: an.bpm, locked: an.locked, state: an.state, str: an.strength,
      phErr: w(an.beatPos(t) - t / truth.beat), barErr: w(an.barPos(t) - t / truth.bar) });
  }
}
const cpu = (Date.now() - t0) / 1000;

// Ground Truth über alle Loops ausrollen
const T = truth.length, beat = truth.beat;
const gt = [];
for (let k = 0; k * T < total / SR; k++) for (const e of truth.events) { const t = e.t + k * T; if (t < total / SR) gt.push({ ...e, t }); }

const SKIP = 4;   // Einschwingzeit
const TOL = 0.03;
function pr(detTypes, gtTypes) {
  const D = events.filter(e => detTypes.includes(e.type) && e.t > SKIP);
  const G = gt.filter(e => gtTypes.includes(e.type) && e.t > SKIP);
  const used = new Set(); let tp = 0, errs = [];
  for (const g of G) {
    let bi = -1, bd = TOL;
    D.forEach((d, i) => { const dd = Math.abs(d.t - g.t); if (dd < bd && !used.has(i)) { bd = dd; bi = i; } });
    if (bi >= 0) { used.add(bi); tp++; errs.push(D[bi].t - g.t); }
  }
  const P = D.length ? tp / D.length : 0, Rc = G.length ? tp / G.length : 0;
  const mean = errs.length ? errs.reduce((a, b) => a + b, 0) / errs.length : 0;
  return { det: D.length, gt: G.length, tp, precision: P, recall: Rc, f1: P + Rc ? 2 * P * Rc / (P + Rc) : 0, meanOffMs: mean * 1000 };
}
const fmt = r => `P ${(r.precision * 100).toFixed(1)}%  R ${(r.recall * 100).toFixed(1)}%  F1 ${(r.f1 * 100).toFixed(1)}%  (det ${r.det} / gt ${r.gt}, Offset ${r.meanOffMs.toFixed(1)} ms)`;

// Phase/Downbeat: Clock zur jeweiligen Zeit gegen das echte Raster (online gemessen, ~250 ms Raster)
const lockedLog = clockLog.filter(c => c.locked && c.t > SKIP);
const ph = lockedLog.map(c => c.phErr), barP = lockedLog.map(c => c.barErr);

const bpmFinal = an.bpm;
const kick = pr(['kick'], ['kick']);
const snareAll = pr(['snare', 'breakSnare'], ['snare', 'ghost']);
const snareMain = pr(['snare'], ['snare']);
// Hats, die mit Kick/Snare zusammenfallen, sind absichtlich unterdrückt → aus der Truth nehmen
const drumT = gt.filter(e => e.type !== 'hat').map(e => e.t);
for (const e of gt) if (e.type === 'hat' && drumT.some(t => Math.abs(t - e.t) < 0.03)) e.type = 'hatMasked';
const hat = pr(['hat'], ['hat']);

console.log(`Datei: ${file}`);
console.log(`Signal: ${(total / SR).toFixed(1)} s @ ${SR} Hz, Rauschen ${NOISE}, CPU ${cpu.toFixed(2)} s (${(total / SR / cpu).toFixed(0)}× Echtzeit)`);
console.log(`BPM final ${bpmFinal.toFixed(3)} (Soll ${truth.bpm}), Strength ${an.strength.toFixed(3)}, locked ${an.locked}, Halftime ${an.halftime}`);
const lockAt = clockLog.find(c => c.locked); console.log(`Lock nach ${lockAt ? lockAt.t.toFixed(2) + ' s' : '–'}`);
const absMs = a => (a.reduce((s, x) => s + Math.abs(x), 0) / a.length * beat * 1000).toFixed(1);
console.log(`Phasenfehler (online): Ø ${absMs(ph)} ms, max ${(Math.max(...ph.map(Math.abs)) * beat * 1000).toFixed(1)} ms`);
console.log(`Downbeat: Ø Abweichung ${absMs(barP.map(x => x * 4))} ms, korrekt in ${(barP.filter(x => Math.abs(x) < 0.05).length / barP.length * 100).toFixed(0)}% der Takte`);
console.log('Kick        ' + fmt(kick));
console.log('Snare main  ' + fmt(snareMain));
console.log('Snare alle  ' + fmt(snareAll));
console.log('Hats        ' + fmt(hat));

const struct = events.filter(e => ['drop', 'breakdownStart', 'buildStart'].includes(e.type));
console.log('Struktur (ist → soll):');
for (const e of struct) {
  const loopT = e.t % T, bar = loopT / truth.bar;
  console.log(`  ${e.type.padEnd(15)} ${e.t.toFixed(2)} s  = Takt ${bar.toFixed(2)} im Loop`);
}
console.log(`  soll: breakdownStart Takt 16, buildStart Takt 24, drop Takt 0 (jeder Loop-Neustart, ${T.toFixed(2)} s)`);
const phr = events.filter(e => e.type === 'phraseStart');
console.log(`Phrasen-Events: ${phr.length}, erste: ${phr.slice(0, 6).map(e => (e.t % T / truth.bar).toFixed(1) + '/' + e.len).join(' ')}`);
console.log(`Wobble: ${an.wobbleRate.toFixed(2)} Hz (Soll ${(truth.bpm / 60 * 2).toFixed(2)} im Drop; Endzustand = ${an.state})`);
if (args.includes('--diag')) {
  // Merkmalsverteilung der Drum-Detektionen nach echtem Typ
  const agg = {};
  for (const e of events.filter(e => e.f && e.t > SKIP)) {
    let best = null, bd = TOL; for (const g of gt) { const dd = Math.abs(g.t - e.t); if (dd < bd) { bd = dd; best = g; } }
    const k = best ? best.type : 'none'; (agg[k] = agg[k] || []).push(e.f);
  }
  for (const [k, a] of Object.entries(agg)) {
    const q = (i, p) => { const v = a.map(x => x[i]).sort((x, y) => x - y); return v[Math.floor(p * (v.length - 1))].toFixed(1); };
    if (!a.length) continue;
    console.log(`  ${k.padEnd(9)} n=${String(a.length).padStart(3)}  ` + a[0].map((_, i) => `f${i} p10 ${q(i, .1)} med ${q(i, .5)} p90 ${q(i, .9)}`).join(' | '));
  }
}
if (VERBOSE) {
  console.log('Clock-Verlauf:'); for (const c of clockLog.filter((_, i) => i % 4 === 0)) console.log(`  ${c.t.toFixed(1)}s bpm ${c.bpm.toFixed(2)} str ${c.str.toFixed(2)} ${c.locked ? 'L' : '-'} ${c.state}`);
  const ks = events.filter(e => e.type === 'kick' || e.type === 'snare' || e.type === 'breakSnare').slice(0, 40);
  for (const e of ks) console.log(`  ${e.type.padEnd(10)} ${e.t.toFixed(3)} z=${e.z.toFixed(1)} f=${e.f.map(x => x.toFixed(1)).join(',')}`);
  console.log('Phase/Bar-Fehler-Verlauf:'); for (const c of clockLog.filter((_, i) => i % 8 === 0)) console.log(`  ${c.t.toFixed(1)}s ph ${(c.phErr * truth.beat * 1000).toFixed(1)}ms bar ${c.barErr.toFixed(2)} ${c.state}`);
}
if (args.includes('--fp')) {
  // False Positives pro Typ mit Position im Loop (Takt.16tel)
  const T16 = truth.beat / 4;
  for (const ty of ['kick', 'snare']) {
    const gtT = gt.filter(e => (ty === 'kick' ? ['kick'] : ['snare', 'ghost']).includes(e.type)).map(e => e.t);
    const fp = events.filter(e => e.type === ty && e.t > SKIP && !gtT.some(t => Math.abs(t - e.t) < TOL));
    console.log(`FP ${ty}: ${fp.length}`, fp.slice(0, 30).map(e => { const lt = e.t % T, st = Math.round(lt / T16); return `${Math.floor(st / 16)}.${st % 16}${e.f ? '(' + e.f.map(x => x.toFixed(0)).join('/') + ')' : ''}`; }).join(' '));
  }
}
if (args.includes('--hats')) {
  const T16 = truth.beat / 4, pos = t => { const st = Math.round((t % T) / T16); return `${Math.floor(st / 16)}.${st % 16}`; };
  const H = gt.filter(e => e.type === 'hat' && e.t > SKIP && e.t < T + SKIP), D = events.filter(e => e.type === 'hat');
  const fn = H.filter(g => !D.some(d => Math.abs(d.t - g.t) < TOL));
  const fp = D.filter(d => d.t > SKIP && d.t < T + SKIP && !gt.some(g => g.type === 'hat' && Math.abs(d.t - g.t) < TOL));
  console.log(`Hat FN (1. Loop) ${fn.length}: ` + fn.map(e => pos(e.t)).join(' '));
  console.log(`Hat FP (1. Loop) ${fp.length}: ` + fp.map(e => pos(e.t)).join(' '));
}
// Wobble-Verlauf im Drop prüfen (eigener Lauf über einen Loop)
{
  const an2 = new Analyzer(SR, CONFIG), core2 = new QZBCore(processorOptions(CONFIG), SR); core2.post = m => an2.push(m.frame, m.data);
  const rates = [];
  for (let f = 0; f + bl <= len; f += bl) {
    core2.process([L.subarray(f, f + bl), R.subarray(f, f + bl)], f);
    if (f % (bl * 188) === 0 && f / SR > 3 && f / SR < 16 * truth.bar) rates.push(an2.wobbleConf > 0.2 ? an2.wobbleRate : 0);
  }
  const ok = rates.filter(x => Math.abs(x - truth.bpm / 60 * 2) < 0.2).length;
  console.log(`Wobble im Drop: ${(ok / rates.length * 100).toFixed(0)}% der Messungen = 1/8 (${(truth.bpm / 60 * 2).toFixed(2)} Hz); Werte: ${[...new Set(rates.map(x => x.toFixed(1)))].join(', ')}`);
}
