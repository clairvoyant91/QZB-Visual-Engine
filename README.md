# QZB Visual Engine

Audioreaktiver Live-Visualizer für den QZB-Sound (Drum and Bass, 170–178 BPM). MilkDrop-Prinzip, moderne GPU-Visuals (WebGPU), Output an Resolume via Spout/Syphon/NDI + OSC.

- Konzept & Roadmap: [`docs/KONZEPT.md`](docs/KONZEPT.md)
- Anweisungen für Claude Code: [`CLAUDE.md`](CLAUDE.md)
- Prototypen (Phase 0–2): `prototypes/` – Single-File-HTML, in aktuellem Chrome öffnen, Audio-Input freigeben. Aktuell: `phase2.html` (Visual Engine). `#lite` an die URL hängen = weniger Partikel, halbe Auflösung.
- Analyse-Test: `node tools/analysis-harness.mjs` (Szenario-Suite, keine Abhängigkeiten) · eigene Tracks mit MIDI: [`docs/EVAL.md`](docs/EVAL.md)
- Fertige Tracks ohne MIDI: `node tools/analysis-batch.mjs a.wav b.wav --out report.html` (Selbsttest-Metriken + Zeitleisten-Report; MP3/FLAC mit installiertem ffmpeg)
- Phase-0-Stand: `prototypes/phase0.html` + `tools/analysis-harness-p0.mjs`

## Testen

| Weg | Live-Input | Datei / Testsignal | Hinweis |
|---|---|---|---|
| `prototypes/phase2.html` lokal in Chrome (Doppelklick) | ✓ | ✓ | Empfohlen für Live-Tests mit Interface |
| Lokaler Server (`npx serve prototypes` o. ä.) | ✓ | ✓ | Falls `file://` Probleme macht |
| Claude-Artifact-Link | ✗ (Mikrofon im Artifact gesperrt) | ✓ | Schnell am Handy/Rechner anschauen |

Tasten Phase 2: **← →** Preset · **1–9** Preset direkt · **A** Director an/aus · **X** Zufalls-Preset mit Bildprüfung · **M** Mutieren · **S** als Favorit speichern · **E** Editor · **− / +** Intensity · **H** Hilfe (erklärt das Overlay). HUD-Regler: Intensity, Akzent (globaler Snare/Kick/Bass-Akzent).
Tasten: **D** Overlay · **T** Tap · **R** Downbeat setzen · **[ ]** Phase ±10 ms · **F** Vollbild · **Esc** Quelle wechseln.
Im Overlay zeigt die Zeile `SRC` die Analyse-Engine: `worklet` (normal) oder `scriptproc` (Fallback, mehr Latenz).
Overlay Phase 1: Pattern-Grid (rot = Kick, weiss = Snare, Deckkraft = Wahrscheinlichkeit, ab Downbeat), `PRED` = Vorhersagen gesendet/bestätigt/verfehlt und PLL-Phasenfehler, Zeitleiste mit hohlen Markern für Vorhersagen und Zeile `B` für Bass-Stabs, `HT` = Halftime, Wobble mit Rasterwert.

Status: Phase 2.9 umgesetzt (Vorhersage v2 nach DnB-Mustern, Snare-Flash B); 2.8 (20 Bildsysteme, Wellenform, Mischmodi, Mitte-Schalter C, 43 Presets); 2.7 (Bildsysteme aus dem Audio-Verlauf, Datamosh/Smear, Raster-Wächter); 2.6 (die 1 über Takt-Grammatik, DJ-Mix-fest, Stem-Referenz-Tools); 2.5 (Editor, Preset-Speicher, geprüfter Zufall); 2.2 (Erkennung v2, Akzent-Layer); 2.1 (analog/grimey, Felder, Stempel, Bass-Tonhöhe). Offen: Phase 1.5 (Analyse an echten Tracks). Eigene Presets liegen im Browser-Speicher – lokal (file://) und im Artifact getrennt; Austausch über «JSON kopieren/importieren».
