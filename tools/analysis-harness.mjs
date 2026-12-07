// Offline-Evaluation der Analyse gegen Ground Truth. Lädt DSP-Kern, Analyse und Testsignal direkt aus der HTML-Datei.
//
//   node tools/analysis-harness.mjs                         → alle Szenarien, Übersichtstabelle
//   node tools/analysis-harness.mjs --scenario halftime     → ein Szenario mit Details
//   node tools/analysis-harness.mjs --wav track.wav --mid drums.mid [--map map.json] [--offset 0] [--bpm 174]
//                                                           → eigener Track (Ableton-Export) gegen Drum-MIDI
//   node tools/analysis-harness.mjs --wav master.wav --truth truth.json [--bars]
//                                                           → gegen Stem-Referenz (tools/stems-truth.mjs): Raster, die 1,
//                                                             Kick/Snare/Hats, Vorhersagen + Takt-Zeitleiste
//   mehrere: --wav a.wav --truth a.json --wav b.wav --truth b.json [--xfade 16 | --xfadesec 60] [--nomatch]
//            → als DJ-Mix aneinander (Übergang in Takten oder Sekunden; --nomatch: ohne Beatmatching, Raster versetzt)
// Optionen: --file prototypes/phase1.html  --loops 2  --sr 48000  --noise 0  --details  --json
// Phase 0: tools/analysis-harness-p0.mjs
import fs from 'node:fs';
import path from 'node:path';
import { loadEngine, readAudio as readWav, readMidi } from './lib.mjs';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const val = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const num = (k, d) => Number(val(k, d));
const FILE = val('file', fileURLToPath(new URL('../prototypes/phase1.html', import.meta.url)));
const LOOPS = num('loops', 2), SR = num('sr', 48000), NOISE = num('noise', 0), JSONOUT = args.includes('--json');
const TOL = 0.03, SKIP = 4;

// ---------- Code aus der HTML laden ----------
const { CONFIG, QZBCore, Analyzer, genTestSignal, truthGrid, SCENARIOS, processorOptions } = loadEngine(FILE);
const wobMin = CONFIG.wobble ? CONFIG.wobble.minConf : 0.2;

// ---------- Lauf ----------
function run(L, R, sr, loops) {
  const len = L.length, total = Math.round(len * loops);
  const an = new Analyzer(sr, CONFIG), core = new QZBCore(processorOptions(CONFIG), sr);
  core.post = m => an.push(m.frame, m.data);
  const bl = CONFIG.blockSize, bL = new Float32Array(bl), bR = new Float32Array(bl);
  let seed = 7; const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296 * 2 - 1; };
  const events = [], log = [], t0 = Date.now();
  for (let f = 0; f + bl <= total; f += bl) {
    for (let i = 0; i < bl; i++) { const j = (f + i) % len; bL[i] = L[j] + NOISE * rnd(); bR[i] = R[j] + NOISE * rnd(); }
    core.process([bL, bR], f);
    if (an.events.length) { events.push(...an.events); an.events.length = 0; }
    if (f % (bl * 94) === 0) {
      const t = f / sr;
      log.push({ t, bpm: an.bpm, locked: an.locked, state: an.state, str: an.strength, ht: an.halftime ? 1 : 0,
        pos: an.beatPos(t), barPos: an.barPos(t), wob: an.wobbleConf > wobMin ? an.wobbleRate : 0 });
    }
  }
  return { an, events, log, total: total / sr, cpu: (Date.now() - t0) / 1000 };
}

