#!/usr/bin/env bash
set -euo pipefail

ROOT=$(cd "$(dirname "$0")/.." && pwd)
APP=${1:?"usage: scripts/ios-resources.sh /path/to/App.app [codesign identity] [entitlements]"}
IDENTITY=${2:-}
ENTITLEMENTS=${3:-}
BUNDLE="$ROOT/vendor/ios/MAMapKit.framework/AMap.bundle"

if [[ ! -d "$APP" || ! -d "$BUNDLE" ]]; then
  printf 'App or AMap.bundle not found. Run scripts/fetch-sdks.sh first.\n' >&2
  exit 1
fi

rm -rf "$APP/AMap.bundle"
cp -R "$BUNDLE" "$APP/AMap.bundle"

# shortcut: NSH 0.10 has no nshm resource metadata; re-sign after copying.
# Upgrade this script when NSH can carry an nshm's iOS resources itself.
if [[ -n "$IDENTITY" ]]; then
  args=(--force --sign "$IDENTITY")
  if [[ -n "$ENTITLEMENTS" ]]; then
    args+=(--entitlements "$ENTITLEMENTS")
  fi
  codesign "${args[@]}" "$APP"
else
  codesign --force --sign - --timestamp=none "$APP"
fi
printf 'Installed AMap.bundle in %s and re-signed it.\n' "$APP"
