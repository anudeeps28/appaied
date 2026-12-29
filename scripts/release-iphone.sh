#!/bin/bash
# Builds the iPhone app, signs it for the App Store and sends it to App Store Connect. Nothing gets public: that is a separate step there.
# BUILD: a whole number, higher than the last one sent.
# TEAM: Apple's team id. KEY_ID and ISSUER: an App Store Connect key with Admin access, kept in ~/.appstoreconnect/private_keys.
set -euo pipefail
cd "$(dirname "$0")/.."
: "${BUILD:?Set BUILD to a number higher than the last one sent}" "${TEAM:?Set TEAM}" "${KEY_ID:?Set KEY_ID}" "${ISSUER:?Set ISSUER}"
[[ "$BUILD" =~ ^[0-9]+$ ]] || { echo "BUILD must be a whole number."; exit 1; }
key="$HOME/.appstoreconnect/private_keys/AuthKey_$KEY_ID.p8"
[ -r "$key" ] || { echo "Can't read $key"; exit 1; }
out="$(mktemp -d)"
archive="$out/AppAIed.xcarchive"

STORE_PUSH=yes npm run build:store
xcodebuild -project mobile/ios/App/App.xcodeproj -scheme App -configuration Release -destination 'generic/platform=iOS' \
  -archivePath "$archive" CURRENT_PROJECT_VERSION="$BUILD" CODE_SIGNING_ALLOWED=NO -quiet archive
# Xcode wants a registered iPhone to sign an archive. Signing it here first carries the permissions over, and Apple's own signing replaces it below.
codesign -f -s - --entitlements mobile/ios/App/App/App.entitlements --generate-entitlement-der "$archive/Products/Applications/App.app"

plutil -create xml1 "$out/export.plist"
plutil -insert method -string app-store-connect "$out/export.plist"
plutil -insert destination -string export "$out/export.plist"
plutil -insert teamID -string "$TEAM" "$out/export.plist"
plutil -insert signingStyle -string automatic "$out/export.plist"
xcodebuild -exportArchive -archivePath "$archive" -exportPath "$out/app" -exportOptionsPlist "$out/export.plist" -quiet \
  -allowProvisioningUpdates -authenticationKeyPath "$key" -authenticationKeyID "$KEY_ID" -authenticationKeyIssuerID "$ISSUER"
ditto -xk "$out/app/App.ipa" "$out/look"
codesign -d --entitlements - "$out/look/Payload/App.app" 2>/dev/null | grep -q aps-environment || { echo "The signed app may not get notifications, so it was not sent."; exit 1; }
xcrun altool --upload-app -f "$out/app/App.ipa" -t ios --apiKey "$KEY_ID" --apiIssuer "$ISSUER"
