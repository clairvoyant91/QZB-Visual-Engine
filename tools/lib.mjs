// Gemeinsame Helfer für Harness und Batch: Code aus der Prototyp-HTML laden, WAV/MIDI/MP3 lesen.
import fs from 'node:fs';
import vm from 'node:vm';
import { execFileSync } from 'node:child_process';

export function loadEngine(file, ids = ['cfg', 'dsp', 'analysis', 'testsignal']) {
  const html = fs.readFileSync(file, 'utf8');
  const grab = id => { const m = html.match(new RegExp(`<script id="${id}"[^>]*>([\\s\\S]*?)</script>`)); if (!m) throw new Error('script ' + id); return m[1]; };
  const ctx = vm.createContext({ console });
  vm.runInContext(ids.map(grab).join('\n') +
    '\nglobalThis.X = { CONFIG, BAND_NAMES, QZBCore, Analyzer, genTestSignal, truthGrid, SCENARIOS, processorOptions };', ctx);
  return ctx.X;
}

export function readWav(file) {
  const b = fs.readFileSync(file); let p = 12, fmt = null, data = null;
  if (b.toString('ascii', 0, 4) !== 'RIFF' || b.toString('ascii', 8, 12) !== 'WAVE') throw new Error('kein WAV: ' + file);
  while (p + 8 <= b.length) {
    const id = b.toString('ascii', p, p + 4), sz = b.readUInt32LE(p + 4);
    if (id === 'fmt ') fmt = { tag: b.readUInt16LE(p + 8), ch: b.readUInt16LE(p + 10), sr: b.readUInt32LE(p + 12), bits: b.readUInt16LE(p + 22) };
    if (id === 'data') data = b.subarray(p + 8, Math.min(b.length, p + 8 + sz));
    p += 8 + sz + (sz & 1);
  }
  if (!fmt || !data) throw new Error('WAV ohne fmt/data');
  const tag = fmt.tag === 0xfffe ? (fmt.bits === 32 ? 3 : 1) : fmt.tag, bps = fmt.bits / 8, n = Math.floor(data.length / (bps * fmt.ch));
  const L = new Float32Array(n), R = new Float32Array(n);
  const rd = o => tag === 3 ? data.readFloatLE(o) : fmt.bits === 16 ? data.readInt16LE(o) / 32768 : fmt.bits === 24 ? data.readIntLE(o, 3) / 8388608 : data.readInt32LE(o) / 2147483648;
  for (let i = 0; i < n; i++) { const o = i * bps * fmt.ch; L[i] = rd(o); R[i] = fmt.ch > 1 ? rd(o + bps) : L[i]; }
  return { L, R, sr: fmt.sr };
}

// MP3/AAC/FLAC über ffmpeg (falls installiert) → 32-bit float stereo
export function readAudio(file) {
  if (/\.wav$/i.test(file)) return readWav(file);
  const sr = 48000;
  const raw = execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-f', 'f32le', '-ac', '2', '-ar', String(sr), '-'], { maxBuffer: 2 ** 31 });
  const f = new Float32Array(raw.buffer, raw.byteOffset, raw.length / 4), n = f.length / 2;
  const L = new Float32Array(n), R = new Float32Array(n);
  for (let i = 0; i < n; i++) { L[i] = f[2 * i]; R[i] = f[2 * i + 1]; }
  return { L, R, sr };
}

export function readMidi(file) {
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
