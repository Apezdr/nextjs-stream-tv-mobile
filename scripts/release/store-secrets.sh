#!/usr/bin/env bash
# Stores what the Amazon half of the store release needs as EAS environment
# variables of this project (production environment), under the names the
# workflow reads. Run it once at a terminal; run it again to replace a value.
#
#   scripts/release/store-secrets.sh            all seven
#   scripts/release/store-secrets.sh amazon     the three that open Amazon's API
#   scripts/release/store-secrets.sh signing    the upload keystore and its three values
#
# EAS CLI asks for each value itself (hidden for the secret ones), so nothing
# goes through this script, a file or the shell history. Where each value comes
# from: docs/store-release.md.
#
# Google Play needs nothing here: its service account key is uploaded to the
# project's credentials on EAS.
set -euo pipefail

command -v eas >/dev/null || { echo "EAS CLI is not installed (npm install -g eas-cli)" >&2; exit 1; }

# name, visibility, type, what to enter
store() {
  echo
  echo "$1: $4"
  eas env:create --environment production --scope project --force \
    --name "$1" --visibility "$2" --type "$3"
}

amazon() {
  store AMAZON_CLIENT_ID sensitive string "the security profile's client ID (amzn1.application-oa2-client...)"
  store AMAZON_CLIENT_SECRET secret string "the security profile's client secret"
  store AMAZON_APP_ID plaintext string "the app's ID in the Amazon developer console (amzn1.devportal.mobileapp...)"
}

signing() {
  store ANDROID_UPLOAD_KEYSTORE secret file "path of the keystore file downloaded with 'eas credentials -p android' (.jks)"
  store ANDROID_UPLOAD_KEYSTORE_PASSWORD secret string "the keystore password"
  store ANDROID_UPLOAD_KEY_ALIAS sensitive string "the key alias"
  store ANDROID_UPLOAD_KEY_PASSWORD secret string "the key password"
}

case "${1:-all}" in
  amazon) amazon ;;
  signing) signing ;;
  all) amazon; signing ;;
  *) echo "usage: store-secrets.sh [amazon|signing]" >&2; exit 1 ;;
esac

echo
echo "Stored. Check the names with: eas env:list production"