// ---------- Metriken ----------
const wrap = x => x - Math.round(x);
function prf(events, gt, detTypes, gtTypes) {
  const D = events.filter(e => detTypes.includes(e.type) && e.t > SKIP).sort((a, b) => a.t - b.t);
  const G = gt.filter(e => gtTypes.includes(e.type) && e.t > SKIP);
  const used = new Uint8Array(D.length); let tp = 0, j0 = 0; const lat = [];
  for (const g of G) {
    while (j0 < D.length && D[j0].t < g.t - TOL) j0++;
    let bi = -1, bd = TOL;
    for (let j = j0; j < D.length && D[j].t < g.t + TOL; j++) { const d = Math.abs(D[j].t - g.t); if (d < bd && !used[j]) { bd = d; bi = j; } }
    if (bi >= 0) { used[bi] = 1; tp++; lat.push(Math.max(D[bi].emitT ?? D[bi].t, D[bi].t) - g.t); }
  }
  const P = D.length ? tp / D.length : 0, Rc = G.length ? tp / G.length : 0;
  lat.sort((a, b) => a - b);
  return { det: D.length, gt: G.length, P, R: Rc, F1: P + Rc ? 2 * P * Rc / (P + Rc) : 0,
    latMs: lat.length ? lat.reduce((a, b) => a + b, 0) / lat.length * 1000 : NaN, lat90: lat.length ? lat[Math.floor(lat.length * 0.9)] * 1000 : NaN };
}

