export interface MapCamera {
  /** GCJ-02 latitude, from -90 to 90. */
  latitude: number;
  /** GCJ-02 longitude, from -180 to 180. */
  longitude: number;
  /** Zoom level; the SDK clamps it to its supported range. */
  zoom: number;
}

export interface MapError {
  code: string;
  message: string;
}

export interface MapCoordinate {
  latitude: number;
  longitude: number;
}

export interface MapPoi {
  id: string;
  name: string;
  coordinate: MapCoordinate;
}

export type MapType = "standard" | "satellite" | "night";
export type MapLanguage = "zh-CN" | "en";
export type MarkerAnchor =
  | "top-left"
  | "top-center"
  | "top-right"
  | "middle-left"
  | "center"
  | "middle-right"
  | "bottom-left"
  | "bottom-center"
  | "bottom-right";

const MARKER_ANCHORS: MarkerAnchor[] = [
  "top-left",
  "top-center",
  "top-right",
  "middle-left",
  "center",
  "middle-right",
  "bottom-left",
  "bottom-center",
  "bottom-right",
];

export interface MapGestures {
  pan?: boolean;
  zoom?: boolean;
  rotate?: boolean;
}

export interface MapOptions {
  /** AMap custom style id from the AMap style platform. */
  styleId?: string;
  mapType?: MapType;
  traffic?: boolean;
  buildings?: boolean;
  labels?: boolean;
  compass?: boolean;
  scale?: boolean;
  language?: MapLanguage;
  gestures?: MapGestures;
}

export interface MapMarker {
  id: string;
  position: MapCoordinate;
  title?: string;
  /** Callout body shown below the title. */
  snippet?: string;
  /** A PNG or JPEG base64 data URI for a custom marker image. */
  icon?: string;
  /** Where the icon touches its coordinate. Defaults to bottom-center. */
  anchor?: MarkerAnchor;
  draggable?: boolean;
  visible?: boolean;
  zIndex?: number;
}

export interface MapPadding {
  top?: number;
  right?: number;
  bottom?: number;
  left?: number;
}

export interface MapBounds {
  southWest: MapCoordinate;
  northEast: MapCoordinate;
  /** Extra viewport space, in points/dp/CSS pixels, kept free around the bounds. */
  padding?: MapPadding;
}

export interface MapViewRef {
  /** Sets the camera from the app, optionally animated. */
  setCamera(options: { camera: MapCamera; animated?: boolean }): void;
  /** Fits a south-west/north-east box in the map viewport. */
  fitBounds(options: MapBounds): void;
}

export type JsMessage =
  | { type: "load"; camera: MapCamera }
  | { type: "cameraChange"; camera: MapCamera }
  | { type: "mapPress"; coordinate: MapCoordinate }
  | { type: "mapLongPress"; coordinate: MapCoordinate }
  | { type: "poiPress"; poi: MapPoi }
  | { type: "markerPress"; markerId: string; coordinate: MapCoordinate }
  | { type: "markerDragStart" | "markerDragEnd"; markerId: string; coordinate: MapCoordinate }
  | { type: "error"; code: string; message: string };

export interface JsPageOptions {
  camera: MapCamera;
  privacyAccepted: boolean;
  options?: MapOptions;
  markers?: MapMarker[];
  jsKey?: string;
  jsSecurityCode?: string;
  jsScriptUrl?: string;
  jsBaseUrl?: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function numberInRange(value: unknown, minimum: number, maximum: number): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= minimum && value <= maximum;
}

