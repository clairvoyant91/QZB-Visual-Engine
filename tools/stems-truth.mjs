// Ground Truth aus Drum-Stems: Onsets pro Stem, Ausrichtung auf den Master, Raster (BPM, Phase, die 1), JSON + MIDI.
//
//   node tools/stems-truth.mjs --master track.wav --kick kick.wav --snare snare.wav --hats hats.wav [--perc hats_breaks.wav]
//                              [--bpm 174] [--out truth.json] [--mid truth.mid]
//
// Stems müssen ab demselben Startpunkt exportiert sein (gleiche Länge). Der Master darf anders beginnen
// (z. B. gekürzt): der Versatz wird per Kreuzkorrelation der Hüllkurven bestimmt.
// Das Ergebnis nutzt tools/analysis-harness.mjs --truth truth.json --wav track.wav.
import fs from 'node:fs';
import path from 'node:path';
import { readAudio, fitGrid } from './lib.mjs';

const args = process.argv.slice(2);
const val = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };

// ---------- Onsets eines (sauberen) Stems ----------
// Energie in 2.7-ms-Fenstern (Hop 1.33 ms), Anstieg gegen das Minimum der letzten 12 ms; Zeitpunkt = erster Sample
// über 15 % des lokalen Spitzenwerts (Transienten-Beginn statt Energiemaximum).
// winMs: Energie-Fenster – für tiefe Kicks ≥ 1 Periode (sonst «Onsets» im Wellenzug des Kick-Körpers).
function stemOnsets(w, { riseDb = 9, relDb = -42, refrMs = 60, minGapMs = 0, winMs = 3 } = {}) {
  const sr = w.sr, n = w.L.length, hop = Math.round(sr / 750), win = Math.max(hop * 2, Math.round(winMs / 1000 * sr)), F = Math.floor((n - win) / hop);
  const x = new Float32Array(n); for (let i = 0; i < n; i++) x[i] = 0.5 * (w.L[i] + w.R[i]);
  const e = new Float32Array(F);
  for (let f = 0; f < F; f++) { let s = 0; const o = f * hop; for (let i = 0; i < win; i++) s += x[o + i] * x[o + i]; e[f] = 10 * Math.log10(s / win + 1e-12); }
  let peak = -200; for (let f = 0; f < F; f++) peak = Math.max(peak, e[f]);
  const back = Math.round(Math.max(0.012, 1.5 * win / sr) * sr / hop), look = Math.round(0.02 * sr / hop), refr = Math.round(refrMs / 1000 * sr / hop);
  const out = []; let lastF = -1e9;
  for (let f = back; f < F - look; f++) {
    let mn = 1e9; for (let k = 1; k <= back; k++) mn = Math.min(mn, e[f - k]);
    if (e[f] - mn < riseDb || f - lastF < refr) continue;
    // Spitze im Fenster danach
    let pf = f; for (let k = 0; k <= look; k++) if (e[f + k] > e[pf]) pf = f + k;
    if (e[pf] < peak + relDb) continue;
    const s0 = Math.max(0, f * hop - Math.round(0.012 * sr)), s1 = Math.min(n, pf * hop + win);
    let amax = 0; for (let i = s0; i < s1; i++) amax = Math.max(amax, Math.abs(x[i]));
    let t0 = s0; for (let i = s0; i < s1; i++) if (Math.abs(x[i]) > 0.15 * amax) { t0 = i; break; }
    out.push({ t: t0 / sr, db: e[pf] - peak, rise: e[pf] - mn });
    lastF = pf;
  }
  if (minGapMs) for (let i = out.length - 1; i > 0; i--) if (out[i].t - out[i - 1].t < minGapMs / 1000) out.splice(i, 1);
  return out;
}

