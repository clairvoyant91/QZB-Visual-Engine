# QZB Visual Engine – Konzept & Leitfaden

Stand: 25.11.2026 · Status: Phase 2.1 (analog/grimey, Felder, Stempel, Bass-Tonhöhe) umgesetzt, Analyse-Nachschärfung (Phase 1.5) folgt mit weiteren Tracks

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
- ~~Modulationsrate im Mid-Band messen~~ → **seit Phase 1:** HPSS (STFT 1024/256, Median über Zeit/Frequenz) im DSP-Kern, harmonische Energie im Band **400–1600 Hz** (Reese-Obertöne; Kick-Sweep und Snare-Body liegen tiefer und werden von HPSS allein nicht sauber getrennt).
- Rate nur aus tempo-synchronen Kandidaten (1/4, 1/8T, 1/8, 1/16T, 1/16), Hochpass über 2 Beats gegen Schwebungen/Notenwechsel.
- Grenze: gegatete Bass-Stabs (Neuro) sind perkussiv → HPSS entfernt sie, ein LFO darunter ist dann nicht messbar.

### 2.6a Klassifikation v2 (seit Phase 2.2)
Problem (Thomas): Hats werden als Snare erkannt; in DnB liegen Snares auf 2/4 (Halftime 3), Snares daneben sind fast immer Ghosts, Hats laufen rhythmisch über alles (auch auf Kick/Snare), auf der 1 liegt im laufenden Beat fast immer eine Kick.
- **Drei Klassen** Kick / Snare / Hat statt zwei. Bisher landete ein Treffer mit Crack-Energie ohne Körper rechnerisch bei «Snare».
- **Anstiegsprofil** pro Treffer: Anstieg in Kick-Körper, Kick-Click, Snare-Körper, Snare-Crack, Hats – jeweils relativ zum laufenden Bandmaximum.
- **Fingerabdrücke pro Track:** im laufenden Drop (Raster seit ≥ 8 Takten stabil) wird gelernt: Treffer auf der 1 → Kick-Profil, auf 2/4 mit Snare-Körper → Snare-Profil, übrige 16tel ohne Körper → Hat-Profil. Verglichen wird die **Form** (Körper/Click/Crack relativ zum stärksten dieser Bänder) → Ghost-Snare = Snare-Form, nur leiser; Hats auf Kick/Snare verfälschen den Vergleich nicht.
- **DnB-Grammatik:** Priors für 1/Backbeat/übrige 16tel + gelerntes Pattern; im Drop hart: Drum-Treffer auf 2/4 = Snare (ausser klar Kick), auf der 1 = Kick, sofern Low-End oder Click messbar. Snare neben dem Backbeat = Ghost (`breakSnare`).
- **Gleichzeitige Hats:** liegt der Hat-Anstieg > 6 dB über dem Profil der Klasse, wird zusätzlich ein Hat gemeldet.
- **Pattern-Gewichtung:** Snares zählen im Pattern nach Lautstärke relativ zur lautesten Snare → Ghosts beeinflussen Downbeat/Halftime/Vorhersage kaum.
- Messung: Roller-Szenario (laute, helle 16tel-Hats auf allem) Hat-als-Snare 46 % → 17 %, Snare gesamt 71 → 89 %, Hats 81 → 97 %, falsche Vorhersagen 42 → 4. Echte Tracks: Ghosts/Takt −40…−70 %, Kick auf der 1 bei «Surface Tension» 3 → 57 %, Snare auf 2/4 weiter 66–77 % der Drop-Takte (Grenze: Downbeat-/Rasterwechsel) → mit weiteren Tracks nachschärfen.

### 2.7a Bass-Tonhöhe und Mid-Stabs (seit Phase 2.1)
- **Bass-Tonhöhe:** Tiefpass 150 Hz (2× Biquad) → ÷16 → YIN (30–120 Hz, Fenster 70 ms) im DSP-Kern. Sperre 170 ms nach Kicks (Kick-Sweep/-Ausklang ist selbst tonal), Median über 9 Messungen, Hysterese 0.75 Halbtöne. Event `bassNote {note, dir}` bei stabilem Wechsel. Test: 89–98 % der Drop-Zeit richtige Note (±½ HT), 9–15 Notenwechsel pro 2 Loops.
- **Mid-Stab (experimentell):** Anstieg ≥ 6 dB der HPSS-harmonischen 400–1600-Hz-Energie in ~21 ms, nicht an Drum-Onsets → Event `stab` (Chords, Stabs, Vocal-Einsätze, Reese-Bewegung). Keine Ground Truth; ~1 pro Sekunde bei echten Tracks.

### 2.8a Pattern-Memory (seit Phase 1)
- Wahrscheinlichkeit für Kick/Snare pro 16tel (absolut zum Beat-Raster), EMA pro Takt (`alpha` 0.5).
- Daraus: **Downbeat + Halftime** (Hypothesen-Score über 4 Rotationen × normal/halftime), **Klassifikations-Prior** (P(Kick) − P(Snare) am Step), **Grid-Vorhersage** und **Fill-Erkennung** (Drum-Dichte der letzten 2 Beats vs. Ø der letzten Drop-Takte).
- **Grid-Vorhersage:** Steps mit P ≥ 0.8 werden ~16 ms vor dem Grid-Zeitpunkt als Event gesendet (`predicted: true`), der echte Treffer bestätigt nur. Gesperrt bei unsicherer Phase (PLL-Fehler > 6 ms), im letzten Takt vor 4er-Grenzen, nach einem Fill und nach einem Fehltreffer bis Taktende.
- **Bass-Stab:** Low-End-Transient ohne Click und leise → Event `bass` statt `kick`.
- **Hats** (seit 2.1) ebenfalls im Pattern-Memory und vorhergesagt (Schwelle 0.85, eigene Sperre nach Fehltreffer). Hat-Latenz Ø 26 ms statt 35 ms.

### 2.8b Takt-Grammatik: die 1 ohne eigene Labels (seit Phase 2.6)
Befund an «Dreams To Dust» mit Stems: Tempo und Phase sassen (94 % der Drum-Takte ±25 ms), aber die 1 lag fast im ganzen Track **2 Beats daneben** (12 % korrekt). Ursache: Kreislauf. Die Kick-/Snare-Profile lernten «Kick = was auf der vermeintlichen 1 liegt»; war die 1 einmal falsch, lernten sie Falsches, und die falschen Labels bestätigten die falsche 1. Der DtD-Kick hat kaum Anstieg im Kick-Band (Sub/Reese liegt schon drauf), seine Energie sitzt bei 180–250 Hz → wurde als Snare klassifiziert.
- **Grammatik (`CONFIG.gram`)**: alle lauten Drum-Onsets der letzten 8 Takte, nur auf ganzen Beats, nach Beat im Takt (4 Slots) gesammelt: Belegung (Anteil der Takte), mittlere Klangform. Hypothese «die 1 auf Beat d»: Snare = Beats d+1 und d+3 **klingen gleich** (Abstand im Amplituden-Raum) und sind fast jeden Takt belegt; Kick = Beat d, **dunkler** als die Snare (Tilt: Körper + 180–250 Hz gegen 2–8 kHz) und anders klingend. Halftime-Hypothese analog (nur Beat d+2), mit Malus. Sicher, wenn Score, Abstand zur besten Hypothese mit anderem d, Kick- und Snare-Belegung reichen; Wechsel nach 2 Takten Bestätigung.
- Die Grammatik entscheidet nur **wo die 1 liegt**; Halftime ja/nein bleibt beim (schnellen) Pattern-Memory. Das alte label-basierte Downbeat-Verfahren läuft nur noch als Rückfall und darf der Grammatik nicht widersprechen (`veto`).
- Die Grammatik setzt die Kick-/Snare-Profile (leer: direkt, sonst mitziehen mit `tplRate`) → Klassifikation hängt nicht mehr an ihrer eigenen Vergangenheit; neuer Track im Mix = neue Profile nach wenigen Takten.
- Kick braucht zusätzlich einen Transienten über 2 kHz (`kickMinHf`); reine Low-/Low-Mid-Anstiege sind Bass-/808-Noten (Event `bass`).
- Overlay: Zeile «DIE 1» (sicher/unsicher, Abstand, Belegung Kick/Snare).