function evaluate(res, truth, synthetic) {
  const { an, events, log, total } = res;
  const T = truth.length, gt = [];
  for (let k = 0; k * T < total; k++) for (const e of truth.events) { const t = e.t + k * T; if (t < total) gt.push({ ...e, t }); }
  // Hats, die mit Kick/Snare zusammenfallen, sind absichtlich unterdrückt
  const drumT = gt.filter(e => e.type !== 'hat').map(e => e.t).sort((a, b) => a - b);
  let di = 0;
  for (const e of gt) if (e.type === 'hat') { while (di < drumT.length && drumT[di] < e.t - TOL) di++; if (di < drumT.length && Math.abs(drumT[di] - e.t) < TOL) e.type = 'hatMasked'; }

  const m = { cpu: res.cpu, x: total / res.cpu, bpm: an.bpm, bpmTruth: truthGrid(truth, total - 0.01).sec.bpm };
  const lockAt = log.find(c => c.locked); m.lockS = lockAt ? lockAt.t : NaN;
  // Phase / Downbeat gegen das Truth-Raster (online, ~250 ms Raster)
  const ph = [], db = [];
  for (const c of log) {
    if (!c.locked || c.t < SKIP) continue;
    const g = truthGrid(truth, c.t);
    ph.push(Math.abs(wrap(c.pos - g.beat)) * g.sec.beat * 1000);
    db.push(Math.abs(wrap(c.barPos - g.bar)) < 0.05 ? 1 : 0);
  }
  ph.sort((a, b) => a - b);
  m.phaseMs = ph.length ? ph.reduce((a, b) => a + b, 0) / ph.length : NaN;
  m.phase90 = ph.length ? ph[Math.floor(ph.length * 0.9)] : NaN;
  m.downbeat = db.length ? db.reduce((a, b) => a + b, 0) / db.length : NaN;
  m.kick = prf(events, gt, ['kick'], ['kick']);
  m.snareMain = prf(events, gt, ['snare'], ['snare']);
  m.snareAll = prf(events, gt, ['snare', 'breakSnare'], ['snare', 'ghost']);
  m.hat = prf(events, gt, ['hat'], ['hat']);
  { const pAll = prf(events, gt, ['hat'], ['hat', 'hatMasked']); m.hat.P = pAll.P; m.hat.F1 = m.hat.P + m.hat.R ? 2 * m.hat.P * m.hat.R / (m.hat.P + m.hat.R) : 0; }   // Precision gegen alle Hats (auch auf Kick/Snare)
  m.hatOnDrum = prf(events, gt, ['hat'], ['hatMasked']).R;      // Hats gleichzeitig mit Kick/Snare: wie viele werden trotzdem erkannt
  // Hat → Snare-Verwechslung: Snare-Events (main+ghost) ohne echte Snare in der Nähe, aber mit Hat in der Nähe
  const snT = gt.filter(g => g.type === 'snare' || g.type === 'ghost').map(g => g.t), htT = gt.filter(g => g.type === 'hat' || g.type === 'hatMasked').map(g => g.t);
  const sEv = events.filter(e => (e.type === 'snare' || e.type === 'breakSnare') && e.t > SKIP && !e.predicted);
  m.hatAsSnare = sEv.length ? sEv.filter(e => !snT.some(t => Math.abs(t - e.t) < TOL) && htT.some(t => Math.abs(t - e.t) < TOL)).length / sEv.length : 0;
  const pred = events.filter(e => e.predicted && e.t > SKIP);
  m.pred = pred.length;
  m.predFalse = pred.filter(e => !gt.some(g => (e.type === 'kick' ? g.type === 'kick' : e.type === 'hat' ? g.type === 'hat' || g.type === 'hatMasked' : g.type === 'snare' || g.type === 'ghost') && Math.abs(g.t - e.t) < TOL)).length;
  if (!synthetic) return m;

  // Halftime pro Messpunkt (nach 2 Takten Einschwingen je Sektion)
  let hi = 0, hiN = 0, ho = 0, hoN = 0;
  for (const c of log) {
    if (!c.locked || c.t < SKIP) continue; const g = truthGrid(truth, c.t), s = g.sec;
    if (s.type !== 'drop' || g.bar % truth.bars - s.bar0 < 2) continue;
    if (s.halftime) { hiN++; hi += c.ht; } else { hoN++; ho += c.ht; }
  }
  m.htHit = hiN ? hi / hiN : NaN; m.htFalse = hoN ? ho / hoN : NaN;
  // Fills: Event innerhalb des Fill-Takts
  const fills = []; for (let k = 0; k * T < total; k++) for (const f of truth.fills) { const t = f.t + k * T; if (t > SKIP && t < total - 2) fills.push(t); }
  const det = events.filter(e => e.type === 'fill' && e.t > SKIP);
  const barLen = t => truthGrid(truth, t).sec.beat * 4;
  m.fillN = fills.length;
  m.fillHit = fills.filter(ft => det.some(e => e.t >= ft - 0.05 && e.t < ft + barLen(ft))).length;
  m.fillFalse = det.filter(e => !fills.some(ft => e.t >= ft - 0.05 && e.t < ft + barLen(ft))).length;
  // Wobble: Anteil korrekter Raster-Messungen in Drop-Sektionen mit Reese/Neuro
  let wOk = 0, wN = 0;
  for (const c of log) {
    if (c.t < SKIP) continue; const s = truthGrid(truth, c.t).sec, tl = c.t % T;
    if (s.type !== 'drop' || !s.wob || tl - s.t0 < 2 || s.t1 - tl < 0.5) continue;
    wN++; if (Math.abs(c.wob - s.bpm / 60 * s.wob) < 0.15) wOk++;
  }
  m.wobble = wN ? wOk / wN : NaN;
  m.structure = events.filter(e => ['drop', 'breakdownStart', 'buildStart'].includes(e.type)).map(e => ({ type: e.type, bar: truthGrid(truth, e.t).bar % truth.bars }));
  m.expect = truth.sections.map(s => `${s.type}@${s.bar0}`).join(' ');
  return m;
}

// ---------- Ausgabe ----------
const pct = x => x === undefined || Number.isNaN(x) ? '   – ' : ((x * 100).toFixed(0) + '%').padStart(5);
const ms = x => x === undefined || Number.isNaN(x) ? '    –' : x.toFixed(1).padStart(5);

