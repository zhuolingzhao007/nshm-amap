#!/usr/bin/env bash
set -euo pipefail

ROOT=$(cd "$(dirname "$0")/.." && pwd)
INPUT=${1:?"usage: scripts/install-ios-device.sh <app-or-ipa> <udid> <bundle-id> <identity> [entitlements]"}
UDID=${2:?"device UDID"}
BUNDLE=${3:?"bundle identifier"}
IDENTITY=${4:?"codesign identity"}
ENTITLEMENTS=${5:-}
WORK=$(mktemp -d "${TMPDIR:-/tmp}/nshm-amap-install.XXXXXX")
trap 'rm -rf "$WORK"' EXIT

APP=$INPUT
if [[ "$APP" == *.ipa ]]; then
  unzip -q "$APP" -d "$WORK"
  APP=$(find "$WORK/Payload" -maxdepth 1 -type d -name '*.app' | head -1)
fi
[[ -d "$APP" ]] || { printf 'No .app bundle found in %s\n' "$INPUT" >&2; exit 1; }

if [[ -z "$ENTITLEMENTS" ]]; then
  ENTITLEMENTS="$WORK/entitlements.plist"
  codesign -d --entitlements :- "$APP" > "$ENTITLEMENTS" 2>/dev/null || rm -f "$ENTITLEMENTS"
fi

"$ROOT/native/nshm-amap-native/scripts/ios-resources.sh" "$APP" "$IDENTITY" "$ENTITLEMENTS"
xcrun devicectl device install app --device "$UDID" "$APP"
xcrun devicectl device process launch --device "$UDID" "$BUNDLE"
