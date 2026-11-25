# QZB Visual Engine

Audioreaktiver Live-Visualizer für den QZB-Sound (Drum and Bass, 170–178 BPM). MilkDrop-Prinzip, moderne GPU-Visuals (WebGPU), Output an Resolume via Spout/Syphon/NDI + OSC.

- Konzept & Roadmap: [`docs/KONZEPT.md`](docs/KONZEPT.md)
- Anweisungen für Claude Code: [`CLAUDE.md`](CLAUDE.md)
- Prototypen (Phase 0–2): `prototypes/` – Single-File-HTML, in aktuellem Chrome öffnen, Audio-Input freigeben. Aktuell: `phase1.html`.
- Analyse-Test: `node tools/analysis-harness.mjs` (Szenario-Suite, keine Abhängigkeiten) · eigene Tracks: [`docs/EVAL.md`](docs/EVAL.md)
- Phase-0-Stand: `prototypes/phase0.html` + `tools/analysis-harness-p0.mjs`

## Testen

| Weg | Live-Input | Datei / Testsignal | Hinweis |
|---|---|---|---|
| `prototypes/phase1.html` lokal in Chrome (Doppelklick) | ✓ | ✓ | Empfohlen für Live-Tests mit Interface |
| Lokaler Server (`npx serve prototypes` o. ä.) | ✓ | ✓ | Falls `file://` Probleme macht |
| Claude-Artifact-Link | ✗ (Mikrofon im Artifact gesperrt) | ✓ | Schnell am Handy/Rechner anschauen |

Tasten: **D** Overlay · **T** Tap · **R** Downbeat setzen · **[ ]** Phase ±10 ms · **F** Vollbild · **Esc** Quelle wechseln.
Im Overlay zeigt die Zeile `SRC` die Analyse-Engine: `worklet` (normal) oder `scriptproc` (Fallback, mehr Latenz).
Overlay Phase 1: Pattern-Grid (rot = Kick, weiss = Snare, Deckkraft = Wahrscheinlichkeit, ab Downbeat), `PRED` = Vorhersagen gesendet/bestätigt/verfehlt und PLL-Phasenfehler, Zeitleiste mit hohlen Markern für Vorhersagen und Zeile `B` für Bass-Stabs, `HT` = Halftime, Wobble mit Rasterwert.

Status: Phase 1 umgesetzt (synthetisch validiert), Test mit echten Tracks offen.
