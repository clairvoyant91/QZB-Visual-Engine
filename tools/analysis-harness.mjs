// Offline-Evaluation der Analyse gegen Ground Truth. Lädt DSP-Kern, Analyse und Testsignal direkt aus der HTML-Datei.
//
//   node tools/analysis-harness.mjs                         → alle Szenarien, Übersichtstabelle
//   node tools/analysis-harness.mjs --scenario halftime     → ein Szenario mit Details
//   node tools/analysis-harness.mjs --wav track.wav --mid drums.mid [--map map.json] [--offset 0] [--bpm 174]
//                                                           → eigener Track (Ableton-Export) gegen Drum-MIDI
// Optionen: --file prototypes/phase1.html  --loops 2  --sr 48000  --noise 0  --details  --json
// Phase 0: tools/analysis-harness-p0.mjs
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const val = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const num = (k, d) => Number(val(k, d));
const FILE = val('file', fileURLToPath(new URL('../prototypes/phase1.html', import.meta.url)));
const LOOPS = num('loops', 2), SR = num('sr', 48000), NOISE = num('noise', 0), JSONOUT = args.includes('--json');
const TOL = 0.03, SKIP = 4;

// ---------- Code aus der HTML laden ----------
const html = fs.readFileSync(FILE, 'utf8');
const grab = id => { const m = html.match(new RegExp(`<script id="${id}"[^>]*>([\\s\\S]*?)</script>`)); if (!m) throw new Error('script ' + id); return m[1]; };
const ctx = vm.createContext({ console });
vm.runInContext(grab('cfg') + grab('dsp') + grab('analysis') + grab('testsignal') +
  '\nglobalThis.X = { CONFIG, BAND_NAMES, QZBCore, Analyzer, genTestSignal, truthGrid, SCENARIOS, processorOptions };', ctx);
const { CONFIG, QZBCore, Analyzer, genTestSignal, truthGrid, SCENARIOS, processorOptions } = ctx.X;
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
  const pred = events.filter(e => e.predicted && e.t > SKIP);
  m.pred = pred.length;
  m.predFalse = pred.filter(e => !gt.some(g => (e.type === 'kick' ? g.type === 'kick' : g.type === 'snare' || g.type === 'ghost') && Math.abs(g.t - e.t) < TOL)).length;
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

// ---------- WAV + MIDI (eigene Tracks) ----------
function readWav(file) {
  const b = fs.readFileSync(file); let p = 12, fmt = null, data = null;
  if (b.toString('ascii', 0, 4) !== 'RIFF' || b.toString('ascii', 8, 12) !== 'WAVE') throw new Error('kein WAV: ' + file);
  while (p + 8 <= b.length) {
    const id = b.toString('ascii', p, p + 4), sz = b.readUInt32LE(p + 4);
    if (id === 'fmt ') fmt = { tag: b.readUInt16LE(p + 8), ch: b.readUInt16LE(p + 10), sr: b.readUInt32LE(p + 12), bits: b.readUInt16LE(p + 22) };
    if (id === 'data') data = b.subarray(p + 8, p + 8 + sz);
    p += 8 + sz + (sz & 1);
  }
  if (!fmt || !data) throw new Error('WAV ohne fmt/data');
  const tag = fmt.tag === 0xfffe ? (fmt.bits === 32 ? 3 : 1) : fmt.tag, bps = fmt.bits / 8, n = Math.floor(data.length / (bps * fmt.ch));
  const L = new Float32Array(n), R = new Float32Array(n);
  const rd = o => tag === 3 ? data.readFloatLE(o) : fmt.bits === 16 ? data.readInt16LE(o) / 32768 : fmt.bits === 24 ? data.readIntLE(o, 3) / 8388608 : data.readInt32LE(o) / 2147483648;
  for (let i = 0; i < n; i++) { const o = i * bps * fmt.ch; L[i] = rd(o); R[i] = fmt.ch > 1 ? rd(o + bps) : L[i]; }
  return { L, R, sr: fmt.sr };
}
function readMidi(file) {
  const b = fs.readFileSync(file); if (b.toString('ascii', 0, 4) !== 'MThd') throw new Error('kein MIDI: ' + file);
  const ntr = b.readUInt16BE(10), div = b.readUInt16BE(12); let p = 14;
  const notes = [], tempos = [{ tick: 0, us: 500000 }];
  for (let tr = 0; tr < ntr && p < b.length; tr++) {
    const end = p + 8 + b.readUInt32BE(p + 4); p += 8; let tick = 0, rs = 0;
    const vlq = () => { let v = 0, c; do { c = b[p++]; v = (v << 7) | (c & 127); } while (c & 128); return v; };
    while (p < end) {
      tick += vlq(); let st = b[p];
      if (st & 128) p++; else st = rs;
      if (st === 0xff) { const ty = b[p++], ln = vlq(); if (ty === 0x51) tempos.push({ tick, us: b.readUIntBE(p, 3) }); p += ln; continue; }
      if (st === 0xf0 || st === 0xf7) { p += vlq(); continue; }
      rs = st; const hi = st & 0xf0;
      if (hi === 0x90 || hi === 0x80) { const n = b[p], v = b[p + 1]; p += 2; if (hi === 0x90 && v > 0) notes.push({ tick, note: n, vel: v }); }
      else if (hi === 0xc0 || hi === 0xd0) p += 1; else p += 2;
    }
    p = end;
  }
  tempos.sort((a, c) => a.tick - c.tick);
  const sec = tick => { let t = 0, last = tempos[0]; for (const tm of tempos.slice(1)) { if (tm.tick > tick) break; t += (tm.tick - last.tick) / div * last.us / 1e6; last = tm; } return t + (tick - last.tick) / div * last.us / 1e6; };
  return { notes: notes.map(n => ({ ...n, t: sec(n.tick) })), bpm: 60e6 / tempos[tempos.length - 1].us };
}