// ---------- Hüllkurve 1 kHz für die Ausrichtung ----------
function env1k(w, add = []) {
  const sr = w.sr, hop = Math.round(sr / 1000), F = Math.floor(w.L.length / hop), e = new Float32Array(F);
  for (let f = 0; f < F; f++) {
    let s = 0;
    for (let i = f * hop; i < (f + 1) * hop; i++) { let v = 0.5 * (w.L[i] + w.R[i]); for (const a of add) v += 0.5 * (a.L[i] + a.R[i]); s += v * v; }
    e[f] = Math.log10(s / hop + 1e-9);
  }
  // Ableitung (Onset-Kurve), positiv
  const d = new Float32Array(F); for (let f = 1; f < F; f++) d[f] = Math.max(0, e[f] - e[f - 1]);
  return d;
}
function xcorrLag(a, b, maxLag) {   // Lag L, so dass a[i] ≈ b[i + L]
  let best = 0, bl = 0;
  for (let L = -maxLag; L <= maxLag; L++) {
    let s = 0; const i0 = Math.max(0, -L), i1 = Math.min(a.length, b.length - L);
    for (let i = i0; i < i1; i++) s += a[i] * b[i + L];
    if (s > best) { best = s; bl = L; }
  }
  return bl;
}

// ---------- MIDI schreiben (GM: 36 Kick, 38 Snare, 37 Ghost, 42 Hat, 39 Perc) ----------
function writeMidi(file, ev, bpm) {
  const div = 960, us = Math.round(60e6 / bpm), tick = t => Math.max(0, Math.round(t / (60 / bpm) * div));
  const notes = { kick: 36, snare: 38, ghost: 37, hat: 42, perc: 39 };
  const msgs = [];
  for (const e of ev) { const n = notes[e.type]; if (n === undefined) continue; const v = Math.max(20, Math.min(127, Math.round(127 + e.db * 2.5))); msgs.push([tick(e.t), 0x99, n, v], [tick(e.t) + 60, 0x89, n, 0]); }
  msgs.sort((a, b) => a[0] - b[0]);
  const bytes = [0x00, 0xff, 0x51, 0x03, (us >> 16) & 255, (us >> 8) & 255, us & 255];
  const vlq = v => { const o = [v & 127]; while ((v >>= 7)) o.unshift((v & 127) | 128); return o; };
  let last = 0; for (const [t, a, b, c] of msgs) { bytes.push(...vlq(t - last), a, b, c); last = t; }
  bytes.push(0, 0xff, 0x2f, 0);
  const hd = Buffer.from([0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 0, 0, 1, div >> 8, div & 255]);
  const tr = Buffer.concat([Buffer.from('MTrk'), Buffer.from([(bytes.length >>> 24) & 255, (bytes.length >>> 16) & 255, (bytes.length >>> 8) & 255, bytes.length & 255]), Buffer.from(bytes)]);
  fs.writeFileSync(file, Buffer.concat([hd, tr]));
}

// ---------- Hauptprogramm ----------
const ld = k => val(k) ? readAudio(val(k)) : null;
const K = ld('kick'), S = ld('snare'), H = ld('hats'), PC = ld('perc'), M = ld('master');
if (!K || !S) throw new Error('--kick und --snare nötig');
const sr = K.sr;
const kick = stemOnsets(K, { riseDb: 10, relDb: -36, refrMs: 70, winMs: 20 });
const snare = stemOnsets(S, { riseDb: 9, relDb: -40, refrMs: 60, winMs: 6 });
const hats = H ? stemOnsets(H, { riseDb: 7, relDb: -40, refrMs: 35 }) : [];
const perc = PC ? stemOnsets(PC, { riseDb: 7, relDb: -40, refrMs: 35 }) : [];

