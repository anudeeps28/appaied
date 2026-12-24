#!/bin/bash
# Builds the Mac downloads people get: signed with the Developer ID and checked by Apple (notarized).
# NOTARY_PROFILE names a keychain profile made with `xcrun notarytool store-credentials`.
set -euo pipefail
cd "$(dirname "$0")/.."
: "${NOTARY_PROFILE:?Set NOTARY_PROFILE to your notarytool keychain profile}"

# The saved login can't be read while the screen is locked, so find out before the long build.
xcrun notarytool history --keychain-profile "$NOTARY_PROFILE" >/dev/null || { echo "Can't read the Apple login '$NOTARY_PROFILE'. Unlock the Mac, then try again."; exit 1; }

npx electron-vite build
APPLE_KEYCHAIN_PROFILE="$NOTARY_PROFILE" npx electron-builder --mac -c.mac.notarize=true --publish never

mkdir -p dist/release
cp dist/AppAIed-mac-arm64.dmg dist/release/AppAIed-mac-apple-chip.dmg
cp dist/AppAIed-mac-x64.dmg dist/release/AppAIed-mac-intel.dmg
for dmg in dist/release/AppAIed-mac-*.dmg; do
  xcrun notarytool submit "$dmg" --keychain-profile "$NOTARY_PROFILE" --wait
  xcrun stapler staple "$dmg"
  spctl --assess --type open --context context:primary-signature --verbose "$dmg"
done
# What installed apps read to update themselves.
cp dist/AppAIed-mac-arm64.zip dist/AppAIed-mac-x64.zip dist/latest-mac.yml dist/release/
(cd dist/release && shasum -a 256 AppAIed-mac-*.dmg > SHA256SUMS.txt)