export function parseMapOptions(value: unknown): MapOptions | null {
  if (value === undefined) return {};
  if (!isRecord(value)) return null;
  const options: MapOptions = {};
  if (value.styleId !== undefined) {
    if (typeof value.styleId !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(value.styleId)) return null;
    options.styleId = value.styleId;
  }
  if (value.mapType !== undefined) {
    if (value.mapType !== "standard" && value.mapType !== "satellite" && value.mapType !== "night") return null;
    options.mapType = value.mapType;
  }
  for (const key of ["traffic", "buildings", "labels", "compass", "scale"] as const) {
    if (value[key] !== undefined) {
      if (typeof value[key] !== "boolean") return null;
      options[key] = value[key];
    }
  }
  if (value.language !== undefined) {
    if (value.language !== "zh-CN" && value.language !== "en") return null;
    options.language = value.language;
  }
  if (value.gestures !== undefined) {
    if (!isRecord(value.gestures)) return null;
    const gestures: MapGestures = {};
    for (const key of ["pan", "zoom", "rotate"] as const) {
      if (value.gestures[key] !== undefined) {
        if (typeof value.gestures[key] !== "boolean") return null;
        gestures[key] = value.gestures[key];
      }
    }
    options.gestures = gestures;
  }
  return options;
}

export function parseMarkers(value: unknown): MapMarker[] | null {
  if (!Array.isArray(value) || value.length > 10_000) return null;
  const markers: MapMarker[] = [];
  const ids = new Set<string>();
  for (const item of value) {
    if (!isRecord(item)) return null;
    const coordinate = parseCoordinate(item.position);
    if (!coordinate || typeof item.id !== "string" || item.id.length === 0 || ids.has(item.id)) return null;
    if (item.title !== undefined && (typeof item.title !== "string" || item.title.length > 2048)) return null;
    if (item.snippet !== undefined && (typeof item.snippet !== "string" || item.snippet.length > 2048)) return null;
    if (item.anchor !== undefined && !MARKER_ANCHORS.includes(item.anchor as MarkerAnchor)) return null;
    if (item.icon !== undefined && !validMarkerIcon(item.icon)) return null;
    if (item.draggable !== undefined && typeof item.draggable !== "boolean") return null;
    if (item.visible !== undefined && typeof item.visible !== "boolean") return null;
    if (item.zIndex !== undefined && (typeof item.zIndex !== "number" || !Number.isFinite(item.zIndex))) return null;
    ids.add(item.id);
    const marker: MapMarker = { id: item.id, position: coordinate };
    if (item.title !== undefined) marker.title = item.title;
    if (item.snippet !== undefined) marker.snippet = item.snippet;
    if (item.icon !== undefined) marker.icon = item.icon;
    if (item.anchor !== undefined) marker.anchor = item.anchor as MarkerAnchor;
    if (item.draggable !== undefined) marker.draggable = item.draggable;
    if (item.visible !== undefined) marker.visible = item.visible;
    if (item.zIndex !== undefined) marker.zIndex = item.zIndex;
    markers.push(marker);
  }
  return markers;
}

function validMarkerIcon(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length <= 400_000 &&
    /^data:image\/(png|jpeg|jpg);base64,[A-Za-z0-9+/=]+$/.test(value)
  );
}

function parsePadding(value: unknown): MapPadding | null {
  if (value === undefined) return {};
  if (!isRecord(value)) return null;
  const padding: MapPadding = {};
  for (const key of ["top", "right", "bottom", "left"] as const) {
    if (value[key] !== undefined) {
      if (!numberInRange(value[key], 0, 2000)) return null;
      padding[key] = value[key];
    }
  }
  return padding;
}

function parseBounds(value: unknown): MapBounds | null {
  if (!isRecord(value)) return null;
  const southWest = parseCoordinate(value.southWest);
  const northEast = parseCoordinate(value.northEast);
  const padding = parsePadding(value.padding);
  if (!southWest || !northEast || !padding) return null;
  if (southWest.latitude > northEast.latitude || southWest.longitude > northEast.longitude) return null;
  const bounds: MapBounds = { southWest, northEast };
  if (value.padding !== undefined) bounds.padding = padding;
  return bounds;
}

export function parseCamera(value: unknown): MapCamera | null {
  if (!isRecord(value)) return null;
  const { latitude, longitude, zoom } = value;
  if (!numberInRange(latitude, -90, 90)) return null;
  if (!numberInRange(longitude, -180, 180)) return null;
  if (!numberInRange(zoom, 0, 30)) return null;
  if (Object.keys(value).some((key) => !["latitude", "longitude", "zoom"].includes(key))) return null;
  return { latitude, longitude, zoom };
}

