import {
  effect,
  lifecycle,
  nativeComponent,
  type NativeComponentRef,
} from "nsh";
import {
  MapView as JsMapView,
  type MapBounds,
  type MapCamera,
  type MapCoordinate,
  type MapError,
  type MapMarker,
  type MapOptions,
  type MapPadding,
  type MapPoi,
  type MapViewProps,
  type MarkerAnchor,
  type MapViewRef,
} from "nshm-amap";
import { Amap } from "nshm-amap-native/native";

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
} from "nshm-amap";

interface NativeProps {
  camera: MapCamera;
  privacyAccepted: boolean;
  options?: MapOptions;
  markers?: MapMarker[];
  apiKey?: string;
}

interface NativeEvents {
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

const NativeMap = nativeComponent<NativeProps, NativeEvents>("nshm-amap/mapview", {
  props: ["camera", "privacyAccepted", "options", "markers", "apiKey"],
  events: ["load", "cameraChange", "mapPress", "mapLongPress", "poiPress", "markerPress", "markerDragStart", "markerDragEnd", "error"],
});

function NativeMapView(props: MapViewProps & { bindRef?: (node: NativeComponentRef) => void }) {
  let map: NativeComponentRef | undefined;
  effect(() => {
    const state = lifecycle();
    map?.command(state === "active" ? "resume" : "pause");
  });
  return (
    <NativeMap
      ref={(node) => {
        map = node;
        props.bindRef?.(node);
      }}
      camera={props.camera}
      privacyAccepted={props.privacyAccepted}
      options={props.options}
      markers={props.markers}
      apiKey={props.apiKey}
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

/** The native AMap MapView on iOS/Android; the JS package's MapView elsewhere. */
export function MapView(props: MapViewProps) {
  let native: NativeComponentRef | undefined;
  if (Amap.nativeMapAvailable()) {
    const controller: MapViewRef = {
      setCamera: ({ camera, animated = false }) => native?.command("setCamera", { camera, animated }),
      fitBounds: (bounds) => native?.command("fitBounds", bounds),
    };
    props.ref?.(controller);
    return (
      <NativeMapView
        bindRef={(node) => (native = node)}
        camera={props.camera}
        privacyAccepted={props.privacyAccepted}
        options={props.options}
        markers={props.markers}
        apiKey={props.apiKey}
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
  return (
    <JsMapView
      ref={props.ref}
      camera={props.camera}
      privacyAccepted={props.privacyAccepted}
      options={props.options}
      markers={props.markers}
      apiKey={props.apiKey}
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
