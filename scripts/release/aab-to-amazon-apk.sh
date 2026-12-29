#!/usr/bin/env bash
# Makes the APK for the Amazon Appstore out of the store bundle.
#
#   scripts/release/aab-to-amazon-apk.sh <bundle.aab> <out.apk>
#
# Amazon's App Submission API takes APKs only, and the store build is an app
# bundle. So the APK is made from that same bundle with Google's bundletool
# (one APK holding everything, as Play does for a universal APK) and signed
# with the app's upload key. Nothing is compiled again: what Amazon gets is
# what Play gets.
#
# The x86 and x86_64 libraries are left out. No device the Amazon Appstore
# serves runs them (Fire TV and Fire tablets are ARM), and they are 47 MB of a
# 118 MB APK. Set AMAZON_APK_ABIS to change the list; set it empty to keep all.
#
# Beside the APK it writes <out.apk>.meta.json: package, versionCode,
# versionName, the CPU types inside, size and SHA-256.
#
# Needs: java, curl, unzip, zip, and the Android build tools 35 or newer
# (zipalign, apksigner, aapt2) under ANDROID_HOME. The EAS Linux image has them.
#
# Environment:
#   ANDROID_UPLOAD_KEYSTORE           path of the keystore file
#   ANDROID_UPLOAD_KEYSTORE_PASSWORD
#   ANDROID_UPLOAD_KEY_ALIAS
#   ANDROID_UPLOAD_KEY_PASSWORD
#   AMAZON_APK_ABIS                   default "armeabi-v7a arm64-v8a"
set -euo pipefail

BUNDLETOOL_VERSION=1.18.3
BUNDLETOOL_SHA256=a099cfa1543f55593bc2ed16a70a7c67fe54b1747bb7301f37fdfd6d91028e29
ABIS=${AMAZON_APK_ABIS-armeabi-v7a arm64-v8a}

fail() {
  echo "aab-to-amazon-apk: $*" >&2
  exit 1
}

