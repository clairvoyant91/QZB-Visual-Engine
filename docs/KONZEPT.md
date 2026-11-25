# QZB Visual Engine – Konzept & Leitfaden

Stand: 25.11.2026 · Status: Phase 0 umgesetzt, Live-Test offen

## 0. Kurzfassung

Drei klar getrennte Teile:

1. **Analyse-Engine** – extrahiert aus einem Stereo-Live-Stream DnB-spezifische Features.
2. **Modulations-Matrix** – verbindet Features mit beliebigen Visual-Parametern (modernes Pendant zu MilkDrops Per-Frame/Per-Pixel-Gleichungen).
3. **Render-Engine** – GPU-basiert (Shader), Layer-System, Presets.

Output an Resolume via Spout/Syphon/NDI, Feature-Daten zusätzlich via OSC. Mapping/Projektion ist nicht Teil dieses Tools.

Hinweis: Ein eigenes «Claude-Animationssystem» gibt es nicht – gemeint ist, dass Shader- und Animationslogik mit Claude geschrieben werden.

---

## 1. Tech-Stack

| Option | Pro | Contra |
|---|---|---|
| **A – TouchDesigner** | Am schnellsten produktiv, Spout/NDI/Audio-CHOPs nativ | Node-basiert, weniger direkt per Code mit Claude steuerbar |
| **B – WebGPU + Electron/Tauri** ✅ | HTML/JS-Workflow, WGSL-Compute (Mio. Partikel), Wrapper für Spout/NDI/MIDI/OSC/Link | Wrapper-Bindings müssen erst getestet werden |
| **C – Nativ (Rust + wgpu)** | Maximale Performance, minimale Latenz | Deutlich mehr Aufwand – sinnvoll als späterer Port |

**Entscheid (Einschätzung):** B. Phase 0–2 als Single-File-HTML im Browser, ab Phase 3 Desktop-Wrapper.

**unklar:** Reifegrad von Spout- und NDI-Bindings für Electron/Node → früh testen (grösster technischer Risikofaktor).

---

## 2. Analyse-Engine

### 2.1 Input
- Live-Line-In / Audio-Interface via `getUserMedia` (Phase 0–2), später nativer Capture im Wrapper.
- 48 kHz, Stereo; Analyse auf Mono-Summe + optional Side-Signal (Stereo-Breite als Feature).
- Eingangs-Gain + Auto-Gain (langsamer AGC), damit Club-Pegel und Line-Pegel gleich reagieren.

### 2.2 Bänder (Crossover-Filterbank im AudioWorklet, nicht reine FFT)

| Band | Bereich | Zweck |
|---|---|---|
| Sub | 30–60 Hz | Sub-Energie, Drop-Erkennung |
| Kick Body | 50–100 Hz | Kick-Onsets |
| Kick Click | 2–5 kHz | Kick-Transienten (kombiniert mit Body) |
| Snare Body | 180–250 Hz | Snare-Onsets |
| Snare Crack | 3–8 kHz | Snare-Transienten |
| Reese / Mids | 100–800 Hz | Bass-Bewegung, Wobble-Rate |
| Hats / Air | 8–16 kHz | Hat-Dichte, Riser |

- Linkwitz-Riley- oder Biquad-Bandpässe.
- Pro Band eigener Envelope-Follower mit separater Attack/Release.
- Zusätzlich FFT (2048/4096) für Spectral Centroid, Flux, Flatness.

### 2.3 Onset-Detection
- Spectral Flux pro Band.
- Adaptive Schwelle: gleitender Median + k·MAD.
- Refractory-Period pro Band (z. B. Kick 80 ms, Hats 30 ms).

### 2.4 Tempo & Phase
- BPM-Suche auf 170–178 einschränken; Halftime (≈ 87) als eigener Modus.
- Autokorrelation / Comb-Filterbank auf der Onset-Funktion → Tempo.
- PLL für Beat-Phase, Bar-Phase (4/4), Phrasen-Phase (8/16/32 Takte).
- **Overrides:** Ableton Link (exakte Phase bei Live-Sets), Tap-Tempo, MIDI-Clock, manuelles Nudge (± Phase).

### 2.5 DnB-spezifische Kick/Snare-Klassifikation
- Bei bekanntem Raster liegen Snares fast immer auf Beat 2 und 4.
- Klassifikation = spektrale Merkmale (Band-Ratio, Centroid am Onset) × Positions-Prior aus dem Beat-Raster.
- Deutlich robuster im Vollmix als rein spektral.
- Ghost-Notes / Breaks: Onsets ausserhalb 2/4 mit Snare-Charakteristik → «Break-Snare»-Event (separat mappbar).

