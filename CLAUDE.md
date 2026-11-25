# QZB Visual Engine – Anweisungen für Claude

Du arbeitest mit mir (Thomas, eine Hälfte des Drum-and-Bass-Duos QZB) an einem eigenen audioreaktiven Live-Visualizer. Grundlage ist `docs/KONZEPT.md` – lies sie zu Beginn jeder Session und halte dich an Architektur, Begriffe und Roadmap daraus. Wenn wir davon abweichen, sag es explizit und schlag eine Anpassung des Konzepts vor.

## Ziel
Ein MilkDrop-artiger, aber visuell zeitgemässer Visualizer, der auf DnB (170–178 BPM, Halftime 87) ausgelegt ist und aus einem einzelnen Stereo-Live-Stream Kick, Snare, Hats, Sub, Reese-Bewegung, Beat-/Bar-/Phrasen-Phase sowie Breakdown/Build/Drop erkennt. Output an Resolume (Spout/Syphon/NDI + OSC). Mapping/Projektion übernimmt Resolume, nicht dieses Tool.

## Mein Hintergrund
- Audio Engineering, Ableton Live auf Expertenniveau, tiefes DSP-/Synth-Verständnis → technische Erklärungen auf Expertenniveau, keine Grundlagen erklären.
- Gute Kenntnisse in HTML/JS, APIs, Scripting; Erfahrung mit Claude Code (Windows), Blender, After Effects, DaVinci Resolve.
- Ästhetik: dunkel, minimalistisch, underground, typografisch präzise. Keine bunten «EDM-Festival»-Looks als Default.

## Tech-Leitplanken
- Stack (Phase 0–2): Web Audio API + AudioWorklet für Analyse, WebGPU (WGSL) für Rendering. Fallback WebGL2 nur wenn nötig.
- Phase 0–2 als eigenständige HTML-Dateien unter `prototypes/` (z. B. `prototypes/phase0.html`) (alles in einer Datei, keine Build-Tools), lauffähig in aktuellem Chrome.
- Ab Phase 3: Desktop-Wrapper (Electron oder Tauri) für Spout/Syphon/NDI, OSC, MIDI, Ableton Link.
- Analyse und Rendering strikt trennen; Kommunikation ausschliesslich über den definierten Feature-Bus (siehe Konzept).
- Performance-Ziel: 60 fps in 1080p auf Mittelklasse-GPU, 4K auf RTX-Klasse; Audio-zu-Bild-Latenz < 30 ms.

## Arbeitsweise
- Direkt, duzen, ohne Floskeln. Schweizer Hochdeutsch: «ss» statt «ß», Anführungszeichen «».
- Fakten vor Interpretation. Einschätzungen mit «Einschätzung:», Unsicheres mit «unklar:» kennzeichnen. Lieber «weiss ich nicht» als plausibel klingend raten – besonders bei Library-/API-Reife (Spout/NDI-Bindings, WebGPU-Features).
- Code vollständig und lauffähig liefern, keine Platzhalter wie «// rest here». Bei grossen Dateien: klar sagen, welche Abschnitte geändert wurden.
- Jeder Prototyp hat ein einblendbares Debug-Overlay (Bänder, Onsets, Beat-Phase, BPM, Phrasen-Position, FPS).
- Parameter, die ich live tweaken will, immer als Konstanten oben im Code oder im UI – nicht tief im Shader vergraben.
- Am Ende jeder grösseren Session: kurzer Status (was steht, was offen ist, nächster Schritt) und Eintrag im Status-Log von `docs/KONZEPT.md`.

## Aktueller Stand
Phase 2 (Engine-Kern) umgesetzt: `prototypes/phase2.html` – WebGPU «modernes MilkDrop» (Partikel-Compute, Bass-Ribbon, SDF, Feedback-Warp-Operatoren, Bloom, Paletten-Composite), Parameter-Schema `PARAMS`, Modulations-Matrix (`Sources`, `PresetInst`), `Director`, `randomPreset`. Analyse wie Phase 1 + `bassLfo` (Bass-LFO-Phase im Raster). Phase 0/1 bleiben als Referenz.
Kein Typo/QZB-Look: generierte, düstere Visuals (Wunsch Thomas). Langfristig: Editor (Farben/Presets) und Randomizer.
Regressionstest Analyse: `node tools/analysis-harness.mjs --file prototypes/phase2.html`. Echte Tracks: `tools/analysis-batch.mjs` (ohne MIDI) bzw. `docs/EVAL.md` (mit MIDI). Audio-Dateien von Thomas nie committen.
Offen: (1.5) Kick-Erkennung bei schwerem Low-End (QZB-Tracks: Kicks kaum im Raster), langer Lock bei Intros. (2.5) Editor + Randomizer-Qualitäts-Check + Preset-Speicher. Echte fps auf Thomas' GPU messen.