Ergebnisse (DtD gegen Stems; Mix = Übereinstimmung mit dem Einzel-Track):

| | vorher (P2.5) | jetzt (P2.6) |
|---|---|---|
| DtD: die 1 korrekt (Drum-Takte) | 12 % | 92–94 % (Rest = Zeit bis Lock) |
| DtD: Kick F1 / Recall | 16 % / 17 % | 63 % / 82 % |
| DtD: Snare 2/4 F1 | 73 % | 78 % (Recall 91 %) |
| DJ-Mix 4 Tracks, die 1 korrekt | 22 % | 89–91 % |
| Grammatik-Selbsttest «Kick auf der 1» DtD/ST/Cerberus/Shrike | 10/57/62/74 % | 71/76/77/73 % |
| Grammatik-Selbsttest «Snare auf 2/4» | 75/77/76/66 % | 83/80/80/80 % |

Offen: Kick-Precision DtD 51 % – Fehltreffer fast nur in drumlosen Teilen (Intro-Breaks, Breakdown). Lock kommt bei DtD erst ~6 s nach den ersten Drums (gefilterte Intro-Drums; kurzes ACF-Fenster vor dem Lock `tempo.fastLock` getestet: kaum schneller, Downbeat schlechter → aus). Shrike: Grammatik zeitweise mehrdeutig (Breaks), ohne Stems nicht prüfbar.

### 2.8c DJ-Mix (seit Phase 2.6)
- Test: `analysis-harness --wav a --truth a.json --wav b --truth b.json … --xfade 32` baut einen Mix wie am Pult (jeder Track per Resampling aufs Tempo des ersten, seine 1 auf eine 1 des laufenden Tracks, Equal-Power-Überblendung über n Takte) und wertet jeden Track im Bereich aus, in dem er lauter ist. Für Tracks ohne Stems erzeugt `tools/grid-truth.mjs` eine Pseudo-Referenz aus der Einzel-Analyse → gemessen wird dann «verliert der Mix gegenüber dem Einzel-Track».
- Was den Mix trägt: Grammatik-Fenster 8 Takte (6 und 10–12 getestet: deutlich schlechter), Profile ziehen mit, Tempo-Sprung-Logik (kurzes ACF-Fenster) wie bisher. Übergänge kosten 2–6 Takte, bis die 1 des neuen Tracks sitzt.
- Thomas' Mixe: ~60 s Überlappung, mal Drums auf Drums, mal nicht. Wichtiger als der Mix selbst: die Analyse prüft laufend nach, ob sich BPM oder Raster geändert hat.

### 2.8e Raster-Wächter (seit Phase 2.7)
- **Kurzer Kamm** (`phase.shortCombSec` 1.4 s) neben dem langen (4 s): passt eine andere Beat-Lage klar besser als das laufende Raster (`shortPeak`, Verhältnis zum aktuellen Raster `shortRatio` 3.3) und zweimal hintereinander gleich (`shortConfirm`), wird sofort neu eingerastet. Der lange Kamm und der Tempo-Sprung (ACF) laufen weiter.
- **`_gridJump()`** bei jedem Phasen- oder Tempo-Sprung: Grammatik-Puffer, Pattern-Memory und Kandidaten verwerfen (sie stehen in Takt-Positionen des alten Rasters), danach entscheidet die Grammatik schneller (ab 2 vollen Takten, 1 Takt Bestätigung). Event `gridReset` auf dem Bus (für Visuals nutzbar), Overlay «RASTER … NEU».
- Grammatik zählt nur noch **volle Takte** (vorher zählte der eben begonnene Takt mit → Belegung systematisch zu tief).
- Testszenarien `cut` (Schnitt, Raster +1.37 Beats) und `cut2` (Schnitt auf 176.5 BPM, +0.6 Beats); `analysis-harness … --xfadesec 60 --nomatch` = Mix ohne Beatmatching.

| Erholung nach Schnitt | vorher | jetzt |
|---|---|---|
| `cut`: Phase / Phase + die 1 | 1.7 s / 6.3 s | 0.6 s / 3.5–4.5 s |
| `cut2` (Tempo + Phase) | 4.4 s / 8.9 s | 0.9–1.4 s / 5.8–6.2 s |
| 4 Tracks, 60 s Überlappung, nicht beatgematcht: Phase ±25 ms | – | 94–98 % je Track |

Offen: Shrike (Breaks) im Mix: die 1 meist um 2 Beats anders als im Einzellauf – bei Shrike ist die 1 auch einzeln mehrdeutig; ohne Stems nicht entscheidbar.

### 2.8d Vocals (vorbereitet, aus)
`CONFIG.vocal`: harmonischer Anteil 300–3400 Hz in der Mitte (HPSS), Seitensignal im selben Band, Bewegungsmass des harmonischen Spektrums → Quelle `vocal`, Events `vocalStart/vocalEnd`. An den 4 Tracks trennen die Merkmale **nicht** zuverlässig (mittige Drums/Bässe wirken wie Stimme, Bewegungsmass flach) → standardmässig aus. Nächster Schritt: Vocal-Stem (DtD) als Referenz, dann Merkmale wählen (Tonhöhen-Salienz 100–800 Hz mit Vibrato/Glides für Gesang, Silbenrate 3–8 Hz für MCs).

### 2.8f Vorhersage v2 (seit Phase 2.9)
- Nur noch Kick und Snare; Hat-Vorhersage entfernt (40 % Treffer an DtD).
- Pro 16tel ab der 1 zählt ein Fenster, in wie vielen der letzten 8 Drop-Takte dort ein Kick bzw. eine Snare lag. Gesendet wird ~16 ms vor dem Raster-Zeitpunkt, wenn die Häufigkeit den DnB-Prior des Platzes erreicht: Kick auf der 1 ab 6/8, Two-Step-Kick (3+, 16tel 10) ab 6/8, 16tel 11 ab 7/8, seltene Plätze nur 8/8, **auf Snare-Plätzen (2/4, Halftime 3) nie Kick**; Snare auf 2/4 ab 5/8, Ghosts nur 8/8.
- Nur wenn die Takt-Grammatik die 1 sicher hat, im Drop, Phase stabil, nicht im 4. Takt vor einer Phrasengrenze. Fehltreffer sperren den Platz 2 Takte. Gridsprung leert das Fenster.
- Ergebnis DtD (gegen Stems): Kick-Vorhersagen richtig 75 → 96 %, Snare 77 → 98 %; Abdeckung 30 → 37 % der echten Kicks, 40 → 46 % der Snares 2/4. Andere Tracks (bestätigt durch Erkennung): Shrike 80 → 94 %, Cerberus 81 → 86 %.
- Bewusster Tausch: weniger, aber fast immer richtige Vorhersagen; nicht vorhergesagte Treffer kommen über die Erkennung (~12–20 ms Latenz).
- Snare-Flash-Schalter (HUD, Taste B, `SNARE_FLASH` oben im App-Code): jede Haupt-Snare hebt das Bild in die hellen Farben der Preset-Palette.

