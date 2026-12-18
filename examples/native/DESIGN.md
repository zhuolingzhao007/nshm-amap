# nshm-amap example design

## Task and scope

The primary task is to let a developer verify that the standalone NSH client can show an AMap map after explicit privacy consent. The map is the primary content; configuration and status stay secondary. The first version covers display, center/zoom props, camera events, map/POI press events, and actionable load/configuration errors. Markers, location, search, and navigation are out of scope.

Targets:

- iOS and Android: native AMap SDK.
- Web: the same native-component name, implemented by the copied Web Host with the AMap JS API in the page origin.
- macOS, Windows, Linux, and other graphical targets without a native backend: AMap JS API in `WebView`.
- TUI or a target without a web engine: an explicit error, never a blank map.

## Ownership and composition

`App` owns consent, the controlled camera, and status text, including the latest map/POI interaction. `MapView` owns only the native/WebView lifecycle. `ui/Button` wraps `nsh/base` `Button`; `ui/Consent` composes the consent explanation and privacy link. The app uses semantic theme tokens, the spacing/type scales, safe-area padding, and no raw presentation colors.

The consent button is reachable by touch, keyboard (Tab + Enter/Space), and screen reader. The privacy link has link semantics and an accessible name. Map errors remain as text near the map and are not communicated by color alone.

## Motion inventory

| Change | Tool and tokens | Reduced motion |
| --- | --- | --- |
| Consent button hover | `transition-colors`, `duration-150` (`instant`), muted wash | Instant |
| Consent button press | `transition-transform`, `duration-150`, scale 0.97 with soft settle | `motion-reduce:active:scale-100` |
| Consent → map | No decorative transition; the primary map appears immediately and its own SDK loading state is shown | Same |
| Loading → ready/error text | Instant text update; no repeated animation on status or camera events | Same |
| Map/POI press → interaction text | Instant text update; no animation on high-frequency map events | Same |
| Camera prop update | Native SDK immediate update; user gestures keep the platform's native behavior | No added animation |
| Sound | None; the task needs no sound | Same |

Verification on real targets is recorded in the final report; an unrun platform is not marked as checked.
