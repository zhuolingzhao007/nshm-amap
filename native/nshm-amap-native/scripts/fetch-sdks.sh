#!/usr/bin/env bash
set -euo pipefail

ROOT=$(cd "$(dirname "$0")/.." && pwd)
WORK=$(mktemp -d "${TMPDIR:-/tmp}/nshm-amap-sdk.XXXXXX")
trap 'rm -rf "$WORK"' EXIT

ANDROID_VERSION=11.3.100_loc11.3.101_sea9.8.1
ANDROID_URL="https://repo.maven.apache.org/maven2/com/amap/api/3dmap-location-search/$ANDROID_VERSION/3dmap-location-search-$ANDROID_VERSION.jar"
ANDROID_SHA=4a3bf1c9863a8853908cb8a5c9d0bf274d894dc3affcf0e38009402c8c2387a6
IOS_MAP_URL=https://a.amap.com/lbs/static/zip/AMap_iOS_3DMap_Lib_V11.3.300.zip
# The zip container changes between downloads; verify its extracted framework tree.
IOS_MAP_TREE_SHA=03775a830b51cefa14175878092cc8aadd471cab72241a6a1153ffce202834a8
IOS_FOUNDATION_URL=https://a.amap.com/lbs/static/zip/AMap_iOS_Foundation_NO_IDFA_Lib_V1.9.5.zip
IOS_FOUNDATION_SHA=6800a9d47225e3be49fcc2efec7f343acd529fa10a4a05945d04ca3638dd5835

download() {
  local url=$1 output=$2
  curl --fail --location --retry 3 "$url" -o "$output"
}

fetch() {
  local url=$1 output=$2 sha=$3
  download "$url" "$output"
  printf '%s  %s\n' "$sha" "$output" | shasum -a 256 -c -
}

tree_hash() {
  (cd "$1" && find . -type f -print | LC_ALL=C sort | while IFS= read -r file; do
    printf '%s ' "$file"
    shasum -a 256 "$file" | awk '{print $1}'
  done) | shasum -a 256 | awk '{print $1}'
}

printf 'Fetching the official AMap Android SDK…\n'
fetch "$ANDROID_URL" "$WORK/amap.jar" "$ANDROID_SHA"
mkdir -p "$WORK/android/unpacked" "$WORK/android/aar/jni" "$WORK/android/aar/assets" "$ROOT/android/libs"
unzip -q "$WORK/amap.jar" -d "$WORK/android/unpacked"
cp -R "$WORK/android/unpacked/assets/." "$WORK/android/aar/assets/"
cp -R "$WORK/android/unpacked/lib/armeabi-v7a" "$WORK/android/aar/jni/"
cp -R "$WORK/android/unpacked/lib/arm64-v8a" "$WORK/android/aar/jni/"
(
  cd "$WORK/android/unpacked"
  zip -q -r "$WORK/android/aar/classes.jar" com META-INF
)
printf '<manifest package="com.amap.api.map3d" />\n' > "$WORK/android/aar/AndroidManifest.xml"
rm -f "$ROOT/android/libs/amap-3dmap-11.3.100.aar"
(
  cd "$WORK/android/aar"
  zip -q -r "$ROOT/android/libs/amap-3dmap-11.3.100.aar" .
)

printf 'Fetching the official AMap iOS NO-IDFA SDKs…\n'
download "$IOS_MAP_URL" "$WORK/amap-ios-map.zip"
fetch "$IOS_FOUNDATION_URL" "$WORK/amap-ios-foundation.zip" "$IOS_FOUNDATION_SHA"
mkdir -p "$ROOT/vendor/ios"
rm -rf "$ROOT/vendor/ios/MAMapKit.framework" "$ROOT/vendor/ios/AMapFoundationKit.framework"
unzip -q "$WORK/amap-ios-map.zip" -d "$ROOT/vendor/ios"
unzip -q "$WORK/amap-ios-foundation.zip" -d "$ROOT/vendor/ios"

actual_tree=$(tree_hash "$ROOT/vendor/ios/MAMapKit.framework")
if [[ "$actual_tree" != "$IOS_MAP_TREE_SHA" ]]; then
  printf 'MAMapKit tree hash mismatch: expected %s, got %s\n' "$IOS_MAP_TREE_SHA" "$actual_tree" >&2
  exit 1
fi

printf 'SDKs ready. Android: arm64-v8a + armeabi-v7a. iOS: static arm64 device framework (no simulator slice).\n'
printf 'Before using iOS, also install AMap.bundle with scripts/ios-resources.sh; see README.md.\n'
