# Analyse mit eigenen Tracks prüfen

Der Harness vergleicht die Erkennung mit der Drum-Spur aus dem Ableton-Projekt (Ground Truth).

## 1. Export aus Ableton

1. **Audio:** Arrangement ab **1.1.1** markieren → *Export Audio/Video* → WAV, 44.1 oder 48 kHz, 16/24/32-bit (float ok), Master. Keine Normalisierung nötig.
2. **Drum-MIDI:** Die Drum-Spur(en) ebenfalls ab 1.1.1 als einen Clip konsolidieren (`Ctrl+J`), Rechtsklick auf den Clip → *Export MIDI Clip…*.
   - Wenn Kick/Snare/Hats auf mehreren Spuren liegen: Noten in eine Spur zusammenkopieren oder pro Spur exportieren und die Map anpassen.
   - Gesampelte Breaks ohne MIDI können nicht bewertet werden – dann nur die MIDI-Anteile exportieren.
3. **Noten-Mapping:** Standard ist General-MIDI-Drum-Rack (C1 = 36 Kick, D1 = 38 Snare, F#1 = 42 Hat). Abweichend: eigene Map als JSON, Vorlage `tools/drum-map.example.json`.

unklar: Ob Abletons *Export MIDI Clip* das Projekttempo in die Datei schreibt, ist nicht getestet. Deshalb das Tempo im Zweifel mit `--bpm` angeben.

## 2. Ausführen

```bash
node tools/analysis-harness.mjs --wav track.wav --mid drums.mid --bpm 174
# optional:
#   --map tools/drum-map.example.json   eigenes Noten-Mapping
#   --offset 0.0                         Versatz in s, falls MIDI und Audio nicht exakt gleich starten
#   --json                               Metriken zusätzlich als JSON
```

Ausgabe: BPM, Lock-Zeit, Phasenfehler, Downbeat-Trefferquote, Precision/Recall/F1 und Latenz je Kick/Snare/Hat, Anzahl Vorhersagen.

## 3. Lesen

- **Snare main** = Snares auf Beat 2/4 (aus dem MIDI-Raster abgeleitet). In Halftime-Parts ist «Snare alle» aussagekräftiger.
- **Latenz** = Zeitpunkt, zu dem das Event beim Renderer ankommt, minus echter Onset. Vorhergesagte Treffer liegen bei ≈ 0 ms, erkannte bei ≈ 25–30 ms.
- Bei Abweichungen: Werte in `CONFIG.classify` / `CONFIG.onset` in `prototypes/phase1.html` anpassen und erneut laufen lassen. Danach die Szenario-Suite (`node tools/analysis-harness.mjs`) prüfen, damit nichts anderes kippt.

## 4. Szenario-Suite (synthetisch)

`node tools/analysis-harness.mjs` läuft über alle Szenarien des eingebauten Generators (Standard, Halftime, Amen, Liquid, Neuro, Tempo-Sprung) und druckt eine Übersicht. `--scenario <name>` zeigt Details, `--sr 44100` und `--noise 0.03` testen Robustheit.
