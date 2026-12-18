# nshm-amap-native

Native iOS/Android AMap MapView for Native Shell. It exports the same `MapView` API as `nshm-amap` and falls back to that JS package on other platforms.

## SDKs

```sh
./scripts/fetch-sdks.sh
```

This downloads the pinned official AMap Android and iOS SDKs, verifies their hashes, builds the Android AAR, and extracts the iOS static frameworks. The binaries are ignored by Git. The current iOS SDK V11.3.300 is arm64 device-only and cannot link for an iOS Simulator.

## Use

```sh
nsh add --path /path/to/nshm-amap/native/nshm-amap-native
```

```tsx
import { MapView } from "nshm-amap-native";
```

`apiKey` is required on iOS/Android. The native map is not created until the controlled camera, privacy consent, and key have all arrived. Revoking consent destroys the map.

After NSH packages an iOS `.app`, install the SDK resource bundle and re-sign:

```sh
./scripts/ios-resources.sh /path/to/App.app "Apple Development: …" /path/to/entitlements.plist
```

See the repository root README for signing, AMap Console key binding, permissions, and the iPhone device flow.
