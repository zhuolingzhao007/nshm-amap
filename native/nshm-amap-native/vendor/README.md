# Vendor SDKs

Run `./scripts/fetch-sdks.sh` from the repository root. It downloads the pinned official AMap packages, verifies their SHA-256 hashes, creates the Android AAR, and extracts the iOS static frameworks into `vendor/ios/`.

Sources:

- Android 3D Map `11.3.100_loc11.3.101_sea9.8.1`: https://repo.maven.apache.org/maven2/com/amap/api/3dmap-location-search/
- iOS 3D Map `11.3.300`: https://a.amap.com/lbs/static/zip/AMap_iOS_3DMap_Lib_V11.3.300.zip
- iOS Foundation `1.9.5` NO-IDFA: https://a.amap.com/lbs/static/zip/AMap_iOS_Foundation_NO_IDFA_Lib_V1.9.5.zip

The SDK binaries are ignored by Git because of their size. Review AMap's licence and privacy requirements before distributing them. The iOS framework contains an arm64 device static slice only; the current official SDK has no Simulator slice. The download script verifies the extracted framework tree because the official zip container itself is not byte-stable between downloads.