function detail(name, m) {
  console.log(`\n== ${name}  (CPU ${m.cpu.toFixed(2)} s, ${m.x.toFixed(0)}× Echtzeit)`);
  console.log(`BPM ${m.bpm.toFixed(2)} (Soll ${m.bpmTruth.toFixed(2)}), Lock ${m.lockS.toFixed(2)} s, Phase Ø ${m.phaseMs.toFixed(1)} ms (p90 ${m.phase90.toFixed(1)}), Downbeat ${pct(m.downbeat)}`);
  const row = (k, r) => console.log(`  ${k.padEnd(11)} P ${pct(r.P)}  R ${pct(r.R)}  F1 ${pct(r.F1)}  det ${String(r.det).padStart(4)} / gt ${String(r.gt).padStart(4)}  Latenz Ø ${ms(r.latMs)} ms  p90 ${ms(r.lat90)} ms`);
  row('Kick', m.kick); row('Snare main', m.snareMain); row('Snare alle', m.snareAll); row('Hats', m.hat);
  console.log(`  Hats auf Kick/Snare erkannt ${pct(m.hatOnDrum)} · Snare-Events, die eigentlich Hats sind ${pct(m.hatAsSnare)}`);
  console.log(`  Vorhersagen ${m.pred} (falsch ${m.predFalse})`);
  if (m.structure) {
    console.log(`  Halftime erkannt ${pct(m.htHit)}, fälschlich ${pct(m.htFalse)} · Fills ${m.fillHit}/${m.fillN} (falsch ${m.fillFalse}) · Wobble korrekt ${pct(m.wobble)}`);
    console.log(`  Struktur soll: ${m.expect}`);
    console.log(`  Struktur ist:  ${m.structure.map(s => `${s.type.replace('Start', '')}@${s.bar.toFixed(2)}`).join(' ') || '–'}`);
  }
}

