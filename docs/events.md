# Map event contract

`nshm-amap` exposes NSH events, not native AMap objects. Every handler receives one JSON-shaped object. Events are asynchronous and never return a decision to the SDK.

Here `camera` means the map's visible perspective (center and zoom), not a device camera.

## Events

| TSX prop | Payload | Meaning |
| --- | --- | --- |
| `onLoad` | `{ camera }` | The SDK reported that the map loaded. |
| `onCameraChange` | `{ camera }` | A completed camera/region change. Continuous per-frame movement is deliberately not sent through JS. |
| `onMapPress` | `{ coordinate }` | The user pressed the map. `coordinate` is `{ latitude, longitude }` in GCJ-02. |
| `onMapLongPress` | `{ coordinate }` | The user held the map. The JS backend synthesizes this after 600 ms. |
| `onPoiPress` | `{ poi }` | The user pressed a base-map POI. `poi` is `{ id, name, coordinate }`. |
| `onMarkerPress` | `{ markerId, coordinate }` | The user pressed a marker. |
| `onMarkerDragStart` / `onMarkerDragEnd` | `{ markerId, coordinate }` | A draggable marker started or stopped moving. |
| `onError` | `{ code, message }` | Configuration, consent, authentication, network, event-validation, or rendering failure. `code` is stable; `message` is for people. |

```tsx
<MapView
  camera={camera()}
  privacyAccepted={accepted()}
  apiKey={apiKey}
  jsKey={jsKey}
  onMapPress={({ coordinate }) => console.log(coordinate.latitude, coordinate.longitude)}
  onPoiPress={({ poi }) => console.log(poi.id, poi.name, poi.coordinate)}
  onCameraChange={({ camera }) => cameraSignal.set(camera)}
  onError={({ code, message }) => console.error(code, message)}
/>
```

## Platform adapters

| Event | iOS | Android | Web / WebView JS |
| --- | --- | --- | --- |
| Load | `mapViewDidFinishLoadingMap` | `OnMapLoadedListener` | `complete` |
| Camera | `regionDidChangeAnimated` | `onCameraChangeFinish` | `moveend`, `zoomend` |
| Map press | `didSingleTappedAtCoordinate` | `onMapClick` | `click` |
| Map long press | `didLongPressedAtCoordinate` | `OnMapLongClickListener` | pointer/touch hold |
| POI press | `didTouchPois` | `onPOIClick` | `hotspotclick` |
| Marker press | `didSelectAnnotationView` | `OnMarkerClickListener` | marker `click` |
| Marker drag | `didChangeDragState` | `OnMarkerDragListener` | marker `dragstart` / `dragend` |
| Failure | `mapViewDidFailLoadingMap` and plugin validation | Plugin validation and JNI failures | Script timeout, SDK errors, and payload validation |

iOS can return several `MATouchPoi` values for one gesture; the adapter emits one `poiPress` per value, in array order. A platform may also report a map press and a POI press for the same gesture. The plugin does not invent a timing-based deduplication policy; applications that need one should use their domain knowledge.

## Declarative options

```ts
interface MapOptions {
  styleId?: string;
  mapType?: "standard" | "satellite" | "night";
  traffic?: boolean;
  buildings?: boolean;
  labels?: boolean;
  compass?: boolean;
  scale?: boolean;
  language?: "zh-CN" | "en";
  gestures?: { pan?: boolean; zoom?: boolean; rotate?: boolean };
}
```

Each backend applies the fields it supports through its native settings. JS maps `compass` to `ControlBar` and `scale` to `Scale` where those controls exist. Options update the live map; they do not recreate it.

`styleId` is an AMap custom style id. A custom style takes precedence over `mapType`; remove `styleId` to return to the normal style. English labels should not be combined with a custom style on iOS, matching the SDK restriction.

## Markers

```ts
type MarkerAnchor =
  | "top-left" | "top-center" | "top-right"
  | "middle-left" | "center" | "middle-right"
  | "bottom-left" | "bottom-center" | "bottom-right";

interface MapMarker {
  id: string;
  position: { latitude: number; longitude: number };
  title?: string;
  snippet?: string;
  icon?: string;
  anchor?: MarkerAnchor;
  draggable?: boolean;
  visible?: boolean;
  zIndex?: number;
}
```

The `markers` prop is a controlled replacement set keyed by stable, unique `id`; at most 10,000 are accepted. Native backends rebuild their marker overlays when the set changes. `title`/`snippet` appear in the marker callout. `anchor` is one of the nine `top-left` … `bottom-right` positions and defaults to `bottom-center`; it applies when a custom icon is present.

`icon` must be a PNG or JPEG base64 data URI. Remote URLs and app-bundle file paths are intentionally not accepted because the Android AMap SDK cannot load a URL synchronously, and guessing a platform asset path would make the contract unstable. Keep icons small: each data URI is capped at 400,000 characters.

## Commands

```ts
let map: MapViewRef | undefined;
<MapView ref={(node) => (map = node)} … />;

map?.setCamera({ camera, animated: true });
map?.fitBounds({
  southWest,
  northEast,
  padding: { top: 80, right: 40, bottom: 120, left: 40 },
});
```

`padding` is optional and uses points on iOS, dp on Android, and CSS pixels on Web. iOS fits a coordinate region with `edgePadding`, Android uses `newLatLngBoundsRect`, and JS fits a temporary transparent rectangle with `setFitView` when padding is non-zero.

## Delivery and lifecycle rules

1. Native delegates/listeners convert values to small JSON payloads; native object references never cross into TSX.
2. WebView messages are untrusted input. `parseJsMessage` validates the event name, coordinate ranges, and POI fields before any application callback runs. Marker icon data URIs are validated and capped before entering any platform SDK.
3. Camera props and events are compared at map precision to prevent controlled-value feedback loops. `markers` is a full controlled replacement set; a drag-end handler can write the new position back without creating a second source of truth.
4. Listeners are removed before map destruction. Events arriving after destruction are ignored.
5. Revoking privacy consent destroys the map and emits `ERR_PRIVACY_REQUIRED`. A later consent requires a new component mount.
6. New events and payload fields are additive. Existing event names, payload fields, and meanings must not be silently changed.

## Verification

- Rust tests cover camera, options, bounds/padding, and marker parsing and comparison.
- TSX tests cover JS message and POI/coordinate validation and inline-script escaping.
- `web/host.test.mjs` uses a mock AMap object to prove consent gating, revocation, `click`/`hotspotclick` forwarding, options/markers, padding bounds, and invalid-event handling.
- `scripts/test-web.sh` proves that a real browser surfaces loading/configuration errors with a placeholder key.

On a physical iPhone, the map, default marker, custom data-URI marker, and marker callout are visually verified. Long-press, drag, and `fitBounds` padding still need a hands-on check; Android runtime verification is pending. Compilation and mock tests are not a substitute for those checks.
