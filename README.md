# QZB Visual Engine

Audioreaktiver Live-Visualizer für den QZB-Sound (Drum and Bass, 170–178 BPM). MilkDrop-Prinzip, moderne GPU-Visuals (WebGPU), Output an Resolume via Spout/Syphon/NDI + OSC.

- Konzept & Roadmap: [`docs/KONZEPT.md`](docs/KONZEPT.md)
- Anweisungen für Claude Code: [`CLAUDE.md`](CLAUDE.md)
- Prototypen (Phase 0–2): `prototypes/` – Single-File-HTML, in aktuellem Chrome öffnen, Audio-Input freigeben.
- Analyse-Test: `node tools/analysis-harness.mjs` (prüft Erkennung gegen das eingebaute Testsignal, keine Abhängigkeiten)

## Testen

| Weg | Live-Input | Datei / Testsignal | Hinweis |
|---|---|---|---|
| `prototypes/phase0.html` lokal in Chrome (Doppelklick) | ✓ | ✓ | Empfohlen für Live-Tests mit Interface |
| Lokaler Server (`npx serve prototypes` o. ä.) | ✓ | ✓ | Falls `file://` Probleme macht |
| Claude-Artifact-Link | ✗ (Mikrofon im Artifact gesperrt) | ✓ | Schnell am Handy/Rechner anschauen |

Tasten: **D** Overlay · **T** Tap · **R** Downbeat setzen · **[ ]** Phase ±10 ms · **F** Vollbild · **Esc** Quelle wechseln.
Im Overlay zeigt die Zeile `SRC` die Analyse-Engine: `worklet` (normal) oder `scriptproc` (Fallback, mehr Latenz).

Status: Phase 0 umgesetzt, Live-Test mit echten Tracks offen.