// ---------- Ausgabe ----------
const pct = x => x === undefined || Number.isNaN(x) ? '   – ' : ((x * 100).toFixed(0) + '%').padStart(5);
const ms = x => x === undefined || Number.isNaN(x) ? '    –' : x.toFixed(1).padStart(5);

function detail(name, m) {
  console.log(`\n== ${name}  (CPU ${m.cpu.toFixed(2)} s, ${m.x.toFixed(0)}× Echtzeit)`);
  console.log(`BPM ${m.bpm.toFixed(2)} (Soll ${m.bpmTruth.toFixed(2)}), Lock ${m.lockS.toFixed(2)} s, Phase Ø ${m.phaseMs.toFixed(1)} ms (p90 ${m.phase90.toFixed(1)}), Downbeat ${pct(m.downbeat)}`);
  const row = (k, r) => console.log(`  ${k.padEnd(11)} P ${pct(r.P)}  R ${pct(r.R)}  F1 ${pct(r.F1)}  det ${String(r.det).padStart(4)} / gt ${String(r.gt).padStart(4)}  Latenz Ø ${ms(r.latMs)} ms  p90 ${ms(r.lat90)} ms`);
  row('Kick', m.kick); row('Snare main', m.snareMain); row('Snare alle', m.snareAll); row('Hats', m.hat);
  console.log(`  Vorhersagen ${m.pred} (falsch ${m.predFalse})`);
  if (m.structure) {
    console.log(`  Halftime erkannt ${pct(m.htHit)}, fälschlich ${pct(m.htFalse)} · Fills ${m.fillHit}/${m.fillN} (falsch ${m.fillFalse}) · Wobble korrekt ${pct(m.wobble)}`);
    console.log(`  Struktur soll: ${m.expect}`);
    console.log(`  Struktur ist:  ${m.structure.map(s => `${s.type.replace('Start', '')}@${s.bar.toFixed(2)}`).join(' ') || '–'}`);
  }
}

if (val('wav')) {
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
    console.log('Szenario   ΔBPM  Phase  Down  Kick SnMain SnAll  Hats  LatK  LatS  Pred(f)   HT+   HT−  Fill(f)   Wob');
    for (const [n, m] of Object.entries(all)) {
      console.log(`${n.padEnd(9)} ${(m.bpm - m.bpmTruth).toFixed(2).padStart(5)} ${ms(m.phaseMs)} ${pct(m.downbeat)} ${pct(m.kick.F1)} ${pct(m.snareMain.F1)} ${pct(m.snareAll.F1)} ${pct(m.hat.F1)} ${ms(m.kick.latMs)} ${ms(m.snareMain.latMs)} ${String(m.pred).padStart(4)}(${String(m.predFalse).padStart(2)}) ${pct(m.htHit)} ${pct(m.htFalse)} ${m.fillHit}/${m.fillN}(${m.fillFalse}) ${pct(m.wobble)}`);
    }
    console.log('Phase/Latenz in ms. Latenz = Ankunft des Events beim Renderer minus echter Onset (inkl. 4×128-Batch). HT+ = Halftime erkannt, HT− = fälschlich.');
  }
  if (JSONOUT) console.log(JSON.stringify(all));
}