// ---------- Stem-Referenz (echte Tracks) ----------
function evaluateTruth(res, T, opt = {}) {
  const { events, log } = res, beat = T.beat, bar = 4 * beat, t0 = T.downbeatT, skip = opt.skip ?? SKIP;
  const inDrums = t => { const b = Math.floor((t - t0) / bar); const B = T.barMap.get(b); return B && B.drums; };
  const gt = T.events.filter(e => e.t >= (opt.from ?? 0) && e.t < (opt.to ?? 1e9));
  const drumT = gt.filter(e => e.type === 'kick' || e.type === 'snare' || e.type === 'ghost').map(e => e.t).sort((a, b) => a - b);
  for (const e of gt) if (e.type === 'hat' && drumT.some(t => Math.abs(t - e.t) < TOL)) e.type = 'hatMasked';
  const ev = events.filter(e => e.t >= (opt.from ?? 0) + skip && e.t < (opt.to ?? 1e9));
  const m = { bpm: res.an.bpm, bpmTruth: T.bpm };
  // Pro Takt (nur Takte mit Drums): Raster da? Phase korrekt? die 1 korrekt?
  const perBar = new Map();
  for (const c of log) {
    if (c.t < (opt.from ?? 0) + skip || c.t >= (opt.to ?? 1e9)) continue;
    const b = Math.floor((c.t - t0) / bar); if (!T.barMap.get(b) || !T.barMap.get(b).drums) continue;
    const tp = (c.t - t0) / beat, tb = (c.t - t0) / bar;
    const r = perBar.get(b) || { n: 0, lock: 0, ph: 0, db: 0, half: 0, err: [] };
    r.n++;
    if (c.locked) {
      r.lock++;
      const pe = Math.abs(wrap(c.pos - tp)) * beat * 1000; r.err.push(pe);
      const pe2 = Math.abs(wrap(2 * (c.pos - tp))) * beat / 2 * 1000;   // halbe Beat-Verschiebung = offbeat
      if (pe < 25) r.ph++; else if (pe2 < 25) r.half++;
      const be = wrap(c.barPos - tb); if (pe < 25 && Math.abs(be) < 0.06) r.db++;
      r.dbOff = Math.round(be * 4);   // Versatz in Beats (für die Zeitleiste)
    }
    perBar.set(b, r);
  }
  let nb = 0, lk = 0, ph = 0, db = 0, half = 0; const allErr = [];
  for (const r of perBar.values()) { nb += r.n; lk += r.lock; ph += r.ph; db += r.db; half += r.half; allErr.push(...r.err); }
  allErr.sort((a, b) => a - b);
  m.lock = lk / Math.max(1, nb); m.phaseOk = ph / Math.max(1, nb); m.offbeat = half / Math.max(1, nb); m.downbeat = db / Math.max(1, nb);
  m.phaseMs = allErr.length ? allErr[allErr.length >> 1] : NaN;
  m.perBar = perBar;
  const fl = log.find(c => c.locked && c.t >= (opt.from ?? 0)); m.lockS = fl ? fl.t - (opt.from ?? 0) : NaN;
  const firstDrum = T.bars.find(b => b.drums && b.t >= (opt.from ?? 0)); m.firstDrumS = firstDrum ? firstDrum.t - (opt.from ?? 0) : NaN;
  const firstOk = [...perBar.entries()].sort((a, b) => a[0] - b[0]).find(([, r]) => r.db >= r.n * 0.8);
  m.downOkS = firstOk ? T.bars.find(b => b.bar === firstOk[0]).t - (opt.from ?? 0) : NaN;
  const P = (d, g) => prf(ev, gt, d, g);
  m.kick = P(['kick'], ['kick']); m.snareMain = P(['snare'], ['snare']); m.snareAll = P(['snare', 'breakSnare'], ['snare', 'ghost']);
  m.hat = P(['hat'], ['hat']); { const a = P(['hat'], ['hat', 'hatMasked', 'perc']); m.hat.P = a.P; m.hat.F1 = m.hat.P + m.hat.R ? 2 * m.hat.P * m.hat.R / (m.hat.P + m.hat.R) : 0; }
  const pred = ev.filter(e => e.predicted);
  m.pred = pred.length;
  m.predFalse = pred.filter(e => !gt.some(g => (e.type === 'kick' ? g.type === 'kick' : e.type === 'hat' ? g.type === 'hat' || g.type === 'hatMasked' : g.type === 'snare' || g.type === 'ghost') && Math.abs(g.t - e.t) < TOL)).length;
  m.snareAsHat = 0;
  // Vorhersage pro Typ: was lag an der vorhergesagten Stelle wirklich? (Kick / Snare / Ghost / Hat / nichts)
  m.predBy = {};
  for (const e of pred) {
    const fam = e.type === 'kick' ? 'kick' : e.type === 'hat' ? 'hat' : 'snare';
    const at = gt.filter(g => Math.abs(g.t - e.t) < TOL).map(g => g.type);
    const what = at.includes('kick') ? 'kick' : at.includes('snare') ? 'snare' : at.includes('ghost') ? 'ghost' : at.includes('hat') || at.includes('hatMasked') ? 'hat' : at.includes('perc') ? 'perc' : 'nichts';
    const r = m.predBy[fam] || (m.predBy[fam] = { n: 0 }); r.n++; r[what] = (r[what] || 0) + 1;
  }
  const gK = gt.filter(g => g.type === 'kick').length, gS = gt.filter(g => g.type === 'snare').length;
  m.predCover = { kick: (m.predBy.kick?.kick || 0) / Math.max(1, gK), snare: (m.predBy.snare?.snare || 0) / Math.max(1, gS) };
  return m;
}
function barLine(T, m, from = -1e9, to = 1e9) {
  // # = Raster + 1 korrekt · ~ = Phase ok, 1 falsch · h = um ½ Beat versetzt · x = Phase falsch · . = nicht eingerastet · ' ' = keine Drums
  let s = '';
  for (const B of T.bars) {
    if (B.t < from - 0.01 || B.t >= to) continue;
    if (!B.drums) { s += ' '; continue; }
    const r = m.perBar.get(B.bar); if (!r) { s += '?'; continue; }
    s += r.db >= r.n * 0.8 ? '#' : r.ph >= r.n * 0.8 ? (r.dbOff ? String(((r.dbOff % 4) + 4) % 4) : '~') : r.half >= r.n * 0.5 ? 'h' : r.lock < r.n * 0.5 ? '.' : 'x';
  }
  return s;
}
function truthReport(name, m, T, from, to) {
  console.log(`\n== ${name}`);
  console.log(`BPM ${m.bpm.toFixed(2)} (Soll ${T.bpm.toFixed(2)}) · erste Drums ${m.firstDrumS.toFixed(1)} s · Lock ${m.lockS.toFixed(1)} s · die 1 stabil ab ${Number.isNaN(m.downOkS) ? '–' : m.downOkS.toFixed(1) + ' s'}`);
  console.log(`In Drum-Takten: eingerastet ${pct(m.lock)} · Phase ±25 ms ${pct(m.phaseOk)} (Median ${ms(m.phaseMs)} ms) · um ½ Beat versetzt ${pct(m.offbeat)} · die 1 korrekt ${pct(m.downbeat)}`);
  const row = (k, r) => console.log(`  ${k.padEnd(11)} P ${pct(r.P)}  R ${pct(r.R)}  F1 ${pct(r.F1)}  det ${String(r.det).padStart(4)} / gt ${String(r.gt).padStart(4)}  Latenz Ø ${ms(r.latMs)} ms`);
  row('Kick', m.kick); row('Snare 2/4', m.snareMain); row('Snare alle', m.snareAll); row('Hats', m.hat);
  console.log(`  Vorhersagen ${m.pred} (falsch ${m.predFalse})`);
  for (const [fam, r] of Object.entries(m.predBy || {})) {
    const ok = r[fam] || 0;
    console.log(`    ${fam.padEnd(6)} gesendet ${String(r.n).padStart(4)} · richtig ${pct(ok / r.n)} · dort lag: ${Object.entries(r).filter(([k]) => k !== 'n').map(([k, v]) => k + ' ' + v).join(', ')}${fam in (m.predCover || {}) ? ` · deckt ${pct(m.predCover[fam])} der echten ${fam === 'kick' ? 'Kicks' : 'Snares 2/4'} ab` : ''}`);
  }
  console.log(`  Takte: ${barLine(T, m, from, to)}`);
  console.log('         # = Raster + 1 korrekt · 1/2/3 = Phase ok, die 1 um n Beats versetzt · h = ½ Beat versetzt · x = Phase falsch · . = nicht eingerastet');
}

