# nshm-amap

[github.com/zhuolingzhao007/nshm-amap](https://github.com/zhuolingzhao007/nshm-amap) · MIT licensed

AMap (高德地图) support for Native Shell (NSH), split into a fast TSX/JS package and an optional native package.

| Package | Platforms | Implementation |
| --- | --- | --- |
| `nshm-amap` | Web, macOS, Windows, Linux | AMap JS API; page-origin Web Host on Web, `WebView` elsewhere |
| `nshm-amap-native` | iOS, Android | Official AMap native SDK; falls back to `nshm-amap` on other platforms |

The split is deliberate: a JS/Web app using only `nshm-amap` does not build a Rust host. Only native mobile apps that install `nshm-amap-native` pay for the Rust host and SDK binaries.

The first version covers map display, controlled `camera`, `options` (including `styleId`), markers with callouts/custom data-URI icons/anchors, load/camera/map-press/long-press/POI/marker/drag/error events, `setCamera`/`fitBounds` (with padding) ref commands, privacy gating, and lifecycle cleanup. Location, search, navigation, and other AMap services are not included. See [the event contract](docs/events.md).

## Layout

```text
src/                         pure TSX/JS package (no Rust)
web/host.js                  Web Host template for the JS package
examples/web/                fast Web/desktop example, no Rust nshm
native/nshm-amap-native/     Rust native package, Objective-C/JNI bridges, SDK glue
examples/native/             iOS/Android example using the native package
scripts/test-web.sh          real-browser JS error-path check
```

## SDK versions

- Android 3D Map `11.3.100_loc11.3.101_sea9.8.1` (latest official Maven release at the time of writing)
- iOS 3D Map `11.3.300` (official download page)
- iOS Foundation `1.9.5` NO-IDFA

SDK binaries are ignored by Git. Fetch and verify them only when using the native package:

```sh
./native/nshm-amap-native/scripts/fetch-sdks.sh
```

The iOS zip container is not byte-stable between downloads, so the script verifies the extracted `MAMapKit.framework` tree instead of the zip hash. The Android AAR is generated from the official jar, with `jni/arm64-v8a`, `jni/armeabi-v7a`, and Java classes.

## Use the TSX/JS package

```sh
git clone https://github.com/zhuolingzhao007/nshm-amap.git
cd /path/to/your-app
nsh add --path /path/to/nshm-amap
cp /path/to/nshm-amap/web/host.js ./amap-web-host.js
```

```json
{
  "dependencies": {
    "nshm-amap": { "path": "/path/to/nshm-amap" }
  },
  "capabilities": {
    "webview": { "hosts": ["localhost", "webapi.amap.com", "*.amap.com"] }
  },
  "web": {
    "host": "./amap-web-host.js",
    "connect": ["webapi.amap.com", "*.amap.com"]
  }
}
```

```tsx
import { MapView } from "nshm-amap";

<MapView
  camera={{ latitude: 39.90923, longitude: 116.397428, zoom: 12 }}
  privacyAccepted={accepted()}
  jsKey="YOUR_WEB_API_KEY"
  jsSecurityCode="TEST_ONLY_SECURITY_CODE"
  onMapPress={({ coordinate }) => console.log(coordinate)}
  onPoiPress={({ poi }) => console.log(poi.id, poi.name, poi.coordinate)}
  onError={({ code, message }) => console.error(code, message)}
  style={{ flex: 1 }}
/>
```

`examples/web` is the complete example. Run it with:

```sh
cd examples/web
nsh check
nsh dev --target web
```

## Use the native package

```sh
git clone https://github.com/zhuolingzhao007/nshm-amap.git
cd /path/to/your-app
nsh add --path /path/to/nshm-amap/native/nshm-amap-native
cp /path/to/nshm-amap/web/host.js ./amap-web-host.js
```

The native package depends on the TSX package, so one import covers every target:

```tsx
import { MapView } from "nshm-amap-native";

<MapView
  camera={camera()}
  privacyAccepted={accepted()}
  apiKey={platform.select({
    ios: "YOUR_IOS_API_KEY",
    android: "YOUR_ANDROID_API_KEY",
    default: "",
  })}
  jsKey="YOUR_WEB_API_KEY"
  style={{ flex: 1 }}
/>
```

`apiKey` is required on iOS/Android. `jsKey`, `jsSecurityCode`, `jsScriptUrl`, and `jsBaseUrl` are used only by the JS fallback. Credentials are read when the map is created; changing one requires remounting the component.

### Permissions and privacy

- Android declares only `INTERNET`; no location or storage permission is requested.
- The native SDK is not created until `camera`, `privacyAccepted=true`, and `apiKey` have all arrived.
- Revoking consent destroys the map and emits `ERR_PRIVACY_REQUIRED`; giving consent again requires remounting.
- iOS keeps `analysisAgree` disabled and sets `securityAgree` only after consent.
- The app owner remains responsible for its privacy policy, store declarations, and AMap commercial terms.

## iOS

The current official iOS SDK V11.3.300 contains an **arm64 device slice only**. It has no arm64 or x86_64 Simulator slice. Native MapView therefore requires a physical iOS device; it cannot run on the iOS Simulator.

After NSH creates the `.app`, install `AMap.bundle` and re-sign it:

```sh
./native/nshm-amap-native/scripts/ios-resources.sh /path/to/App.app \
  "Apple Development: …" /path/to/entitlements.plist
```

On a device, use the same identity, provisioning profile, and entitlements as the NSH package. Copying resources invalidates the existing signature.

### iPhone 13 Pro flow

1. Connect, unlock, and trust the phone; confirm it appears online:

   ```sh
   xcrun devicectl list devices
   ```

2. Package with a development identity and a profile that includes the device:

   ```sh
   cd examples/native
   nsh package App.tsx --target ios \
     --sign "Apple Development: …" \
     --profile "/path/to/profile.mobileprovision"
   ```

3. Extract the app's entitlements, install `AMap.bundle`, then re-sign:

   ```sh
   codesign -d --entitlements :- "/path/to/App.app" > /tmp/App.entitlements.plist
   ./native/nshm-amap-native/scripts/ios-resources.sh "/path/to/App.app" \
     "Apple Development: …" /tmp/App.entitlements.plist
   ```

4. Install and launch. The helper accepts the `.app` or `.ipa`, installs `AMap.bundle`, re-signs, and uses `devicectl`:

   ```sh
   ./scripts/install-ios-device.sh \
     examples/native/.nsh/out/*.ipa \
     00008110-001064A80EF2801E \
     com.example.nshmamapnative \
     "Apple Development: …"
   ```

The AMap Console key must be bound to the app's actual Bundle ID and signing identity. Without a valid key, the app reaches the map screen but reports an authentication error instead of drawing tiles.

## Toolchain

Use `huacnlee/cargo` from `~/.cargo/bin` ahead of Homebrew cargo:

```sh
export PATH="$HOME/.cargo/bin:$PATH"
```

It uses a shared cache and avoids multi-gigabyte project-local `target/` directories. Do not mix Homebrew `cargo/rustc` with rustup target libraries; that causes missing `core`/`std` errors and can corrupt a toolchain.

For Web builds NSH also needs a wasm-capable `clang` and `llvm-ar`, configured as described in NSH's Web documentation.

## Verification performed

- Rust unit tests: camera parsing/comparison.
- Android `cargo check` and Rust tests with the NDK linker.
- iOS device forced-symbol link with AMap V11.3.300, including `Metal` and `CFNetwork`.
- TSX/JS package `nsh check`.
- Native package `nsh check`.
- Headless example tests and Web Host mock tests.
- Real-browser placeholder-key error test via `./scripts/test-web.sh`.
- iPhone 13 Pro install/launch and visual AMap display confirmed by the project owner.

**Not yet verified:** Android runtime delegates, store-ready distribution signing, macOS/Windows/Linux WebView rendering, keyboard operation of the map canvas, or screen-reader/light/dark review.

## Open-source publication

This project is released under the MIT License; see [LICENSE](LICENSE). Before publishing:

1. Review `NOTICE`, AMap's SDK/commercial/privacy terms, and redistribution requirements.
2. Keep keys, signing material, SDK binaries, and provisioning profiles out of Git.
3. Run the checks on each platform you claim, including a physical iPhone and an Android ARM device.
4. Replace the placeholder app id and AMap keys before a store release.

The supported source distribution is currently **clone → fetch SDKs → `nsh add --path`**. Do not advertise a crates.io or turnkey Git install until SDK binary distribution is automated.
