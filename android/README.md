# Android-APK (Debug)

Schlanke WebView-App um `prototypes/phase2.html`, ohne Gradle gebaut (aapt2 + javac + d8 + apksigner).

- Seite läuft unter `https://appassets.androidplatform.net/` (sicherer Kontext → getUserMedia/WebGPU).
- Mikrofon: RECORD_AUDIO wird beim Start abgefragt, die WebView-Anfrage (`getUserMedia`) wird danach freigegeben.
- Audiodatei laden: Android-Dateiauswahl. Presets bleiben in localStorage der App.
- Fehlt WebGPU in der System-WebView, bietet die App an, die Seite über einen lokalen Server
  (127.0.0.1:8717, Vordergrund-Dienst mit Benachrichtigung) in Chrome zu öffnen.
- Remote-Debugging: `chrome://inspect` am Rechner, Handy per USB.

Bauen: `ANDROID_HOME=/pfad/sdk QZB_KEYSTORE=/pfad/debug.keystore android/build.sh`
(SDK-Pakete: `platforms;android-35`, `build-tools;35.0.0`; JDK 17+). Gleicher Keystore → Updates installieren sich über die alte Version.
