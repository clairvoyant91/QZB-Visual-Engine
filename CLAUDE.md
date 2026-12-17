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
Phase 2.16: Info-Fenster als eine Spalte rechts (Taste D, `CONFIG.overlay`), Zustandsband, Live-Spuren Kick/Snare/Sub/Bass. Entwürfe: `prototypes/design/overlay-varianten.html`.
Phase 2.10–2.15 umgesetzt (Verbesserungsplan Stufen 1–5, KONZEPT 3.1d + 2.8g; alte Version: `prototypes/archive/phase2.9.html`): Farb-Weg (`co.mono` 1 = alter Look) mit Ebenen-Farben/Trocken-Ebene, 16 Paletten, Bloom-Mipkette, GPU-Timing + adaptive Auflösung; Kamera-Rig + 3D-Welten (`w3.*`, `cm.*`), Raymarcher mit Licht (`sd.lit`); Fluid/Physarum/Rauch (`sm.*`), Partikel-Spuren, Pixel-Sort; Laser/Licht-Rig (`lz.*`), Dramaturgie (`dr.*`: Strobe max. 3 Hz, Impact, Blackout, Übergänge), Stilfamilien im Director; Drum-Präsenz-Gate, Hat-Lock, Musik-Merkmale (riser, impact, keyHue, bassBright). 59 Presets. Kontaktbogen: `node tools/contact-sheet.mjs [--lite] [--only i,j] [--set k=v]`. Davor: Phase 2.9 umgesetzt (Vorhersage v2 nur Kick/Snare nach DnB-Mustern, Snare-Flash-Schalter; KONZEPT 2.8f). Phase 2.8: 20 Generator-Systeme, Mischmodi, Wellenform-Renderer, Mitte-Schalter, 43 Presets; KONZEPT 3.1c). Phase 2.7: Generator-Layer aus dem Audio-Verlauf, Datamosh/Smear, Raster-Wächter (KONZEPT 3.1b, 2.8e). Phase 2.6: Takt-Grammatik für die 1, DJ-Mix-Test, Stem-Referenz (KONZEPT 2.8b–d, 2.9). Phase 2.5: Editor aus dem Schema, Preset-Speicher in localStorage, Randomizer mit Bildmessung + Mutieren; siehe KONZEPT 4.4/4.5). Phase 2.2: Klassifikation v2 mit Track-Fingerabdrücken + DnB-Grammatik, globaler Akzent-Layer. Basis Phase 2.1: `prototypes/phase2.html` – WebGPU «modernes MilkDrop», analog/grimey: Bildfokus statt Mitte, analoge Felder (Scanlines/Barcode/Halbton/Höhenlinien), Event-Stempel, Analog-Composite, Master-Intensity (Schwarz bleibt schwarz), Presets mit `calm`/`build`-Varianten und `stamps`, Director-Modus «calm». Analyse wie Phase 1 + `bassLfo`, Hat-Vorhersage, Bass-Tonhöhe/`bassNote`, `stab`.
Stilvorgaben Thomas: düster, grimey, minimalistisch, analog-futuristisch; nicht mittig, keine klassischen Spiegel-/Kaleido-Visualizer, lieber eigener Inhalt und Animationen; Elemente reagieren gezielt auf erkannte Parts; Breakdowns erkennbar ruhig; Hintergrund perfektes Schwarz; kein Typo/QZB-Look.
Regressionstest Analyse: `node tools/analysis-harness.mjs --file prototypes/phase2.html`. Mit Stems: `tools/stems-truth.mjs` → `--wav master --truth truth.json`; DJ-Mix: mehrere `--wav/--truth` + `--xfade`. Echte Tracks ohne Referenz: `tools/analysis-batch.mjs` bzw. `docs/EVAL.md`. Audio-Dateien von Thomas nie committen.
Offen: Visuals weiter ausbauen (Thomas will «drastisch mehr Möglichkeiten»), fps auf echter GPU, Kick-Fehltreffer in drumlosen Teilen (DtD Precision 51 %), Lock ~6 s nach gefilterten Intro-Drums, Mix mit verstimmtem Beatmatching, Vocals (vorbereitet, aus – braucht Vocal-Stem). Weitere Stems von Thomas = beste Referenz. Echte fps und Probe-Latenz auf Thomas' GPU messen. Offen seit 2.15: fps aller neuen Systeme auf Thomas' GPU, Gate/Hat-Lock an echten Tracks (DtD) nachmessen, Schwellen der Musik-Merkmale. Nächstes: Phase 3 (Desktop-Wrapper, Stufe 6 des Plans).
