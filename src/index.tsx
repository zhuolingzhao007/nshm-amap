import {
  effect,
  nativeComponent,
  platform,
  WebView,
  type NativeComponentRef,
  type ViewProps,
  type WebViewRef,
} from "nsh";
import {
  buildJsPage,
  parseJsMessage,
  type MapBounds,
  type MapCamera,
  type MapCoordinate,
  type MapError,
  type MapMarker,
  type MapOptions,
  type MapPadding,
  type MapPoi,
  type MapViewRef,
  type MarkerAnchor,
} from "./js-page";

export type {
  MapBounds,
  MapCamera,
  MapCoordinate,
  MapError,
  MapMarker,
  MapOptions,
  MapPadding,
  MapPoi,
  MapViewRef,
  MarkerAnchor,
} from "./js-page";

export interface MapViewProps {
  /** The controlled map camera. Coordinates use GCJ-02. */
  camera: MapCamera;
  /** Must be true before the native SDK or JS API is initialized. */
  privacyAccepted: boolean;
  /** Declarative map behavior. */
  options?: MapOptions;
  /** Declarative markers, keyed by stable `id`. */
  markers?: MapMarker[];
  /** Imperative map commands. */
  ref?: (ref: MapViewRef) => void;
  /** iOS/Android key, used by nshm-amap-native. Ignored by this JS package. */
  apiKey?: string;
  /** Web/JS API key. Required for the JS backend unless jsScriptUrl is supplied. */
  jsKey?: string;
  /** JS API security code. Plaintext is for testing only; production should use a proxy. */
  jsSecurityCode?: string;
  /** Optional production proxy script URL, without a callback parameter. HTTPS only. */
  jsScriptUrl?: string;
  /** Origin used by the WebView JS backend. Its hostname must be in the JS key whitelist. */
  jsBaseUrl?: string;
  style?: ViewProps["style"];
  class?: ViewProps["class"];
  testID?: string;
  accessibilityLabel?: string;
  /** The SDK reported that the map loaded. */
  onLoad?: (event: { camera: MapCamera }) => void;
  /** The user or an SDK update changed the camera. */
  onCameraChange?: (event: { camera: MapCamera }) => void;
  /** The user pressed the map. */
  onMapPress?: (event: { coordinate: MapCoordinate }) => void;
  /** The user long-pressed the map. */
  onMapLongPress?: (event: { coordinate: MapCoordinate }) => void;
  /** The user pressed a base-map POI. */
  onPoiPress?: (event: { poi: MapPoi }) => void;
  /** The user pressed a marker. */
  onMarkerPress?: (event: { markerId: string; coordinate: MapCoordinate }) => void;
  /** A draggable marker started moving. */
  onMarkerDragStart?: (event: { markerId: string; coordinate: MapCoordinate }) => void;
  /** A draggable marker stopped moving. */
  onMarkerDragEnd?: (event: { markerId: string; coordinate: MapCoordinate }) => void;
  /** A configuration, authentication, network, or rendering failure. */
  onError?: (event: MapError) => void;
}

interface WebHostProps {
  camera: MapCamera;
  privacyAccepted: boolean;
  options?: MapOptions;
  markers?: MapMarker[];
  jsKey?: string;
  jsSecurityCode?: string;
  jsScriptUrl?: string;
}

interface WebHostEvents {
  load: { camera: MapCamera };
  cameraChange: { camera: MapCamera };
  mapPress: { coordinate: MapCoordinate };
  mapLongPress: { coordinate: MapCoordinate };
  poiPress: { poi: MapPoi };
  markerPress: { markerId: string; coordinate: MapCoordinate };
  markerDragStart: { markerId: string; coordinate: MapCoordinate };
  markerDragEnd: { markerId: string; coordinate: MapCoordinate };
  error: MapError;
}

const WebHostMap = nativeComponent<WebHostProps, WebHostEvents>("nshm-amap/mapview", {
  props: ["camera", "privacyAccepted", "options", "markers", "jsKey", "jsSecurityCode", "jsScriptUrl"],
  events: ["load", "cameraChange", "mapPress", "mapLongPress", "poiPress", "markerPress", "markerDragStart", "markerDragEnd", "error"],
});

function WebHostMapView(props: MapViewProps & { bindRef?: (node: NativeComponentRef) => void }) {
  return (
    <WebHostMap
      ref={(node) => props.bindRef?.(node)}
      camera={props.camera}
      privacyAccepted={props.privacyAccepted}
      options={props.options}
      markers={props.markers}
      jsKey={props.jsKey}
      jsSecurityCode={props.jsSecurityCode}
      jsScriptUrl={props.jsScriptUrl}
      onLoad={props.onLoad}
      onCameraChange={props.onCameraChange}
      onMapPress={props.onMapPress}
      onMapLongPress={props.onMapLongPress}
      onPoiPress={props.onPoiPress}
      onMarkerPress={props.onMarkerPress}
      onMarkerDragStart={props.onMarkerDragStart}
      onMarkerDragEnd={props.onMarkerDragEnd}
      onError={props.onError}
      style={[{ flex: 1 }, props.style]}
      class={props.class}
      testID={props.testID}
      accessibilityLabel={props.accessibilityLabel}
    />
  );
}

