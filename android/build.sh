#!/usr/bin/env bash
# Baut eine Debug-APK des Visualizers ohne Gradle (aapt2 + javac + d8 + apksigner).
# Inhalt: prototypes/phase2.html als assets/web/index.html.
# Aufruf: ANDROID_HOME=/pfad/zum/sdk android/build.sh [ausgabe.apk]
# Keystore: $QZB_KEYSTORE (Standard: android/debug.keystore, wird bei Bedarf erzeugt).
# Gleicher Keystore = Updates lassen sich über die alte Version installieren.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"; ROOT="$(cd "$HERE/.." && pwd)"
SDK="${ANDROID_HOME:?ANDROID_HOME setzen}"
BT="$SDK/build-tools/${BUILD_TOOLS:-35.0.0}"; PLATFORM="$SDK/platforms/android-${COMPILE_SDK:-35}/android.jar"
MIN_SDK=26; TARGET_SDK=35
OUT="${1:-$HERE/build/qzb-visualizer-debug.apk}"
KS="${QZB_KEYSTORE:-$HERE/debug.keystore}"
COMMIT="$(git -C "$ROOT" rev-parse --short HEAD 2>/dev/null || echo unknown)"
TITLE="$(grep -o '<title>[^<]*' "$ROOT/prototypes/phase2.html" | sed 's/<title>//')"
VNAME="$(echo "$TITLE" | grep -o 'P[0-9.]*' | head -1)-$COMMIT"
VCODE="$(date +%s | cut -c1-9)"

B="$HERE/build"; rm -rf "$B/tmp"; mkdir -p "$B/tmp/assets/web" "$B/tmp/classes" "$B/tmp/gen" "$B/tmp/dex"
cp "$ROOT/prototypes/phase2.html" "$B/tmp/assets/web/index.html"

"$BT/aapt2" compile --dir "$HERE/res" -o "$B/tmp/res.zip"
"$BT/aapt2" link -o "$B/tmp/base.apk" -I "$PLATFORM" --manifest "$HERE/AndroidManifest.xml" \
  --min-sdk-version $MIN_SDK --target-sdk-version $TARGET_SDK --version-code "$VCODE" --version-name "$VNAME" \
  -A "$B/tmp/assets" --java "$B/tmp/gen" "$B/tmp/res.zip"
javac -nowarn --release 11 -classpath "$PLATFORM" -d "$B/tmp/classes" \
  $(find "$HERE/src" "$B/tmp/gen" -name '*.java') 2>&1 | grep -v '^Picked up' || true
[ -n "$(find "$B/tmp/classes" -name 'MainActivity.class')" ] || { echo "javac fehlgeschlagen"; exit 1; }
"$BT/d8" --min-api $MIN_SDK --lib "$PLATFORM" --output "$B/tmp/dex" $(find "$B/tmp/classes" -name '*.class') 2>&1 | grep -v '^Picked up' || true
cp "$B/tmp/base.apk" "$B/tmp/unsigned.apk"
(cd "$B/tmp/dex" && zip -q -j "$B/tmp/unsigned.apk" classes.dex)
"$BT/zipalign" -f -p 4 "$B/tmp/unsigned.apk" "$B/tmp/aligned.apk"
if [ ! -f "$KS" ]; then
  keytool -genkeypair -keystore "$KS" -storepass android -keypass android -alias androiddebugkey \
    -keyalg RSA -keysize 2048 -validity 10000 -dname "CN=Android Debug,O=Android,C=US" 2>&1 | grep -v '^Picked up' || true
fi
mkdir -p "$(dirname "$OUT")"
"$BT/apksigner" sign --ks "$KS" --ks-pass pass:android --key-pass pass:android --ks-key-alias androiddebugkey \
  --out "$OUT" "$B/tmp/aligned.apk" 2>&1 | grep -v '^Picked up' || true
"$BT/apksigner" verify "$OUT" 2>&1 | grep -v '^Picked up' || true
echo "APK: $OUT  (Version $VNAME, Code $VCODE)"