[ $# -eq 2 ] || fail "usage: aab-to-amazon-apk.sh <bundle.aab> <out.apk>"
BUNDLE=$1
OUT=$2
[ -f "$BUNDLE" ] || fail "no bundle at $BUNDLE"

for tool in java curl unzip zip; do
  command -v "$tool" >/dev/null || fail "$tool is not installed"
done

SDK=${ANDROID_HOME:-${ANDROID_SDK_ROOT:-}}
[ -n "$SDK" ] && [ -d "$SDK/build-tools" ] || fail "ANDROID_HOME does not point at an Android SDK with build-tools"
BUILD_TOOLS=$(ls -d "$SDK"/build-tools/*/ | sort -V | tail -1)
BUILD_TOOLS=${BUILD_TOOLS%/}
for tool in zipalign apksigner aapt2; do
  [ -x "$BUILD_TOOLS/$tool" ] || fail "$tool is missing from $BUILD_TOOLS"
done

KEYSTORE=${ANDROID_UPLOAD_KEYSTORE:-}
[ -n "$KEYSTORE" ] && [ -f "$KEYSTORE" ] || fail "ANDROID_UPLOAD_KEYSTORE must be the path of the upload keystore (an EAS file variable; see docs/store-release.md)"
: "${ANDROID_UPLOAD_KEYSTORE_PASSWORD:?ANDROID_UPLOAD_KEYSTORE_PASSWORD is not set}"
: "${ANDROID_UPLOAD_KEY_ALIAS:?ANDROID_UPLOAD_KEY_ALIAS is not set}"
: "${ANDROID_UPLOAD_KEY_PASSWORD:?ANDROID_UPLOAD_KEY_PASSWORD is not set}"

sha256() {
  if command -v sha256sum >/dev/null; then sha256sum "$1" | cut -d' ' -f1; else shasum -a 256 "$1" | cut -d' ' -f1; fi
}

umask 077
WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT

echo "aab-to-amazon-apk: bundletool $BUNDLETOOL_VERSION, build tools $(basename "$BUILD_TOOLS")"
curl -fsSL --retry 3 -o "$WORK/bundletool.jar" \
  "https://github.com/google/bundletool/releases/download/$BUNDLETOOL_VERSION/bundletool-all-$BUNDLETOOL_VERSION.jar"
[ "$(sha256 "$WORK/bundletool.jar")" = "$BUNDLETOOL_SHA256" ] || fail "the downloaded bundletool is not the file this script expects (SHA-256 differs)"

# No key is handed to bundletool: the APK is signed once, at the end, after its
# contents are final.
java -jar "$WORK/bundletool.jar" build-apks --mode=universal \
  --bundle="$BUNDLE" --output="$WORK/app.apks" >/dev/null
unzip -q -o "$WORK/app.apks" universal.apk -d "$WORK"

if [ -n "$ABIS" ]; then
  KEPT=""
  for abi in $(unzip -Z1 "$WORK/universal.apk" 'lib/*' | cut -d/ -f2 | sort -u); do
    case " $ABIS " in
      *" $abi "*) KEPT="$KEPT $abi" ;;
      *)
        zip -q -d "$WORK/universal.apk" "lib/$abi/*"
        echo "aab-to-amazon-apk: left out $abi"
        ;;
    esac
  done
  [ -n "$KEPT" ] || fail "the bundle has none of the CPU types asked for ($ABIS)"
fi

# Deleting entries moved the rest, so align again: 16 KB for the native
# libraries (they are loaded straight from the APK), 4 bytes for everything else.
"$BUILD_TOOLS/zipalign" -f -P 16 4 "$WORK/universal.apk" "$WORK/aligned.apk"

printf '%s' "$ANDROID_UPLOAD_KEYSTORE_PASSWORD" >"$WORK/store.pass"
printf '%s' "$ANDROID_UPLOAD_KEY_PASSWORD" >"$WORK/key.pass"
mkdir -p "$(dirname "$OUT")"
"$BUILD_TOOLS/apksigner" sign \
  --ks "$KEYSTORE" --ks-key-alias "$ANDROID_UPLOAD_KEY_ALIAS" \
  --ks-pass "file:$WORK/store.pass" --key-pass "file:$WORK/key.pass" \
  --out "$OUT" "$WORK/aligned.apk"
rm -f "$OUT.idsig"

"$BUILD_TOOLS/zipalign" -c -P 16 4 "$OUT" >/dev/null || fail "the signed APK is not aligned"
"$BUILD_TOOLS/apksigner" verify "$OUT" >/dev/null || fail "the signed APK does not verify"
# The wording of this line differs between build-tools versions; the digest does not.
SIGNER=$("$BUILD_TOOLS/apksigner" verify --print-certs "$OUT" | sed -n 's/.*certificate SHA-256 digest: \([0-9a-f]*\).*/\1/p' | head -1)

BADGING=$("$BUILD_TOOLS/aapt2" dump badging "$OUT")
PACKAGE_LINE=$(printf '%s\n' "$BADGING" | grep -m1 '^package: ')
PACKAGE=$(printf '%s\n' "$PACKAGE_LINE" | sed -n "s/^package: name='\([^']*\)'.*/\1/p")
VERSION_CODE=$(printf '%s\n' "$PACKAGE_LINE" | sed -n "s/.* versionCode='\([0-9]*\)'.*/\1/p")
VERSION_NAME=$(printf '%s\n' "$PACKAGE_LINE" | sed -n "s/.* versionName='\([^']*\)'.*/\1/p")
NATIVE=$(printf '%s\n' "$BADGING" | sed -n "s/^native-code: //p" | tr -d "'" | sed 's/ *$//')
[ -n "$PACKAGE" ] && [ -n "$VERSION_CODE" ] || fail "could not read the package and versionCode back from the APK"

BYTES=$(wc -c <"$OUT" | tr -d ' ')
cat >"$OUT.meta.json" <<EOF
{
  "package": "$PACKAGE",
  "versionCode": $VERSION_CODE,
  "versionName": "$VERSION_NAME",
  "abis": "$NATIVE",
  "bytes": $BYTES,
  "sha256": "$(sha256 "$OUT")",
  "signerSha256": "$SIGNER"
}
EOF

echo "aab-to-amazon-apk: $PACKAGE $VERSION_NAME ($VERSION_CODE), $NATIVE, $((BYTES / 1048576)) MB"
echo "aab-to-amazon-apk: signed by certificate SHA-256 $SIGNER"