### 2.6 Struktur / Phrasen
- **Breakdown:** Sub-Energie fällt weg, Langzeit-RMS (4–8 Takte) sinkt.
- **Build-up:** Hat-Dichte steigt, Spectral Centroid steigt, Noise-Anteil (Riser) steigt.
- **Drop:** Sub + Kick kehren auf Phrasengrenze zurück → vorhersagbar, Szenenwechsel exakt auf der 1 möglich.
- **Fill:** Onset-Dichte im letzten Takt einer Phrase deutlich erhöht.

### 2.7 Reese-Bewegung
- Modulationsrate im Mid-Band messen (Amplituden-/Centroid-Modulation) → Wobble-Rate als eigener kontinuierlicher Modulator.

### 2.8 Feature-Bus (einzige Schnittstelle zwischen Analyse und Rendering)

```text
continuous:  sub, kick, snare, mids, hats, rms, centroid, flux, flatness, width, wobbleRate, energyLong
events:      kick, snare, breakSnare, hat, drop, breakdownStart, buildStart, fill, phraseStart
clock:       bpm, beatPhase (0–1), barPhase (0–1), phrasePhase (0–1), beatIndex, barIndex, halftime (bool)
```

### 2.9 Ground Truth & Evaluation
- Aus eigenen Ableton-Projekten Drum-MIDI + Bounce exportieren → objektive Messung von Precision/Recall pro Event-Typ und Phasenfehler.
- Testset: eigene Tracks, DJ-Mixe (inkl. Halftime-Wechsel, Amen-Edits, Liquid vs. Neuro).
- Optional später: kleiner ML-Klassifikator, trainiert auf eigenen Stems (Labels automatisch aus Stems ableitbar).

---

## 3. Render-Engine

### 3.1 Layer
1. **Feedback / Warp** – Kern von MilkDrop: letzter Frame wird über ein Bewegungsfeld verzerrt und ausgeblendet. Modernisiert mit Curl-Noise-Flowfields und SDF-abgeleiteten Bewegungsfeldern.
2. **GPU-Partikel** – 1–4 Mio. via Compute-Shader, Attraktion/Repulsion an SDF-Formen, Curl-Noise.
3. **Raymarched SDF-Szenen** – Tunnel, brutalistische Strukturen, Monolithe.
4. **Kinetische Typo** – MSDF-Fonts (QZB, Tracktitel), Glitch/Zerfall/Rekonstruktion.
5. **Post** – Bloom, chromatische Aberration, Grain, Datamosh-Feedback, LUTs.

### 3.2 Ästhetik-Leitlinie
Dunkel, minimalistisch, underground, typografisch präzise. Reduzierte Paletten (Schwarz/Weiss + max. 1 Akzentfarbe pro Szene), harte Kontraste, Negativraum. Strobing dosiert und an Struktur gebunden.

---

## 4. Modulations-Matrix & Animation

### 4.1 Matrix
Jeder Visual-Parameter kann von jedem Feature moduliert werden (Ableton/Bitwig-Modulator-Prinzip). Pro Verbindung:
- Kurve (linear, exp, log, S-Kurve)
- Smoothing (Attack/Release)
- Quantisierung aufs Beat-Raster (1/16, 1/8, 1/4, Bar, Phrase)
- Event-getriggerte Hüllkurven (ADSR)
- Springs (physikalische Federn) statt fixem Easing → organisches Nachschwingen

### 4.2 Mapping-Startpunkte

| Quelle | Visuelle Reaktion |
|---|---|
| Kick | Kamera-Impuls, Feedback-Zoom |
| Snare (2 + 4) | Harter Cut, Shatter, Typo-Glitch, Frame-Invert |
| Break-Snare | Kleinere Glitches, Detail-Splitter |
| Sub | Displacement, Vignette-Atmen, langsamer Warp |
| Reese-Wobble | Turbulenz, Chroma-Split |
| Hats / Breaks | Partikel-Emission, Feinstruktur |
| Breakdown | Ruhig, atmosphärisch, wenig Strobe |
| Build-up | Intensität und Tempo steigen, Bild «zieht sich zusammen» |
| Drop | Szenenwechsel exakt auf der 1 |
| Halftime | Bewegungs-Tempo halbieren |

### 4.3 Presets & Director
- Preset = JSON (Szenengraph + Matrix + Parameter).
- Morphing zwischen Presets auf Phrasengrenzen (taktgenau statt zeitbasiert wie bei MilkDrop).
- «Director»/Autopilot: wählt Szenen anhand von Struktur (Breakdown/Build/Drop) und Energie; manuell übersteuerbar.

