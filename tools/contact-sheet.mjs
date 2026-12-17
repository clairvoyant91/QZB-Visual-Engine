#!/usr/bin/env node
// Kontaktbogen: rendert Presets des Prototyps headless (Chromium + WebGPU/SwiftShader oder echte GPU)
// mit dem eingebauten Testsignal und schreibt Standbilder + eine HTML-Übersicht.
//
//   node tools/contact-sheet.mjs [--file prototypes/phase2.html] [--out /tmp/contact] [--only 0,3,7] [--states drop,breakdown,build]
//                                [--w 640 --h 360] [--settle 1800] [--scenario standard] [--gpu] [--timing]
//
// --gpu      : echte GPU statt SwiftShader (nur sinnvoll auf einem Rechner mit Grafikkarte, nicht im Container)
// --timing   : GPU-Zeiten pro Pass (timestamp-query) und CPU-Frame-Zeit pro Preset mitschreiben
// Ergebnis   : <out>/index.html, <out>/*.png, <out>/report.json (Fehler aus der Konsole, Bildmessung, Zeiten)
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { execSync } from 'node:child_process';

const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require('playwright')); }
catch (e) { ({ chromium } = require(join(execSync('npm root -g').toString().trim(), 'playwright'))); }

const args = process.argv.slice(2), opt = k => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : undefined; }, flag = k => args.includes('--' + k);
const file = resolve(opt('file') || 'prototypes/phase2.html');
const out = resolve(opt('out') || '/tmp/qzb-contact');
const W = +(opt('w') || 640), H = +(opt('h') || 360), settle = +(opt('settle') || 1800);
const states = (opt('states') || 'drop').split(',');
const scenario = opt('scenario') || 'standard';
// --set co.mono=0,co.palette=8 : Basiswerte aller Presets für diesen Lauf überschreiben (Look-Vergleiche)
const setOv = Object.fromEntries((opt('set') || '').split(',').filter(Boolean).map(kv => { const [k, v] = kv.split('='); return [k, +v]; }));
mkdirSync(out, { recursive: true });

const gpuArgs = flag('gpu') ? ['--enable-unsafe-webgpu', '--enable-features=Vulkan'] :
  ['--enable-unsafe-webgpu', '--enable-features=Vulkan', '--use-vulkan=swiftshader', '--use-webgpu-adapter=swiftshader', '--use-gl=angle', '--use-angle=vulkan'];
const browser = await chromium.launch({ args: [...gpuArgs, '--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
const log = [];
page.on('console', m => { if (['error', 'warning'].includes(m.type())) log.push(`[${m.type()}] ${m.text()}`); });
page.on('pageerror', e => log.push('[pageerror] ' + e.message));
await page.goto(pathToFileURL(file).href + '#noadapt' + (flag('lite') ? '#lite' : ''));
await page.selectOption('#scn', scenario);
await page.click('#bTest');
await page.waitForFunction(() => window.QZB && QZB.renderer && QZB.analyzer, null, { timeout: 30000 });
await page.evaluate(ov => { window.__setOv = ov; }, setOv);
await page.evaluate(() => { QZB.overlay.visible = false; document.getElementById('hud').style.display = 'none'; QZB.director.auto = false; });
// Einrasten lassen (Testsignal), damit Raster-Quellen laufen
await page.waitForTimeout(+(opt('warm') || 6000));

const n = await page.evaluate(() => QZB.PRESETS.length);
const only = opt('only') ? opt('only').split(',').map(Number) : [...Array(n).keys()];
const report = { file, W, H, scenario, states, presets: [], log };
for (const i of only) {
  const entry = await page.evaluate(i => { const p = QZB.PRESETS[i]; return { i, name: p.name, tags: p.tags, family: p.family || '' }; }, i);
  entry.shots = [];
  for (const st of states) {
    await page.evaluate(([i, st]) => {
      QZB.src.preview = st.toUpperCase(); QZB.src.previewProg = 1;
      const d = QZB.PRESETS[i], ov = window.__setOv || {};
      QZB.director.go(Object.keys(ov).length ? { ...d, base: { ...d.base, ...ov }, calm: d.calm && { ...d.calm, ...ov }, build: d.build && { ...d.build, ...ov } } : d, 0, QZB.analyzer.bpm || 174);
      if (QZB.renderer.resetTiming) QZB.renderer.resetTiming();
    }, [i, st]);
    await page.waitForTimeout(settle);
    const png = `p${String(i).padStart(2, '0')}_${st}.png`;
    await page.locator('#gfx').screenshot({ path: join(out, png) });
    const m = await page.evaluate(() => QZB.renderer.probe(3000));
    const tm = await page.evaluate(() => QZB.renderer.timing ? QZB.renderer.timing() : null);
    entry.shots.push({ st, png, probe: m, timing: tm });
  }
  report.presets.push(entry);
  process.stdout.write(`${entry.i} ${entry.name} ${entry.shots.map(s => s.probe ? `${s.st}:${s.probe.mean.toFixed(3)}/${s.probe.coverage.toFixed(2)}` : s.st + ':–').join(' ')}\n`);
}
writeFileSync(join(out, 'report.json'), JSON.stringify(report, null, 1));
const esc = s => String(s).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
const html = `<!doctype html><meta charset="utf-8"><title>QZB Kontaktbogen</title>
<style>body{background:#000;color:#ccc;font:12px ui-monospace,monospace;margin:16px}.g{display:grid;grid-template-columns:repeat(auto-fill,minmax(${Math.min(W, 420)}px,1fr));gap:14px}
img{width:100%;display:block;border:1px solid #222}.n{margin:4px 0 2px;color:#eee}.s{color:#777}pre{color:#c66;white-space:pre-wrap}</style>
<h3>QZB Kontaktbogen · ${esc(scenario)} · ${W}×${H} · ${new Date().toISOString().slice(0, 16)}</h3>
${log.length ? `<pre>${esc(log.slice(0, 40).join('\n'))}</pre>` : ''}
<div class="g">${report.presets.map(p => p.shots.map(s => `<div><img src="${s.png}"><div class="n">${p.i} · ${esc(p.name)} · ${s.st}</div>
<div class="s">${esc(p.family)} ${s.probe ? `Luma ${s.probe.mean.toFixed(3)} · Deckung ${(s.probe.coverage * 100).toFixed(0)} % · Clip ${(s.probe.clip * 100).toFixed(1)} %` : 'keine Messung'}
${s.timing ? ' · GPU ' + s.timing.total.toFixed(2) + ' ms' : ''}</div></div>`).join('')).join('\n')}</div>`;
writeFileSync(join(out, 'index.html'), html);
// Gesamtbild (sheet.png) zum schnellen Durchsehen
const sp = await browser.newPage({ viewport: { width: 1300, height: 800 } });
await sp.goto(pathToFileURL(join(out, 'index.html')).href); await sp.waitForTimeout(300);
await sp.screenshot({ path: join(out, 'sheet.png'), fullPage: true });
await browser.close();
console.log(`→ ${join(out, 'index.html')} (${log.length} Konsolen-Meldungen)`);
if (log.length) console.log(log.slice(0, 10).join('\n'));