### 2.8g Musik-Merkmale, Drum-Präsenz, Hat-Lock (seit Phase 2.15)
- **Drum-Präsenz-Gate** (`classify.noDrums`): ausserhalb des Drops und ohne Hat/Snare in den letzten 2 Takten braucht ein Kick ≥ −8 dB relativen Pegel und 6 dB mehr Click als sonst, sonst wird er zum `bass`-Event. Ziel: Kick-Fehltreffer in drumlosen Teilen (DtD Precision 51 %). unklar: Wirkung auf echte Tracks – die synthetische Suite hat keine solchen Fehltreffer (Kick-P im Liquid-Szenario vorher wie nachher 96 %); mit `docs/EVAL.md` an DtD nachmessen.
- **Hat-Lock** (`tempo.hatLock`): solange weniger als `phase.minDrums` Kick/Snare im Fenster liegen, darf ein klarer Hat-Puls (≥ 14 Hats, Stärke ≥ 0.25, 168–180 BPM) das Raster setzen. Einschätzung: Phase kann bei 8tel-Hats um ½ Beat daneben liegen, bis Drums kommen; dann korrigiert der Kamm per Grid-Jump. Ungetestet an echten gefilterten Intros.
- **Musik-Merkmale** (`MusicFeatures`, Hauptthread, aus dem `AnalyserNode`-Spektrum, Konstanten `CONFIG.music`) – reine Darstellungsmerkmale, das Raster bleibt unberührt:
  - `riser`: anhaltender Anstieg von Spektral-Centroid und Hochton-Energie (Ableitung der 1-s-Glättung, über 2.5 s gemittelt). Testsignal: Build ≈ 1.0, Drop meist < 0.3.
  - `impact` (Event): Flux > 4 × 2-s-Mittel **und** > 2 × stärkste Spitze der letzten Sekunden, mit Höhen und Sub, frühestens alle 4 s. Im laufenden Drop dadurch selten.
  - `keyHue`: Tonart per Krumhansl-Profil aus 12-Ton-Chroma (80 Hz–2 kHz, 8 s gemittelt), Wechsel nach 4 Bestätigungen; Moll → parallele Dur-Tonart, dann Position im Quintenzirkel 0…1. `co.keyHue` dreht damit den Farbton des Farb-Wegs. unklar: Treffsicherheit bei Reese-lastigen Tracks.
  - `bassBright`: Anteil 150–600 Hz am Bass (Obertöne/Filteröffnung), 0 ohne Bass.
  - `preDrop`: im Build fällt der Gesamtpegel um ≥ 6 dB, nachdem ein Riser lief → Blackout/Freeze (siehe 3.1d).
- **Abweichung vom Konzept (bewusst):** wie die Wellenform (3.1c) kommen diese Merkmale aus dem Hauptthread statt aus dem Worklet. Sie landen aber in `bus.continuous` und sind damit Teil des Busses. Vorschlag: in Phase 3 ins Worklet/den Wrapper verlegen.

### 2.8 Feature-Bus (einzige Schnittstelle zwischen Analyse und Rendering)

```text
continuous:  sub, kick, snare, mids, hats, rms, centroid, flux, flatness, width, harm, wobbleRate, wobbleConf, bassLfo, bassMidi, bassPitch, energyLong
events:      kick, snare, breakSnare, hat, bass, bassNote {note, dir}, stab, drop, breakdownStart, buildStart, fill, phraseStart   (+ predicted: true bei Vorhersage)
clock:       bpm, beatPhase (0–1), barPhase (0–1), phrasePhase (0–1), beatIndex, barIndex, halftime (bool)
```