---

## 5. Output & Steuerung

- **Video:** Spout (Win), Syphon (Mac), NDI (Netzwerk, mehr Latenz).
- **Layer getrennt mit Alpha** ausgeben (z. B. Partikel, Typo, Hintergrund) → freies Compositing in Resolume.
- **OSC-Out:** Feature-Bus an Resolume → auch Resolume-Effekte reagieren auf Kick/Snare.
- **MIDI-In:** Live-Steuerung (Push): Szenen, Intensität, Strobe-Freigabe, Blackout, Tap.
- **Ableton Link:** Tempo-/Phasen-Sync.
- **Latenz:** Ziel < 30 ms Audio→Bild; globaler Offset-Regler für Beamer/LED-Wand. Beat-Vorhersage erlaubt Pre-Scheduling quantisierter Events.

---

## 6. Roadmap

| Phase | Inhalt | Ergebnis |
|---|---|---|
| **0** | Browser-Prototyp: Live-Input, Bänder, Onsets, BPM/Phase, Debug-Overlay, erster Feedback/Warp-Layer | Single-File-HTML |
| **1** | Analyse robust: Kick/Snare-Klassifikation, Phrasen, Halftime; Evaluation gegen MIDI-Ground-Truth | Messbare Erkennungsqualität |
| **2** | Render-Engine: Feedback, Partikel, SDF, Typo, Post; Modulations-Matrix; Preset-Format | Erste Show-taugliche Szenen |
| **3** | Desktop-Wrapper: Spout/NDI, OSC, MIDI, Link | Resolume-Integration |
| **4** | Director, Preset-Bibliothek, Show-UI | Live-Einsatz |
| **5** | Optional: ML-Klassifikator, nativer Port (Rust/wgpu) | Performance / Robustheit |

---

## 7. Risiken & offene Punkte

- **Beat-Tracking bei Breaks** (Amen-Edits, Halftime-Wechsel) → Link + Tap von Anfang an als Fallback.
- **Spout/NDI aus Electron/Tauri** → unklar, früh prototypen (Phase 1 parallel).
- **WebGPU-Feature-Support** im gewählten Wrapper → vor Phase 3 prüfen.
- **Pegel im Club** (Limiter, Kompression am Master) → AGC und relative statt absolute Schwellen.
- **Hardware:** dedizierte GPU (RTX-Klasse) für 4K / Multi-Layer-Output.

---

## 8. Status-Log

- 25.11.2026 – Konzept erstellt.
- 25.11.2026 – **Phase 0 umgesetzt** (`prototypes/phase0.html`, Test-Harness `tools/analysis-harness.mjs`).
  - Messung gegen synthetisches Testsignal (32 Takte @174, 2.2 Loops, 48 kHz): BPM 174.02, Lock nach 3.3 s, Phasenfehler Ø 0.9 ms (max 4.4 ms), Downbeat 96 % der Takte (Rest = Einschwingen), F1 Kick 99.3 %, Snare (Backbeat) 97.0 %, Hats 98.1 %. Breakdown +0.16 Takte, Build +0.67 Takte (Dichte-Fenster 1 Takt), Drop exakt auf der 1. Robust bei 44.1 kHz und mit Rauschen (−30 dB); bei −20 dB Rauschen fallen nur Hats ab.
  - Abweichungen vom Konzept: Kick/Snare-Klassifikation über Band-Verhältnisse des Leistungszuwachses (kickBody/snareBody, snareBody/snareCrack) statt reiner dB-Anstiege – dB-Anstiege kippen, wenn ein Band vorher leer ist (Build ohne Sub). Tempo: ACF nur für Lock und Sprünge, Feinkorrektur durch PLL 2. Ordnung. Ohne Drums (Breakdown) läuft die Clock frei.
  - Einschätzung: Klassifikator ist auf das Testsignal kalibriert (`CONFIG.classify`) – an echten Tracks nachjustieren.
  - Offen: Reese-Wobble-Rate funktioniert ohne Drums (1/8 korrekt), im vollen Mix nicht → Phase 1 mit HPSS (harmonisch/perkussiv-Trennung). Fill-Event noch nicht implementiert. Detektionslatenz Kick/Snare ≈ 16 ms Klassifikationsfenster + 10.7 ms Batch → bei Live-Input über 30 ms-Ziel; Phase 1: grid-basierte Vorhersage (Events auf erwarteten Grid-Positionen vorziehen).
  - Gefunden: Chrome blockiert Blob-AudioWorklets bei `file://` → Data-URL-Fallback; ScriptProcessor als letzter Fallback. Im Claude-Artifact ist das Mikrofon gesperrt.