// Ausrichtung Stems → Master
let off = 0;
if (M) {
  const a = env1k(K, [S]), b = env1k(M);
  off = xcorrLag(a, b, 8000) / 1000;   // t_master = t_stem + off
}
const grid = fitGrid(kick, snare, +val('bpm', 174));
// Snare main/ghost aus Raster, Halftime pro Takt: Takt mit Snare auf 3 und keiner auf 2/4 → main = 3
const beat = grid.beat, bar = 4 * beat, posOf = t => (t - grid.down) / beat;
const barSn = new Map();
for (const s of snare) { if (s.db < -18) continue; const p = posOf(s.t), b = Math.floor(p / 4), r = Math.round(p - 4 * b); if (Math.abs(p - Math.round(p)) < 0.12) { const m = barSn.get(b) || new Set(); m.add(r % 4); barSn.set(b, m); } }
const ev = [];
for (const k of kick) ev.push({ t: k.t, type: 'kick', db: k.db });
for (const s of snare) {
  const p = posOf(s.t), b = Math.floor(p / 4), r = ((Math.round(p) % 4) + 4) % 4, on = Math.abs(p - Math.round(p)) < 0.12;
  const m = barSn.get(b) || new Set(), ht = m.has(2) && !m.has(1) && !m.has(3);
  const main = on && s.db > -18 && (ht ? r === 2 : (r === 1 || r === 3));
  ev.push({ t: s.t, type: main ? 'snare' : 'ghost', db: s.db, halftime: ht || undefined });
}
for (const h of hats) ev.push({ t: h.t, type: 'hat', db: h.db });
// Perc: Onsets aus «Hats & Breaks», die nicht schon Hat/Kick/Snare sind
const near = (L, t, d = 0.012) => L.some(o => Math.abs(o.t - t) < d);
for (const p of perc) if (!near(hats, p.t) && !near(kick, p.t) && !near(snare, p.t)) ev.push({ t: p.t, type: 'perc', db: p.db });
for (const e of ev) e.t = +(e.t + off).toFixed(5);
ev.sort((a, b) => a.t - b.t);

// Sektionen grob: Takte mit Kick oder Snare = Drums an
const lenS = (M || K).L.length / sr, nBars = Math.ceil((lenS - (grid.down + off)) / bar) + 1;
const bars = [];
for (let b = -1; b < nBars; b++) {
  const t0 = grid.down + off + b * bar, t1 = t0 + bar;
  const inBar = ev.filter(e => e.t >= t0 - 0.02 && e.t < t1 - 0.02);
  const kOne = inBar.some(e => e.type === 'kick' && Math.abs(e.t - t0) < 0.03);
  const nK = inBar.filter(e => e.type === 'kick').length, nS = inBar.filter(e => e.type === 'snare').length, nG = inBar.filter(e => e.type === 'ghost').length, nH = inBar.filter(e => e.type === 'hat').length;
  if (t1 < 0 || t0 > lenS) continue;
  bars.push({ bar: b, t: +t0.toFixed(4), kick: nK, snare: nS, ghost: nG, hat: nH, kickOnOne: kOne, drums: nK + nS > 0, halftime: inBar.some(e => e.halftime) });
}
const truth = { source: { master: val('master') && path.basename(val('master')), kick: path.basename(val('kick')), snare: path.basename(val('snare')), hats: val('hats') && path.basename(val('hats')) },
  offsetS: off, bpm: +grid.bpm.toFixed(3), beat, downbeatT: +(grid.down + off).toFixed(5), coherence: +grid.coherence.toFixed(3), bars, events: ev };
const outF = val('out', 'truth.json'); fs.writeFileSync(outF, JSON.stringify(truth));
if (val('mid')) writeMidi(val('mid'), ev.map(e => ({ ...e, t: e.t - truth.downbeatT })), grid.bpm);

const cnt = ty => ev.filter(e => e.type === ty).length, dr = bars.filter(b => b.drums);
console.log(`Versatz Stems→Master ${(off * 1000).toFixed(1)} ms · BPM ${grid.bpm.toFixed(3)} · erste 1 bei ${truth.downbeatT.toFixed(3)} s · Raster-Kohärenz ${grid.coherence.toFixed(2)}`);
console.log(`Events: Kick ${cnt('kick')} · Snare (2/4 bzw. 3) ${cnt('snare')} · Ghost/Off ${cnt('ghost')} · Hat ${cnt('hat')} · Perc ${cnt('perc')}`);
console.log(`Takte mit Drums ${dr.length}/${bars.length} · davon Kick auf der 1: ${(dr.filter(b => b.kickOnOne).length / Math.max(1, dr.length) * 100).toFixed(0)} % · Halftime-Takte ${bars.filter(b => b.halftime).length}`);
console.log(`→ ${outF}${val('mid') ? ' + ' + val('mid') : ''}`);