export function parseCoordinate(value: unknown): MapCoordinate | null {
  if (!isRecord(value)) return null;
  const { latitude, longitude } = value;
  if (!numberInRange(latitude, -90, 90)) return null;
  if (!numberInRange(longitude, -180, 180)) return null;
  if (Object.keys(value).some((key) => !["latitude", "longitude"].includes(key))) return null;
  return { latitude, longitude };
}

function parsePoi(value: unknown): MapPoi | null {
  if (!isRecord(value) || typeof value.id !== "string" || typeof value.name !== "string") return null;
  const coordinate = parseCoordinate(value.coordinate);
  return coordinate ? { id: value.id, name: value.name, coordinate } : null;
}

export function parseJsMessage(data: string): JsMessage | null {
  try {
    const value: unknown = JSON.parse(data);
    if (!isRecord(value)) return null;
    if (value.type === "mapPress" || value.type === "mapLongPress") {
      const coordinate = parseCoordinate(value.coordinate);
      return coordinate ? { type: value.type, coordinate } : null;
    }
    if (value.type === "markerPress" || value.type === "markerDragStart" || value.type === "markerDragEnd") {
      const coordinate = parseCoordinate(value.coordinate);
      return coordinate && typeof value.markerId === "string"
        ? { type: value.type, markerId: value.markerId, coordinate }
        : null;
    }
    if (value.type === "poiPress") {
      const poi = parsePoi(value.poi);
      return poi ? { type: "poiPress", poi } : null;
    }
    if (value.type === "error") {
      return typeof value.code === "string" && typeof value.message === "string"
        ? { type: "error", code: value.code, message: value.message }
        : null;
    }
    if (value.type !== "load" && value.type !== "cameraChange") return null;
    const camera = parseCamera(value.camera);
    return camera ? { type: value.type, camera } : null;
  } catch {
    return null;
  }
}

/** JSON for an inline script, including protection against a `</script>` break-out. */
function literal(value: unknown): string {
  return (JSON.stringify(value) ?? "null")
    .replaceAll("&", "\\u0026")
    .replaceAll("<", "\\u003c")
    .replaceAll(">", "\\u003e");
}