### 2.9 Ground Truth & Evaluation
- **Seit Phase 2.6: Drum-Stems als Referenz.** `tools/stems-truth.mjs` findet Onsets pro Stem (Kick mit 20-ms-Energiefenster, sonst «Onsets» im Wellenzug langer Kicks), richtet die Stems per Kreuzkorrelation auf den Master aus, schätzt BPM/Phase/die 1 und schreibt JSON (+ MIDI). `analysis-harness --wav master.wav --truth truth.json` misst pro Drum-Takt: eingerastet, Phase ±25 ms, um ½ Beat versetzt, die 1 korrekt, dazu Kick/Snare/Hats und eine Takt-Zeitleiste (# / 1 2 3 / h / x / .).
- Aus eigenen Ableton-Projekten Drum-MIDI + Bounce exportieren → objektive Messung von Precision/Recall pro Event-Typ und Phasenfehler.
- Testset: eigene Tracks, DJ-Mixe (inkl. Halftime-Wechsel, Amen-Edits, Liquid vs. Neuro).
- Optional später: kleiner ML-Klassifikator, trainiert auf eigenen Stems (Labels automatisch aus Stems ableitbar).

---

## 3. Render-Engine (seit Phase 2: «modernes MilkDrop»)

**Entscheid:** eigene WebGPU-Engine statt TouchDesigner/Notch/Butterchurn. Gründe: direkte Kopplung an Analyse und Feature-Bus (latenzfreie Raster-Quellen), Presets als JSON (Editor + Randomizer), volle Kontrolle über Latenz und Look. Einschätzung: TouchDesigner wäre schneller für Einzel-Looks, aber Presets/Randomizing/Analyse-Kopplung müssten dort nachgebaut werden.

### 3.1 Pass-Graph pro Frame
1. **Partikel** (Compute, 2^18 Standard, bis 2^20): Kräfte = Zielform (Ring/Linie/Gitter/Lissajous) + Curl-Noise + Burst (Kick) + Scherung (Snare) + Bass-Wobble.
2. **Inject** (additiv, rgba16f): Partikel als Punkte + **Bass-Ribbon** (Oszilloskop der Bass-Bewegung als Ring/Linie/Lissajous).
3. **SDF-Raymarching** (½ Auflösung): Szenen Ring-Tunnel, Monolithen, Gitter, IFS-Fraktal. Nur Kanten/Glanz (Flächenhelligkeit würde im Feedback aufsummieren).
4. **Feedback-Warp** (Kern von MilkDrop): Operator-Stack Kaleidoskop → Spiegel → Rotation/Wirbel → Zoom/Tunnel → Radialwelle → Curl-Flow → Glitch-Bänder; Blur/Sharpen, Farbdrehung, Decay, weiche Begrenzung.
5. **Bloom** (¼ Auflösung) → **Composite**: Luminanz → Tonemapping → Kontrast → **Palette als Gradient-Map** (8 dunkle Paletten), Invert/Flash, Slice-Glitch, Chroma, Vignette, Scanlines, Grain.

### 3.1a Seit Phase 2.1: analog / grimey / flächig
Feedback von Thomas: zu mittig, zu «klassischer Visualizer», zu viele Spiegelungen. Umgesetzt:
- **Bildfokus** `ly.x/ly.y`: alle Warp-Operatoren, Partikel, Ribbon und SDF-Fluchtpunkt beziehen sich auf einen frei setzbaren (und modulierbaren) Fokuspunkt statt auf die Mitte.
- **Analoge Felder** (im Inject-Pass): Scanlines als Bass-Seismograph über die ganze Breite, Barcode, Halbton-Raster, Höhenlinien; Noise-Maske für partielle Abdeckung, Tear-Bänder (Snare), Flicker (Hats).
- **Event-Stempel:** Kick/Snare/Hat/Stab/Bassnote spawnen grafische Marken (Balken, Säule, Rahmen, Registriermarke, Glitch-Block, Bass-Linie, Punkt) an Rasterzellen (12 × 7), max. 16 gleichzeitig. Bass-Linie sitzt auf der Höhe der Bass-Tonhöhe. Vorhergesagte Events spawnen latenzfrei.
- **Analog-Composite:** Gate-Weave, Zeilen-Jitter, Flicker, Halation, Staub/Kratzer; Grain nur auf Bildinhalt.
- **Master-Intensity** (HUD-Regler, −/+, gespeichert): skaliert nur die Belichtung → Luminanz 0 bleibt tiefschwarz.
- **Kaleidoskop/Spiegel** als Farb- statt Koordinaten-Mischung (Koordinaten-Mischung zog das Bild bei Teilwerten einseitig – «Fracture geht nur nach links»).

### 3.1b Generator-Layer (seit Phase 2.7): eigener Bildinhalt statt Spiegelung
Feedback rückt in die zweite Reihe. Neu ist ein **Generator-Pass**, der in die Inject-Textur zeichnet, mit zwei Slots (`g1.*`, `g2.*`, je amount/type/scale/speed/detail/react/angle/thick/depth/seed).
- **Audio-Verlauf als Textur**: 256 Spalten × 8 Zeilen, rgba8, 30 Spalten/s ≈ 8.5 s, Ringpuffer. Zeilen 0–6 = Bänder Sub … Hats, Zeile 7 = Kick-/Snare-/Hat-Hüllkurve + Bass-LFO. Generatoren lesen «Spektrum an Position x zum Alter t» → Bilder bestehen aus dem, was gerade und kurz davor passiert ist.
- **Event-Uniforms** im `Sys`-Block: Hüllkurven, Zähler und Zeit seit Kick/Snare/Hat, Taktphase, Taktdauer, Bass-LFO, Schreibkopf, «frisch»-Flags.
- **Systeme**: 0 Terrain (Drahtgitter-Landschaft aus dem Spektrum, verdeckte Linien entfernt) · 1 Matrix (Spektrogramm-Zellen) · 2 Shards (Voronoi, Kick/Snare zünden Zellen) · 3 Slabs (Plattenreihen in Perspektive mit Verdeckung) · 4 Orbits (Bahnen im Beat-Raster) · 5 Sonar (Strahl pro Takt, Spektrum der letzten Takte polar) · 6 Streaks (Datenspuren) · 7 Dots (Punktraster, Wellen ab Kick/Snare) · 8 Filament (Line Integral Convolution) · 9 Culture (Gray-Scott Reaction-Diffusion, ½ Auflösung, 6 Schritte/Frame, Kick/Snare impfen).
- **Feedback-Zersetzung**: `fb.mosh` (Datamosh: Blöcke versetzen, Muster pro Snare neu) und `fb.smear` (helle Stellen ziehen Streifen).
- **SDF**: Szenen 4 Blob (Metaballs), 5 Gates (Rahmen-Korridor). **Partikel**: Form 4 Clifford-Attraktor.
- Kaleidoskop/Spiegel: im Zufall ausgeschaltet, in Fracture reduziert.
- 12 neue Presets: Telemetry, Sonar, Datamatrix, Fault Lines, Orbitals, Speedlines, Culture, Dot Screen, Slabs, Blob, Gates, Filament (Breakdown). Der Zufall bevorzugt Generatoren als Hauptsystem.
- unklar: fps auf echter GPU. Einschätzung: Terrain (44 Reihen) und Filament (20 Rauschschritte) sind die teuersten Pässe; bei Bedarf Reihen/Schritte als Parameter herausziehen.

### 3.1c Weitere Systeme, Wellenform, Mischmodi (seit Phase 2.8)
- **Generator-Typen 10–19**: Moiré (zwei Raster, Bass/Kick verdrehen) · Strings (Saiten, Obertöne aus dem Band, Kick zupft) · Constellation (Sternfeld, Snare zündet Verbindungen) · Phyllotaxis (Goldener Winkel, Grösse aus Spektrum) · Partition (rekursive Raumteilung, neu pro Snare) · Lightning (Entladung pro Snare) · Rain (Spuren, Dichte aus Hats) · Caustics (Lichtnetz, Voronoi-Kanten verbogen) · Frames (Rahmen pro Beat, hell wenn Kick) · Cipher (Strichcode-Zeilen, pro Takt neu «getippt»).
- **`gl.blend`**: Slot 2 als Maske für Slot 1, Differenz, Ausstanzen → Kombinationen statt nur Addition.
- **Wellenform-Renderer** (`wv.*`): echtes Stereo-Signal als Leuchtspur, Modi Oszilloskop (triggerstabilisiert, steigender Nulldurchgang), Goniometer (L−R / L+R), Polar, Spirale; Kopien mit Abstand/Drehung; Helligkeit wie beim Vektor-Monitor (schneller Strahl = dunkler). Zeitfenster 21–85 ms (`wv.zoom`).
  - **Abweichung vom Konzept (bewusst):** Die Wellenform kommt nicht über den Feature-Bus, sondern direkt von zwei `AnalyserNode`s (L/R) im Haupt-Thread. Sie ist reine Darstellung, die Analyse bleibt unberührt. Vorschlag: im Bus als «Darstellungsdaten» (`wave`) führen, ab Phase 3 vom Wrapper mitgeliefert.
- **Mitte-Schalter** (HUD «Mitte», Taste C): zieht `ly.x/ly.y` weich auf 0 → alle Systeme mittig; global, im Browser gespeichert.
- 20 neue Presets (insgesamt 43): Wellenform (Phosphor, Goniometer, Halo Scope, Coil, Seismic Strings), Systeme 10–19 (Interference, Harp, Night Chart, Sunflower, Brutalist, Discharge, Acid Rain, Pool, Pulse Frames, Transmission), Kombinationen (Blinds, Shattered Sonar, Cut Culture, Woven, Orbit Dust). Zufall: 30 % Mischmodus, 18 % Wellenform.

### 3.1d Render-Fundament, 3D, Simulationen, Dramaturgie (seit Phase 2.10–2.14)
Umsetzung des Verbesserungsplans (Dez 2026). Alte Version gesichert unter `prototypes/archive/phase2.9.html`.
- **Farbe statt nur Gradient-Map (2.10):** jede Ebene hat eine Farbe (`*.tint` = Position in der Palette, Luminanz-normiert) und einen Trocken-Anteil (`*.dry`, am Feedback vorbei in eine zweite Textur). `co.mono` mischt zwischen altem Weg (Luminanz → Gradient-Map, Standard 1 = alter Look) und Farb-Weg (Farbton aus den Ebenen, Helligkeit exakt wie die Gradient-Map; Lichter laufen weich in Weiss). `co.sat`. 8 neue Paletten (16 total): Neon Noir, Chrome, Sulfur, Infra, Ocean, Toxic, Laser, Dusk.
- **Bloom als Mip-Kette** (6 Stufen, 13-Tap-Down mit weicher Schwelle + Karis-Mittel, Tent-Up), **IGN-Dither** gegen Banding (nur auf Bildinhalt), **GPU-Zeitmessung** pro Pass (timestamp-query, Overlay-Zeile «GPU»), **adaptive Auflösung** (`CONFIG.engine.adaptive`, Ziel 14 ms, `#noadapt` = aus).
- Korrektur zum Plan: fwidth-AA war unnötig (Generatoren glätten schon pixelgenau); Generatoren als eigene Pipelines und DOF/Motion-Blur sind **nicht** umgesetzt (zurückgestellt).
- **3D-Kern (2.11):** Kamera-Rig (`cm.*`: Orbit/Flug/Kran, Schnitt alle n Takte auf der 1, Ruck bei Kick, Dolly über die Phrase), Instanz-Renderer mit Tiefenpuffer + MSAA 4× (`w3.*`): 0 Skyline, 1 LED-Wand (zeigt das 2D-Bild, `w3.hide2d`), 2 Monolith-Halle, 3 Voxel-Feld, 4 Attraktor (131k Sprites, Aizawa/Lorenz). Raymarcher mit Licht (`sd.lit`: weicher Schatten, AO, Glanz, Chrom-Spiegelung des Feedback-Bilds), Szenen 6 Halle, 7 Chrom.
- **Simulationen (2.12, `sm.*`):** 0 Fluid (Stable Fluids 320×180, Vortizität, Kick = radialer Stoss am Fokus, Snare = Wirbel, Bass-LFO-Rührer), 1 Physarum (262k Agenten, Sensorwinkel atmet mit dem Bass-LFO, Kick reisst das Netz auf), 2 Rauch (Fluid mit Auftrieb, Quelle unter dem Fokus, Kick pufft). Partikel: gestreckte Spuren (`pt.streak`, `pt.psize`) und Mitreissen im Fluid (`pt.fluid`). **Pixel-Sort** im Feedback (`fb.sort`, `fb.sortThr`, Richtung `fb.smearAng` + 90°).
- **Laser / Licht-Rig (2.13, `lz.*`):** analytische Strahlen im Dunst (Rauschfeld), Typen Fächer, Kreuz-Scanner, Lichtvorhang, Lampen-Rig; Chases: alle, Lauflicht (8tel), Kick/Snare-Hälften, **gelerntes 16tel-Muster** des Tracks (Kick/Snare/Hat-Gruppen), Zufall pro Takt.
- **Dramaturgie (2.13, `dr.*`, `CONFIG.dramaturgy`):** Strobe-Grammatik (Build: 1/Takt → ½ → ¼ → ⅛ mit dem Build-Fortschritt; Drop: erster Takt auf jedem Beat, Snare im letzten Takt der 8er-Phrase, Achtel nach Fills) mit **Fotosensibilitäts-Budget** `strobeMaxHz` = 3 Blitze/s (WCAG 2.3.1) für Strobe und Impact zusammen. **Impact** beim Drop/`impact`: ein Negativ-Frame, Feedback gelöscht, Kamera-Schnitt, heisser Abklang. **Build-Spannung**: Zittern, Farbsaum, Vignette, Entsättigung. **Blackout/Freeze** vor dem Drop (Pegel-Lücke im Build oder `preDrop`). **Übergänge** bei Preset-Wechsel (`dr.trans`): Luma-Wipe, Iris ab Fokus, Datamosh, Auflösung, Zufall; das alte Bild ist ein Standbild der ganzen Szene und wird im Composite nach Maske durch die neue ersetzt (seit 2.15b).
- **Stilfamilien (2.14):** Presets tragen `family` (ohne = `grime`). Der Director wählt innerhalb der aktuellen Familie und wechselt nach `director.familyDrops` Drops (Standard 2 ≈ ein Track) oder bei einem Grid-Reset (neuer Track im Mix). `director.family` fest setzen = keine Wechsel (z. B. `'grime'` für den alten Charakter). Von Hand: HUD-Knopf «Stil» bzw. Taste G schaltet Auto → grime → neon → chrome → organic → stage (fest, im Browser gespeichert) und springt sofort in ein Drop-Preset der Familie. 16 neue Presets: neon (Neon Rain, Ion Scanner, Caustic Glass), chrome (Chrome Hall, Mercury, Night City, Voxel Sea, Monolith Hall), organic (Ink, Mycel, Ember Smoke, Strange Attractor), stage (Light Rig, Laser Curtain, LED Wall), grime (Sort Wall). 59 total. Der Zufall nimmt Laser (20 %) und Simulation/3D-Welt (je 10 %) dazu.
- **Kontaktbogen** `tools/contact-sheet.mjs`: rendert Presets × Zustände headless (SwiftShader) mit Luma/Deckung/Clipping und GPU-Zeit → `sheet.png`. `--lite` für schwere Presets, `--set k=v` für Overrides.
- unklar: fps aller neuen Systeme auf echter GPU (SwiftShader-Zeiten sind nicht aussagekräftig). Einschätzung teuerste Pässe: Fluid (20 Jacobi-Schritte), Physarum (262k Agenten), 3D-Welt, beleuchteter Raymarcher (Schatten 18 Schritte).

### 3.2 Parameter-Schema
185 Parameter seit 2.15, vorher ~57 (`PARAMS` in `prototypes/phase2.html`): `[id, min, max, default, Randomizer-Bereich, diskret]`. Reihenfolge = GPU-Uniform-Index; die WGSL-Konstanten werden daraus generiert. Basis für Editor (UI automatisch aus dem Schema) und Randomizer.

## 4. Modulations-Matrix, Presets, Director (seit Phase 2)

### 4.1 Quellen (alle 0..1 bzw. bipolar)
- **Analyse:** sub, kickLvl, snareLvl, mids, hats, rms, harm (HPSS-Bassbewegung), **bassLfo/bassLfoBi** (Bass-LFO als Phase im Raster, latenzfrei; Korrelation mit echtem LFO 0.96–0.97 im Test), energy, width, bright.
- **Ereignis-Hüllkurven** (exp. Abklingen, pro Route einstellbar): kick, snare (Backbeat), breakSnare, hat, bass, hit, fill, drop, phrase.
- **Raster (latenzfrei aus der Clock):** beat, beatBi, bar, barBi, phrasePos, **grid** (Puls auf jedem Beat), **back** (Puls auf Backbeat, Halftime-bewusst), **one** (Puls auf der 1).
- **Zustand:** sDrop, sBreak, sBuild (weich), buildProg, halftime. **Zufall:** rndBar, rndPhrase.

### 4.2 Preset-Format (JSON)
```json
{ "name": "Ember Swarm", "tags": ["drop"],
  "base": { "pt.amount": 1.3, "fb.decay": 0.94, "co.palette": 1 },
  "mods": [["kick", "pt.burst", 6], ["snare", "co.invert", 0.7, { "st": "sDrop", "d": 0.05 }], ["bassLfoBi", "pt.wobble", 2.2]] }
```
Route = `[Quelle, Ziel, Betrag, {d: Abklingzeit s, c: Kurve lin|sq|sqrt|inv|bi, sm: Glättung s, st: Zustands-Gate}]`. Wert = base + Σ Betrag · Kurve(Quelle), geklemmt auf Schema-Bereich.

### 4.2a Zustands-Varianten (seit Phase 2.1)
Jedes Drop-Preset kann `calm` (Breakdown-Look) und `build` (Ziel am Build-Ende) als Parameter-Overrides mitbringen. Gewichtung: calm = weicher Zustand Breakdown, build = Zustand Build × (0.35 + 0.65 · Build-Fortschritt). Harte Hits und Raster-Pulse werden im Breakdown auf 15 % gedämpft (`CONFIG.director.calmDamp`, pro Preset überschreibbar). Damit wird dieselbe Bildwelt im Breakdown erkennbar ruhig, statt auf ein anderes Preset zu springen.
`stamps`: `{ kick: ['bar', Grösse, Lebensdauer], snare: [...], hat, stab, bassNote }`.

### 4.2b Globaler Akzent-Layer (seit Phase 2.2)
`CONFIG.director.accents`: Routen, die zusätzlich in **jedem** Preset wirken (pro Preset `accent: 0…2`, Master-Regler «Akzent» im HUD). Quellen `backSnare` = erkannte Snare **oder** Raster-Puls auf 2/4 × Pattern-Sicherheit (`clock.backConf`) – die Snare ist damit auch sichtbar, wenn ein einzelner Treffer fehlt; `oneKick` analog für die 1. Wirkung ohne Flash: Belichtungs-Punch, Gate-Weave-Ruck, Tear, Chroma (Snare); Zoom-Stoss, Belichtung, SDF-Puls (Kick); Kamera-Schwung + Flow (Bass-LFO). Gemessen: Belichtung auf dem Backbeat +20–33 %, Ruck ≈ 3× in Presets ohne eigene Snare-Routen.

### 4.3 Director
- `drop` → Schnitt auf das nächste Drop-Preset (sofort, auf der 1) · `phraseStart` ≥ 16 Takte im Drop → nächstes Drop-Preset, 4 Beats.
- Breakdown/Build: Modus `calm` (Standard) = Preset bleibt und nutzt seinen calm-/build-Block; Modus `switch` oder Preset ohne Block → eigenes Breakdown- (8 Beats) bzw. Build-Preset (4 Beats).
- Morph = Interpolation der fertig modulierten Parameter beider Presets (Smoothstep), diskrete Parameter wechseln bei 50 %. Das Feedback-Feld läuft durch → Übergänge wie bei MilkDrop.
- Manuell: ←/→, 1–8, A (Director an/aus).
- Seit 2.13/2.14: Auswahl innerhalb der **Stilfamilie** (`family`, Wechsel nach `familyDrops` Drops oder bei Grid-Reset), Bild-**Übergang** (`dr.trans`) zusätzlich zum Parameter-Morph, harter Drop-Schnitt mit **Impact**. Neue Parameter erscheinen im Editor automatisch (Gruppen «Laser / Licht-Rig», «Dramaturgie», «3D-Welt», «Kamera», «Simulation»).

### 4.4 Randomizer (erste Version)
Basiswerte aus den Randomizer-Bereichen des Schemas (35 % bleiben Default), mindestens ein Generator dominant, 3–8 Routen aus einem kuratierten Pool musikalisch sinnvoller Paarungen; ruhige Zustände ohne harte Hit-Routen.

**v2 (Phase 2.5): Qualitäts-Check am gerenderten Bild.** Engine-Probe: dasselbe Composite zusätzlich in 64×36 rgba8 rendern, per `copyTextureToBuffer`/`mapAsync` zurücklesen → Luma-Mittel, Abdeckung (Anteil > 0.08), Clipping (> 0.92), Bewegung (mittlere Differenz zweier Messungen ~350 ms auseinander). Ablauf (`checkedRandom`, Grenzen in `QUALITY`): würfeln → 0.9 s einschwingen → messen; leer oder Abdeckung > 60 % → neu würfeln; zu dunkel/zu hell/Clipping → Belichtung auf Ziel-Luma 0.09 skalieren (×0.25…4) und nachmessen, greift das nicht → neu; keine Bewegung → neu. Max. 4 Versuche. Kommt die Messung nicht rechtzeitig (`probeTimeoutMs`, z. B. Tab im Hintergrund), bleibt das Preset ungeprüft. **Mutieren** (`mutatePreset`): ~30 % der Basiswerte um ±25 % ihres Randomizer-Bereichs verschieben, Routen-Beträge ±30 %, Palette selten.

### 4.5 Editor + Preset-Speicher (seit Phase 2.5)
- UI wird aus `PARAMS` erzeugt (Gruppen nach Präfix, Klartext-Labels `LABELS`); neue Parameter erscheinen automatisch.
- Tabs **Drop / Breakdown / Build** schreiben in `base` / `calm` / `build`; in Breakdown/Build sind nur geänderte Regler Overrides (●, Doppelklick = entfernen). «Zustand vorschauen» setzt `src.preview` → erzwingt `sDrop/sBreak/sBuild` (Build mit Fortschritt 1).
- Routen-Editor (Quelle, Ziel, Betrag, Kurve, nur in Zustand `st`, Abklingzeit `d`), Stempel pro Event, Akzent pro Preset, Paletten-Farben (global, `Engine.setPalette()` schreibt die Gradient-Map-Zeile live).
- Director pausiert, solange der Editor offen ist.
- Speicher: `localStorage` `qzb.presets.v1` (eigene Presets, `id`, `user`, `fav`) und `qzb.palettes.v1` (Paletten-Overrides). Eingebaute Presets bleiben im Code; «Speichern» legt davon eine eigene Kopie an, «Original» setzt zurück. Austausch/Backup über JSON kopieren/importieren. Director-Bank: alle · nur eigene · nur Favoriten.
- Einschätzung: localStorage reicht für den Browser-Prototyp; ab Phase 3 (Desktop-Wrapper) Presets als Dateien in einem Ordner, damit sie versionierbar und zwischen Rechnern übertragbar sind.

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
| **0** ✅ | Browser-Prototyp: Live-Input, Bänder, Onsets, BPM/Phase, Debug-Overlay, erster Feedback/Warp-Layer | Single-File-HTML |
| **1** ✅ | Analyse robust: Kick/Snare-Klassifikation, Phrasen, Halftime; Evaluation gegen MIDI-Ground-Truth | Messbare Erkennungsqualität |
| **2** ✅ Kern | Render-Engine: Feedback, Partikel, SDF, Bass-Ribbon, Post; Modulations-Matrix; Preset-Format; Director; Randomizer v1 (Typo gestrichen) | Erste Show-taugliche Szenen |
| **2.5** ✅ | Editor (Farben, Presets, Routen – UI aus dem Schema), Randomizer mit Qualitäts-Check und Favoriten, Preset-Speicher | Eigene Presets ohne Code |
| **2.10–2.15** ✅ | Verbesserungsplan: Farbe/HDR, Bloom-Kette, 3D-Welten + Kamera, Licht im Raymarcher, Fluid/Physarum/Rauch, Laser, Dramaturgie, Stilfamilien, Musik-Merkmale | Spürbar mehr Bildwelten |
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
- **Fotosensibilität:** Strobe + Impact teilen sich max. 3 Blitze/s (`CONFIG.dramaturgy.strobeMaxHz`). Nicht höher stellen, wenn Publikum dabei ist.
- **Performance der neuen Systeme (2.10–2.14)** auf Mittelklasse-GPU ungemessen → Overlay «GPU» zeigt die teuersten Pässe; Stellschrauben in `CONFIG.engine` (fluidIter, agents, sprites, bloomLevels).

---

## 8. Status-Log

- 25.11.2026 – Konzept erstellt.
- 17.12.2026 – **2.16**: Info-Fenster neu (5 Entwürfe in `prototypes/design/overlay-varianten.html`, Thomas wählte «Spalte»). Statt drei Panels (links Status, rechts Bänder, unten Zeitleiste) eine Spalte rechts über die ganze Höhe (bei offenem Editor links): Kopf (Quelle/fps/GPU), Tempo/Takt/Beat/Phrase, Zustand als breites Band (DROP rot gefüllt, BUILD mit Fortschritt, BREAKDOWN umrandet, neuer Zustand leuchtet 4 Beats nach), Werte, 16tel-Muster, fallende Live-Spuren Kick · Snare · Sub · Bass (Vorhersage über der Jetzt-Linie, Erkanntes darunter, Marker DROP/BREAKDOWN/BUILD als Balken), Bänder, Visual. Keine Hats-Spur mehr (Wunsch Thomas). Parameter in `CONFIG.overlay`. Analyse unverändert (Harness identisch).
- 17.12.2026 – **2.15c**: Bild wurde auf Thomas' Windows-Rechner von der Mitte aus schwarz. Einschätzung Ursache: `atan2(0, 0)` (Kaleidoskop-Winkel im Warp, Tunnel-SDF, zwei Generatoren) ist auf manchen GPUs NaN; seit der adaptiven Auflösung (2.10) gibt es ungerade Texturgrössen, dann liegt ein Pixel genau auf dem Bildfokus → NaN im Feedback, Zoom/Blur verteilen es übers ganze Bild. Fix: `atan2s`, Auflösung auf Vielfache von 4, NaN/Inf-Filter (`fin3`) auf Feedback, Szene, Composite und Simulationen, Partikel/Agenten mit ungültigem Zustand neu setzen, Fluid-Tempo begrenzt.
- 17.12.2026 – **2.15b** (Bugfixes nach Test von Thomas auf Windows): Übergänge nutzten als Standbild nur das Feedback; bei Presets mit trockenen Ebenen (3D, beleuchtetes SDF, Laser) war es schwarz und überdeckte als Blöcke/Iris das neue Bild. Jetzt Standbild der ganzen Szene, Übergang im Composite statt im Feedback, Abbruch bei Auflösungswechsel. ←/→ und 1–9 blättern in der aktiven Stilfamilie; Anzeige «[familie]» = Familie des laufenden Presets.
- 16.12.2026 – **Phase 2.10–2.15** (Verbesserungsplan, Stufen 1–5; Stufe 6 = Phase 3 offen): Farb-Weg + Trocken-Ebene, 16 Paletten, Bloom-Mipkette, Dither, GPU-Timing, adaptive Auflösung; Kamera-Rig, 3D-Welten mit MSAA, Raymarcher mit Licht; Fluid, Physarum, Rauch, Partikel-Spuren, Pixel-Sort; Laser/Licht-Rig, Strobe-Grammatik mit 3-Hz-Budget, Impact, Blackout, Übergänge, Stilfamilien; Drum-Präsenz-Gate, Hat-Lock, Riser/Impact/Tonart/Bass-Helligkeit (3.1d, 2.8g). 16 neue Presets (59). Kontaktbogen-Tool. Synthetische Analyse-Suite unverändert. unklar: fps auf echter GPU, Wirkung von Gate/Hat-Lock auf echte Tracks.
- 07.12.2026 – **Phase 2.9**: Vorhersage v2 nach DnB-Mustern (2.8f), Hat-Vorhersage entfernt, Overlay nur Kick/Snare, Snare-Flash-Schalter. DtD: Vorhersage Kick 96 %, Snare 98 % richtig.
- 26.11.2026 – **Phase 2.8**: 10 weitere Generator-Systeme (3.1c), Mischmodi zwischen den Slots, Wellenform-Renderer (Abweichung vom Bus dokumentiert), Mitte-Schalter, 20 neue Presets (43 total). Analyse unverändert.
- 26.11.2026 – **Phase 2.7**: Generator-Layer mit 10 Bildsystemen aus dem Audio-Verlauf (3.1b), Datamosh/Smear, 2 SDF-Szenen, Attraktor-Partikel, 12 neue Presets, weniger Kaleidoskop; Raster-Wächter (2.8e) für Schnitte/Tempo-/Phasensprünge, Testszenarien `cut`/`cut2`, Mix ohne Beatmatching. Synthetische Suite und DtD unverändert gut.
- 26.11.2026 – **Phase 2.6** (Analyse, mit DtD-Drum-Stems von Thomas): Takt-Grammatik für die 1 (2.8b), Profile aus der Grammatik, Kick braucht HF-Transienten, DJ-Mix-Test + Pseudo-Referenz (2.8c), Stem-Referenz-Tool (2.9), Vocals vorbereitet/aus (2.8d), Overlay-Zeile «DIE 1». DtD: die 1 12 % → 92–94 %, Kick F1 16 → 63 %; 4-Track-Mix 22 % → 89–91 %; synthetische Suite gleich oder besser (Neuro Kick 81 → 84 %). Offen: Kick-Fehltreffer in drumlosen Teilen, Lock-Zeit bei gefilterten Intro-Drums, Vocals.
- 25.11.2026 – **Phase 2.5**: Editor (UI aus dem Schema, Tabs Drop/Breakdown/Build mit Zustands-Vorschau, Routen, Stempel, Akzent, Paletten live), Preset-Speicher (localStorage, Favoriten, JSON-Export/-Import, Director-Bank), Randomizer v2 mit Bildmessung (Engine-Probe 64×36) + Belichtungskorrektur/Neu-Würfeln, Mutieren. Tasten E/M/S. Getestet mit SwiftShader: Speichern/Laden/Reload, Vorschau, Routen, Paletten, Probe-Werte plausibel (Luma 0.03–0.10 nach Korrektur, 1–3 Versuche). unklar: Probe-Latenz auf echter GPU (erwartet wenige Frames; in SwiftShader Sekunden). Analyse-Regression unverändert.
- 25.11.2026 – **Phase 2.2**: Klassifikation v2 (3 Klassen, Track-Fingerabdrücke, DnB-Grammatik, gleichzeitige Hats, Pattern nach Lautstärke), Roller-Szenario, Grammatik-Selbsttest im Batch (Snare auf 2/4, Kick auf der 1, Ghosts/Hats pro Takt), globaler Akzent-Layer + Akzent-Regler. Zahlen siehe 2.6a/4.2b. Offen: Backbeat-Abdeckung echter Tracks > 90 % (Downbeat-Stabilität), Kick auf der 1 bei «Dreams To Dust» (10 %).
- 25.11.2026 – **Phase 2.1** nach Feedback Thomas («zu mittig, zu klassisch, grimey/dark/analog-futuristisch, Breakdowns ruhig, Intensity-Regler»).
  - Engine: Bildfokus, analoge Felder, Event-Stempel, Analog-Composite, Master-Intensity (Schwarz bleibt schwarz), Kaleido/Spiegel-Fix, Zustands-Varianten calm/build + Breakdown-Dämpfung, Director-Modus «calm».
  - Presets: Ash Tunnel (intensiver, asymmetrisch), Monolith (ruhiger Breakdown), Scan Field, Registration, Contour, Halftone Dust (neu), Fracture (Fix), Ember Swarm (dezentriert), Low Smoke (heller). Grid Pressure entfernt.
  - Analyse: Hat-Vorhersage; Bass-Tonhöhe (YIN) + `bassNote`; Mid-Stabs (`stab`, experimentell). Regressions-Suite unverändert.
  - Overlay: Klartext-Labels, Pattern-Reihen KICK/SNARE/HATS mit drei Zuständen + Vorhersage-Blitz + Statistik pro Typ, Pegel-Panel mit Bandnamen und Frequenzen, Zeitleiste mit BASS (Stabs, Notenwechsel) und MIDS, Hilfe-Panel (H).
- 25.11.2026 – **Phase 2 (Engine-Kern) umgesetzt** (`prototypes/phase2.html`).
  - Entscheid: eigene WebGPU-Engine als modernes MilkDrop (siehe 3/4). Typo-/QZB-Look gestrichen (Wunsch Thomas): generierte, düstere Visuals.
  - 8 Presets (5 Drop, 2 Breakdown, 1 Build), Director, Randomizer v1 (Taste X), `#lite`-Modus für schwächere Rechner.
  - Feature-Bus erweitert: `bassLfo` (Phase des Bass-LFOs im Raster aus HPSS, I/Q-Projektion, HPSS-Verzögerung kompensiert) – Korrelation mit echtem LFO 0.96–0.97 (Standard/Halftime/Tempo).
  - Getestet nur mit Software-WebGPU (SwiftShader): alle Passes kompilieren, keine NaN, Looks per GPU-Readback geprüft. unklar: echte fps auf Thomas' GPU (Ziel 60 fps 1080p).
  - Phase 1.5 (Analyse an echten Tracks): Batch-Tool `tools/analysis-batch.mjs` + HTML-Report. Erste 4 Tracks (2× QZB, 2× Simula): Simula sehr sauber (Phasenfehler Median 1.8–4.3 ms, Vorhersagen 82–95 % bestätigt). QZB-Tracks: Snares sauber im Raster, aber nur ~10 % der erkannten Kicks liegen im Raster (Streuung 36–46 ms) → Kick-Erkennung bei schwerem Low-End nachschärfen; «Dreams To Dust» lockt erst nach 45 s.
- 25.11.2026 – **Phase 1 umgesetzt** (`prototypes/phase1.html`, Harness v2 `tools/analysis-harness.mjs`, Anleitung `docs/EVAL.md`).
  - Neu: Szenario-Generator (Standard, Halftime, Amen, Liquid, Neuro mit Bass-Stabs, Tempo-Sprung 172→176) mit Ground Truth; WAV+MIDI-Import für eigene Ableton-Exporte; HPSS-Wobble; Pattern-Memory → Downbeat/Halftime/Prior/Vorhersage/Fill; Bass-Stab-Event; schnelles Neu-Einrasten bei Tempowechsel; PLL-Frequenzkorrektur nur bei engen Treffern im Drop.
  - Suite @48 kHz, 2 Loops (F1 in %, Latenz Ø ms Kick/Snare): Standard Kick 100 / Snare 98 / Hats 98, Phase 1.1 ms, Latenz 12/14, Fills 2/2, Wobble 100 % · Halftime: erkannt 88 %, nie fälschlich, Snare main 85 % · Amen: Kick 97, Snare 95 · Liquid: Kick 96, Snare 100, Hats 72 (Hats im Snare-Tail), Fills 0/2 · Neuro: Kick 78, Hats 86, Phase 4 ms, Wobble 0 % · Tempo-Sprung: Neu-Einrasten ≈ 2 s (vorher 6–8 s). 44.1 kHz und Rauschen −30 dB: gleichwertig.
  - Latenz: Ø 12–17 ms statt ~30 ms (Vorhersagen ≈ 0 ms, erkannte Treffer ≈ 27 ms). Falsche Vorhersagen 1–7 % der gesendeten.
  - Offen: Test mit echten QZB-Tracks/Mixen (`docs/EVAL.md`). Hat-Latenz ≈ 35 ms (Hats warten auf Drum-Klassifikation). Neuro (Kick-Recall nach Bass-Stabs), leise Liquid-Fills.
- 25.11.2026 – **Phase 0 umgesetzt** (`prototypes/phase0.html`, Test-Harness `tools/analysis-harness.mjs`).
  - Messung gegen synthetisches Testsignal (32 Takte @174, 2.2 Loops, 48 kHz): BPM 174.02, Lock nach 3.3 s, Phasenfehler Ø 0.9 ms (max 4.4 ms), Downbeat 96 % der Takte (Rest = Einschwingen), F1 Kick 99.3 %, Snare (Backbeat) 97.0 %, Hats 98.1 %. Breakdown +0.16 Takte, Build +0.67 Takte (Dichte-Fenster 1 Takt), Drop exakt auf der 1. Robust bei 44.1 kHz und mit Rauschen (−30 dB); bei −20 dB Rauschen fallen nur Hats ab.
  - Abweichungen vom Konzept: Kick/Snare-Klassifikation über Band-Verhältnisse des Leistungszuwachses (kickBody/snareBody, snareBody/snareCrack) statt reiner dB-Anstiege – dB-Anstiege kippen, wenn ein Band vorher leer ist (Build ohne Sub). Tempo: ACF nur für Lock und Sprünge, Feinkorrektur durch PLL 2. Ordnung. Ohne Drums (Breakdown) läuft die Clock frei.
  - Einschätzung: Klassifikator ist auf das Testsignal kalibriert (`CONFIG.classify`) – an echten Tracks nachjustieren.
  - Offen: Reese-Wobble-Rate funktioniert ohne Drums (1/8 korrekt), im vollen Mix nicht → Phase 1 mit HPSS (harmonisch/perkussiv-Trennung). Fill-Event noch nicht implementiert. Detektionslatenz Kick/Snare ≈ 16 ms Klassifikationsfenster + 10.7 ms Batch → bei Live-Input über 30 ms-Ziel; Phase 1: grid-basierte Vorhersage (Events auf erwarteten Grid-Positionen vorziehen).
  - Gefunden: Chrome blockiert Blob-AudioWorklets bei `file://` → Data-URL-Fallback; ScriptProcessor als letzter Fallback. Im Claude-Artifact ist das Mikrofon gesperrt.