const wavs = args.flatMap((a, i) => a === '--wav' ? [args[i + 1]] : []), truths = args.flatMap((a, i) => a === '--truth' ? [args[i + 1]] : []);
if (truths.length) {
  const XF = num('xfade', 16), XFS = num('xfadesec', 0), NOMATCH = args.includes('--nomatch');
  const items = wavs.map((f, i) => { const w = readWav(f), T = JSON.parse(fs.readFileSync(truths[i], 'utf8')); T.barMap = new Map(T.bars.map(b => [b.bar, b])); return { f, w, T }; });
  const sr = items[0].w.sr;
  if (items.length === 1) {
    const { f, w, T } = items[0];
    const m = evaluateTruth(run(w.L, w.R, w.sr, 1), T);
    truthReport(path.basename(f), m, T);
    if (JSONOUT) console.log(JSON.stringify({ ...m, perBar: undefined }));
  } else {
    // DJ-Mix wie am Pult: jeder Track wird auf das Tempo des ersten gebracht (Resampling, wie Pitch-Fader),
    // seine 1 auf eine 1 des laufenden Tracks gelegt; Überblendung XF Takte (Equal-Power) ab XF Takte vor Ende.
    const mixBpm = items[0].T.bpm, barM = 240 / mixBpm, parts = [];
    for (let i = 0; i < items.length; i++) {
      const it = items[i], s = NOMATCH ? 1 : mixBpm / it.T.bpm;        // Abspiel-Geschwindigkeit (--nomatch: Originaltempo)
      const step = s * it.w.sr / sr;                                   // auch Samplerate angleichen (44.1 → 48 kHz)
      const n = Math.floor(it.w.L.length / step), L2 = new Float32Array(n), R2 = new Float32Array(n);
      for (let k = 0; k < n; k++) { const x = k * step, j = Math.floor(x), f = x - j, j1 = Math.min(it.w.L.length - 1, j + 1); L2[k] = it.w.L[j] * (1 - f) + it.w.L[j1] * f; R2[k] = it.w.R[j] * (1 - f) + it.w.R[j1] * f; }
      const T = JSON.parse(JSON.stringify(it.T)); T.bpm = it.T.bpm * s; T.beat = 60 / T.bpm; T.downbeatT /= s;
      for (const e of T.events) e.t /= s; for (const b of T.bars) b.t /= s;
      let start = 0;
      if (i > 0 && NOMATCH) start = parts[i - 1].end - XFS - 0.37 * T.beat;   // nicht beatgematcht: Überlappung in s, Raster versetzt
      else if (i > 0) {
        const pr = parts[i - 1], want = pr.end - (XFS ? XFS : XF * barM);
        const j = Math.round((want - pr.down + T.downbeatT) / barM);
        start = pr.down + j * barM - T.downbeatT;
      }
      for (const e of T.events) e.t += start; for (const b of T.bars) b.t += start; T.downbeatT += start;
      T.barMap = new Map(T.bars.map(b => [b.bar, b]));
      parts.push({ f: it.f, w: { L: L2, R: R2 }, T, start, end: start + n / sr, down: T.downbeatT, speed: s });
    }
    const total = Math.ceil(parts[parts.length - 1].end * sr), L = new Float32Array(total), R = new Float32Array(total);
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i], s0 = Math.round(p.start * sr), n = p.w.L.length;
      const fin = i > 0 ? Math.max(1, Math.round((parts[i - 1].end - p.start) * sr)) : 0, fout = i < parts.length - 1 ? Math.max(1, Math.round((p.end - parts[i + 1].start) * sr)) : 0;
      for (let k = 0; k < n && s0 + k < total; k++) {
        let g = 1;
        if (k < fin) g *= Math.sin(Math.PI / 2 * k / fin);
        if (k > n - fout) g *= Math.cos(Math.PI / 2 * Math.min(1, (k - (n - fout)) / fout));
        L[s0 + k] += p.w.L[k] * g; R[s0 + k] += p.w.R[k] * g;
      }
    }
    const res = run(L, R, sr, 1);
    console.log(`DJ-Mix aus ${parts.length} Tracks, Übergang ${XFS ? XFS + ' s' : XF + ' Takte'}${NOMATCH ? ', NICHT beatgematcht (Originaltempi, Raster versetzt)' : ''}, Länge ${(total / sr).toFixed(0)} s`);
    if (val('mixout')) { const { writeWav } = await import('./lib.mjs'); writeWav(val('mixout'), L, R, sr); }
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i], T = p.T;
      // ganzer Track (inkl. Überblendungen) – Takte nur, solange dieser Track lauter ist (Mitte der Überblendung)
      const from = i > 0 ? (p.start + parts[i - 1].end) / 2 : 0, to = i < parts.length - 1 ? (parts[i + 1].start + p.end) / 2 : 1e9;
      const m = evaluateTruth(res, T, { from, to, skip: 0 });
      truthReport(`${i + 1}. ${path.basename(p.f)} (${from.toFixed(0)}–${Math.min(to, total / sr).toFixed(0)} s, Tempo ×${p.speed.toFixed(4)})`, m, T, from, to);
    }
  }
} else if (val('wav')) {
  if (!val('mid')) throw new Error('--mid fehlt');
  const w = readWav(val('wav')), mid = readMidi(val('mid'));
  const map = val('map') ? JSON.parse(fs.readFileSync(val('map'), 'utf8')) : { kick: [35, 36], snare: [37, 38, 39, 40], hat: [42, 44, 46] };
  const off = num('offset', 0), bpm = num('bpm', mid.bpm), beat = 60 / bpm;
  const ev = [];
  for (const n of mid.notes) {
    const type = Object.keys(map).find(k => map[k].includes(n.note)); if (!type) continue;
    const t = n.t + off, pos = t / beat, r = ((Math.round(pos) % 4) + 4) % 4, back = Math.abs(wrap(pos)) < 0.1 && (r === 1 || r === 3);
    ev.push({ t, type: type === 'snare' ? (back ? 'snare' : 'ghost') : type });
  }
  ev.sort((a, b) => a.t - b.t);
  const length = w.L.length / w.sr, bars = Math.max(1, Math.floor(length / (4 * beat)));
  const truth = { bpm, beat, bar: 4 * beat, length, bars, events: ev, fills: [], sections: [{ type: 'drop', t0: 0, t1: length, bar0: 0, bars, bpm, beat }] };
  const m = evaluate(run(w.L, w.R, w.sr, 1), truth, false);
  console.log(`Track: ${path.basename(val('wav'))} (${length.toFixed(1)} s @ ${w.sr} Hz), MIDI: ${mid.notes.length} Noten, Tempo ${bpm.toFixed(2)} BPM`);
  console.log('Hinweis: Snare main/ghost wird aus der Grid-Position (Beat 2/4) abgeleitet – bei Halftime-Parts ist «Snare alle» aussagekräftiger.');
  detail(path.basename(val('wav')), m);
  if (JSONOUT) console.log(JSON.stringify(m));
} else {
  const names = val('scenario') && val('scenario') !== 'all' ? [val('scenario')] : Object.keys(SCENARIOS);
  const all = {};
  for (const n of names) {
    const { L, R, truth } = genTestSignal(SR, { scenario: n });
    all[n] = evaluate(run(L, R, SR, LOOPS), truth, true);
    if (names.length === 1 || args.includes('--details')) detail(n, all[n]);
  }
  if (names.length > 1) {
    console.log(`\nDatei: ${path.relative(process.cwd(), FILE)} · ${SR} Hz · ${LOOPS} Loops · Rauschen ${NOISE}`);
    console.log('Szenario   ΔBPM  Phase  Down  Kick SnMain SnAll  Hats H@Drm H→Sn  LatK  LatS  Pred(f)   HT+   HT−  Fill(f)   Wob');
    for (const [n, m] of Object.entries(all)) {
      console.log(`${n.padEnd(9)} ${(m.bpm - m.bpmTruth).toFixed(2).padStart(5)} ${ms(m.phaseMs)} ${pct(m.downbeat)} ${pct(m.kick.F1)} ${pct(m.snareMain.F1)} ${pct(m.snareAll.F1)} ${pct(m.hat.F1)} ${pct(m.hatOnDrum)} ${pct(m.hatAsSnare)} ${ms(m.kick.latMs)} ${ms(m.snareMain.latMs)} ${String(m.pred).padStart(4)}(${String(m.predFalse).padStart(2)}) ${pct(m.htHit)} ${pct(m.htFalse)} ${m.fillHit}/${m.fillN}(${m.fillFalse}) ${pct(m.wobble)}`);
    }
    console.log('Phase/Latenz in ms. Latenz = Ankunft des Events beim Renderer minus echter Onset (inkl. 4×128-Batch). HT+ = Halftime erkannt, HT− = fälschlich.');
  }
  if (JSONOUT) console.log(JSON.stringify(all));
}