function scriptUrl(options: JsPageOptions): string | null {
  const callback = "__nshmAmapInit";
  if (options.jsScriptUrl) {
    if (!/^https:\/\//i.test(options.jsScriptUrl) || /[?&]callback=/.test(options.jsScriptUrl)) return null;
    return `${options.jsScriptUrl}${options.jsScriptUrl.includes("?") ? "&" : "?"}callback=${callback}`;
  }
  if (!options.jsKey) return null;
  return `https://webapi.amap.com/maps?v=2.0&key=${encodeURIComponent(options.jsKey)}&callback=${callback}`;
}

export function buildJsPage(options: JsPageOptions): string {
  const camera = parseCamera(options.camera);
  const mapOptions = parseMapOptions(options.options);
  const markers = parseMarkers(options.markers ?? []);
  const baseUrl = options.jsBaseUrl ?? "https://localhost/";
  const url = scriptUrl(options);
  const configurationError = !camera
    ? { code: "ERR_INVALID_CAMERA", message: "The initial camera is invalid." }
    : !mapOptions
      ? { code: "ERR_INVALID_OPTIONS", message: "The map options are invalid." }
      : !markers
        ? { code: "ERR_INVALID_MARKERS", message: "The map markers are invalid." }
    : !options.privacyAccepted
      ? { code: "ERR_PRIVACY_REQUIRED", message: "Privacy consent is required before loading AMap." }
      : !/^https:\/\//i.test(baseUrl)
        ? { code: "ERR_INVALID_BASE_URL", message: "jsBaseUrl must use HTTPS." }
        : !url
          ? {
              code: "ERR_AMAP_CONFIG",
              message: "Provide jsKey, or an HTTPS jsScriptUrl without a callback parameter.",
            }
          : null;

  return `<!doctype html>
<html><head><meta name="viewport" content="width=device-width,initial-scale=1">
<style>html,body,#container{width:100%;height:100%;margin:0;overflow:hidden}body{font:16px system-ui}</style>
</head><body><div id="container" role="application" aria-label="AMap map">正在加载高德地图…</div>
<script>
(() => {
  const container = document.getElementById("container");
  const initialCamera = ${literal(camera ?? options.camera)};
  const initialOptions = ${literal(mapOptions ?? {})};
  const initialMarkers = ${literal(markers ?? [])};
  const configurationError = ${literal(configurationError)};
  const securityCode = ${literal(options.jsSecurityCode ?? null)};
  const url = ${literal(url)};
  let map = null;
  let pendingCamera = initialCamera;
  let lastCamera = "";
  let initialized = false;
  let trafficLayer = null;
  let compassControl = null;
  let scaleControl = null;
  let longPressTimer = null;
  let longPressCoordinate = null;
  let suppressClick = false;
  let infoWindow = null;
  const markerObjects = new Map();
  const post = (message) => window.nsh?.postMessage(JSON.stringify(message));
  const coordinateFrom = (lnglat) => ({
    latitude: typeof lnglat?.getLat === "function" ? lnglat.getLat() : lnglat?.lat,
    longitude: typeof lnglat?.getLng === "function" ? lnglat.getLng() : lnglat?.lng,
  });
  const validCoordinate = (value) => value && Number.isFinite(value.latitude) && value.latitude >= -90 && value.latitude <= 90 && Number.isFinite(value.longitude) && value.longitude >= -180 && value.longitude <= 180;
  const validCamera = (value) => validCoordinate(value) && Number.isFinite(value.zoom) && value.zoom >= 0 && value.zoom <= 30;
  const showError = (code, message) => {
    container.textContent = code + ": " + message;
    post({ type: "error", code, message });
  };
  const currentCamera = () => {
    const center = map.getCenter();
    return { latitude: center.lat, longitude: center.lng, zoom: map.getZoom() };
  };
  const emitCamera = (type) => {
    const camera = currentCamera();
    const serialized = JSON.stringify(camera);
    if (serialized === lastCamera) return;
    lastCamera = serialized;
    post({ type, camera });
  };
  const applyCamera = (camera, force = false, animated = false) => {
    pendingCamera = camera;
    if (!map) return;
    const current = currentCamera();
    if (!force && Math.abs(current.latitude - camera.latitude) < 1e-7 && Math.abs(current.longitude - camera.longitude) < 1e-7 && Math.abs(current.zoom - camera.zoom) < 1e-3) return;
    if (animated && typeof map.setZoomAndCenter === "function") {
      map.setZoomAndCenter(camera.zoom, [camera.longitude, camera.latitude], false, 300);
    } else {
      map.setCenter([camera.longitude, camera.latitude]);
      map.setZoom(camera.zoom);
    }
  };
  const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[character]);
  const applyOptions = (options) => {
    if (!map || !options) return;
    if (typeof map.setMapStyle === "function") {
      map.setMapStyle("amap://styles/" + (options.styleId || "normal"));
    }
    if (options.mapType) {
      const types = { standard: AMap.MAP_TYPE_NORMAL, satellite: AMap.MAP_TYPE_SATELLITE, night: AMap.MAP_TYPE_NIGHT };
      map.setMapType(types[options.mapType]);
    }
    if (typeof options.traffic === "boolean") {
      if (options.traffic && !trafficLayer) {
        trafficLayer = new AMap.TileLayer.Traffic();
        map.add(trafficLayer);
      } else if (!options.traffic && trafficLayer) {
        map.remove(trafficLayer);
        trafficLayer = null;
      }
    }
    if (options.buildings !== undefined || options.labels !== undefined) {
      const features = ["bg", "road"];
      if (options.labels !== false) features.push("point");
      if (options.buildings !== false) features.push("building");
      map.setFeatures(features);
    }
    if (options.gestures) {
      const status = {};
      if (options.gestures.pan !== undefined) status.dragEnable = options.gestures.pan;
      if (options.gestures.zoom !== undefined) status.zoomEnable = options.gestures.zoom;
      if (options.gestures.rotate !== undefined) status.rotateEnable = options.gestures.rotate;
      map.setStatus(status);
    }
    if (options.compass !== undefined) {
      if (compassControl) {
        map.removeControl(compassControl);
        compassControl = null;
      }
      if (options.compass && typeof AMap.ControlBar === "function") {
        compassControl = new AMap.ControlBar({ showZoomBar: false, showControlButton: true });
        map.addControl(compassControl);
      }
    }
    if (options.scale !== undefined) {
      if (scaleControl) {
        map.removeControl(scaleControl);
        scaleControl = null;
      }
      if (options.scale && typeof AMap.Scale === "function") {
        scaleControl = new AMap.Scale();
        map.addControl(scaleControl);
      }
    }
    if (options.language) map.setLang(options.language === "en" ? "en" : "zh_cn");
  };
  const applyMarkers = (markers) => {
    if (!map || !Array.isArray(markers)) return;
    for (const marker of markerObjects.values()) map.remove(marker);
    markerObjects.clear();
    for (const item of markers) {
      if (!item || typeof item.id !== "string" || !validCoordinate(item.position)) continue;
      const marker = new AMap.Marker({
        position: [item.position.longitude, item.position.latitude],
        title: item.title || "",
        ...(item.icon && item.anchor ? { anchor: item.anchor } : {}),
        draggable: item.draggable === true,
        visible: item.visible !== false,
        zIndex: Number.isFinite(item.zIndex) ? item.zIndex : 0,
        ...(item.icon ? { icon: item.icon } : {}),
      });
      const emitMarker = (type) => {
        const coordinate = coordinateFrom(marker.getPosition());
        if (validCoordinate(coordinate)) post({ type, markerId: item.id, coordinate });
      };
      marker.on("click", () => {
        suppressClick = true;
        emitMarker("markerPress");
        if ((item.title || item.snippet) && typeof AMap.InfoWindow === "function") {
          if (!infoWindow) infoWindow = new AMap.InfoWindow({ offset: new AMap.Pixel(0, -30) });
          const title = item.title ? "<strong>" + escapeHtml(item.title) + "</strong>" : "";
          const snippet = item.snippet ? "<div>" + escapeHtml(item.snippet) + "</div>" : "";
          infoWindow.setContent(title + snippet);
          infoWindow.open(map, marker.getPosition());
        }
      });
      marker.on("dragstart", () => emitMarker("markerDragStart"));
      marker.on("dragend", () => emitMarker("markerDragEnd"));
      map.add(marker);
      markerObjects.set(item.id, marker);
    }
  };
  const applyBounds = (bounds) => {
    if (!map || !bounds || !validCoordinate(bounds.southWest) || !validCoordinate(bounds.northEast)) return;
    const southWest = new AMap.LngLat(bounds.southWest.longitude, bounds.southWest.latitude);
    const northEast = new AMap.LngLat(bounds.northEast.longitude, bounds.northEast.latitude);
    const mapBounds = new AMap.Bounds(southWest, northEast);
    const padding = bounds.padding || {};
    const avoid = [padding.top || 0, padding.right || 0, padding.bottom || 0, padding.left || 0];
    if (avoid.some((value) => value > 0) && typeof AMap.Rectangle === "function" && typeof map.setFitView === "function") {
      const rectangle = new AMap.Rectangle({ bounds: mapBounds, fillOpacity: 0, strokeOpacity: 0 });
      map.add(rectangle);
      map.setFitView([rectangle], false, avoid, 18, 300);
      setTimeout(() => map && map.remove(rectangle), 400);
      return;
    }
    map.setBounds(mapBounds);
  };
  const beginLongPress = (event) => {
    if (longPressTimer) clearTimeout(longPressTimer);
    const coordinate = coordinateFrom(event.lnglat);
    if (!validCoordinate(coordinate)) return;
    longPressCoordinate = coordinate;
    longPressTimer = setTimeout(() => {
      if (!longPressCoordinate) return;
      suppressClick = true;
      post({ type: "mapLongPress", coordinate: longPressCoordinate });
      longPressCoordinate = null;
      longPressTimer = null;
    }, 600);
  };
  const cancelLongPress = () => {
    if (longPressTimer) clearTimeout(longPressTimer);
    longPressTimer = null;
    longPressCoordinate = null;
  };
  window.addEventListener("message", (event) => {
    try {
      const message = JSON.parse(event.data);
      if (message.type === "setCamera") {
        if (!validCamera(message.camera)) {
          showError("ERR_INVALID_CAMERA", "The camera sent by the app is invalid.");
          return;
        }
        applyCamera(message.camera, true, message.animated === true);
      } else if (message.type === "setOptions") {
        if (!message.options || typeof message.options !== "object") {
          showError("ERR_INVALID_OPTIONS", "The map options sent by the app are invalid.");
          return;
        }
        applyOptions(message.options);
      } else if (message.type === "setMarkers") {
        if (!Array.isArray(message.markers)) {
          showError("ERR_INVALID_MARKERS", "The markers sent by the app are invalid.");
          return;
        }
        applyMarkers(message.markers);
      } else if (message.type === "fitBounds") {
        applyBounds(message.bounds);
      }
    } catch {
      showError("ERR_INVALID_MESSAGE", "The app sent an invalid message.");
    }
  });
  const timeout = setTimeout(() => {
    if (!initialized) showError("ERR_AMAP_LOAD", "AMap did not initialize. Check the key, security code, domain whitelist, and network.");
  }, 10000);
  window.__nshmAmapInit = () => {
    if (initialized) return;
    initialized = true;
    clearTimeout(timeout);
    try {
      map = new AMap.Map("container", {
        center: [pendingCamera.longitude, pendingCamera.latitude],
        zoom: pendingCamera.zoom,
        resizeEnable: true,
      });
      map.on("complete", () => post({ type: "load", camera: currentCamera() }));
      map.on("moveend", () => emitCamera("cameraChange"));
      map.on("zoomend", () => emitCamera("cameraChange"));
      map.on("mousedown", beginLongPress);
      map.on("touchstart", beginLongPress);
      map.on("mouseup", cancelLongPress);
      map.on("touchend", cancelLongPress);
      map.on("dragstart", cancelLongPress);
      map.on("moveend", cancelLongPress);
      map.on("click", (event) => {
        if (suppressClick) {
          suppressClick = false;
          return;
        }
        const coordinate = coordinateFrom(event.lnglat);
        if (!validCoordinate(coordinate)) {
          showError("ERR_INVALID_EVENT", "The map click event has an invalid coordinate.");
          return;
        }
        post({ type: "mapPress", coordinate });
      });
      map.on("hotspotclick", (event) => {
        const coordinate = coordinateFrom(event.lnglat);
        const id = typeof event.id === "string" || typeof event.id === "number" ? String(event.id) : "";
        if (!validCoordinate(coordinate) || typeof event.name !== "string") {
          showError("ERR_INVALID_EVENT", "The POI event has an invalid payload.");
          return;
        }
        post({ type: "poiPress", poi: { id, name: event.name, coordinate } });
      });
      container.textContent = "";
      applyOptions(initialOptions);
      applyMarkers(initialMarkers);
      applyCamera(pendingCamera, true);
    } catch (error) {
      showError("ERR_AMAP_INIT", String(error));
    }
  };
  if (configurationError) {
    clearTimeout(timeout);
    showError(configurationError.code, configurationError.message);
    return;
  }
  if (securityCode) {
    window._AMapSecurityConfig = Object.assign({}, window._AMapSecurityConfig, { securityJsCode: securityCode });
  }
  if (window.AMap) {
    window.__nshmAmapInit();
    return;
  }
  const script = document.createElement("script");
  script.src = url;
  script.onerror = () => {
    clearTimeout(timeout);
    showError("ERR_AMAP_SCRIPT", "The AMap script could not be loaded.");
  };
  document.head.appendChild(script);
})();
</script></body></html>`;
}