function JsMapView(props: MapViewProps & { bindRef?: (node: WebViewRef) => void }) {
  let web: WebViewRef | undefined;
  // Camera/marker updates go through postMessage; config changes reload the page.
  const initialCamera = props.camera;
  const initialOptions = props.options;
  const initialMarkers = props.markers;
  const html = () =>
    buildJsPage({
      camera: initialCamera,
      privacyAccepted: props.privacyAccepted,
      options: initialOptions,
      markers: initialMarkers,
      jsKey: props.jsKey,
      jsSecurityCode: props.jsSecurityCode,
      jsScriptUrl: props.jsScriptUrl,
      jsBaseUrl: props.jsBaseUrl,
    });
  const sendCamera = () => {
    web?.postMessage(JSON.stringify({ type: "setCamera", camera: props.camera }));
  };
  effect(() => {
    const camera = props.camera;
    web?.postMessage(JSON.stringify({ type: "setCamera", camera }));
  });
  effect(() => {
    const options = props.options;
    web?.postMessage(JSON.stringify({ type: "setOptions", options: options ?? {} }));
  });
  effect(() => {
    const markers = props.markers ?? [];
    web?.postMessage(JSON.stringify({ type: "setMarkers", markers }));
  });
  effect(() => {
    let active = true;
    WebView.available().then((available) => {
      if (active && !available) {
        props.onError?.({
          code: "ERR_FEATURE_UNAVAILABLE_ON_PLATFORM",
          message: "WebView is unavailable or has not been granted by the app's capabilities.",
        });
      }
    });
    return () => {
      active = false;
    };
  });
  return (
    <WebView
      ref={(node) => {
        web = node;
        props.bindRef?.(node);
      }}
      html={html()}
      baseUrl={props.jsBaseUrl ?? "https://localhost/"}
      onLoad={sendCamera}
      onMessage={(event) => {
        const message = parseJsMessage(event.data);
        if (!message) {
          props.onError?.({ code: "ERR_INVALID_MESSAGE", message: "The map page sent an invalid message." });
        } else if (message.type === "error") {
          props.onError?.({ code: message.code, message: message.message });
        } else if (message.type === "load") {
          props.onLoad?.({ camera: message.camera });
        } else if (message.type === "cameraChange") {
          props.onCameraChange?.({ camera: message.camera });
        } else if (message.type === "mapPress") {
          props.onMapPress?.({ coordinate: message.coordinate });
        } else if (message.type === "mapLongPress") {
          props.onMapLongPress?.({ coordinate: message.coordinate });
        } else if (message.type === "poiPress") {
          props.onPoiPress?.({ poi: message.poi });
        } else if (message.type === "markerPress") {
          props.onMarkerPress?.({ markerId: message.markerId, coordinate: message.coordinate });
        } else if (message.type === "markerDragStart") {
          props.onMarkerDragStart?.({ markerId: message.markerId, coordinate: message.coordinate });
        } else {
          props.onMarkerDragEnd?.({ markerId: message.markerId, coordinate: message.coordinate });
        }
      }}
      onError={(event) =>
        props.onError?.({ code: event.code ?? "ERR_WEBVIEW", message: event.message })
      }
      style={[{ flex: 1 }, props.style]}
      class={props.class}
      testID={props.testID}
      accessibilityLabel={props.accessibilityLabel}
    />
  );
}

/** An AMap map using the JS API, in the Web Host on Web and in WebView elsewhere. */
export function MapView(props: MapViewProps) {
  let host: NativeComponentRef | undefined;
  let web: WebViewRef | undefined;
  const controller: MapViewRef = {
    setCamera: ({ camera, animated = false }) => {
      host?.command("setCamera", { camera, animated });
      web?.postMessage(JSON.stringify({ type: "setCamera", camera, animated }));
    },
    fitBounds: (bounds) => {
      host?.command("fitBounds", bounds);
      web?.postMessage(JSON.stringify({ type: "fitBounds", bounds }));
    },
  };
  props.ref?.(controller);

  if (platform.os === "web") {
    return (
      <WebHostMapView
        bindRef={(node) => (host = node)}
        camera={props.camera}
        privacyAccepted={props.privacyAccepted}
        options={props.options}
        markers={props.markers}
        jsKey={props.jsKey}
        jsSecurityCode={props.jsSecurityCode}
        jsScriptUrl={props.jsScriptUrl}
        onLoad={props.onLoad}
        onCameraChange={props.onCameraChange}
        onMapPress={props.onMapPress}
        onMapLongPress={props.onMapLongPress}
        onPoiPress={props.onPoiPress}
        onMarkerPress={props.onMarkerPress}
        onMarkerDragStart={props.onMarkerDragStart}
        onMarkerDragEnd={props.onMarkerDragEnd}
        onError={props.onError}
        style={props.style}
        class={props.class}
        testID={props.testID}
        accessibilityLabel={props.accessibilityLabel}
      />
    );
  }
  return (
    <JsMapView
      bindRef={(node) => (web = node)}
      camera={props.camera}
      privacyAccepted={props.privacyAccepted}
      options={props.options}
      markers={props.markers}
      jsKey={props.jsKey}
      jsSecurityCode={props.jsSecurityCode}
      jsScriptUrl={props.jsScriptUrl}
      jsBaseUrl={props.jsBaseUrl}
      onLoad={props.onLoad}
      onCameraChange={props.onCameraChange}
      onMapPress={props.onMapPress}
      onMapLongPress={props.onMapLongPress}
      onPoiPress={props.onPoiPress}
      onMarkerPress={props.onMarkerPress}
      onMarkerDragStart={props.onMarkerDragStart}
      onMarkerDragEnd={props.onMarkerDragEnd}
      onError={props.onError}
      style={props.style}
      class={props.class}
      testID={props.testID}
      accessibilityLabel={props.accessibilityLabel}
    />
  );
}
