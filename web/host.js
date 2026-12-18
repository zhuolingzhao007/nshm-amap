const COMPONENT = "nshm-amap/mapview";
let sdkPromise = null;
let sdkKey = null;
let callbackId = 0;

function codedError(code, message) {
  const error = new Error(message);
  error.code = code;
  return error;
}

function scriptUrl(options, callback) {
  if (options.jsScriptUrl) {
    if (!/^https:\/\//i.test(options.jsScriptUrl) || /[?&]callback=/.test(options.jsScriptUrl)) {
      throw codedError("ERR_AMAP_CONFIG", "jsScriptUrl must use HTTPS and omit the callback parameter.");
    }
    return `${options.jsScriptUrl}${options.jsScriptUrl.includes("?") ? "&" : "?"}callback=${callback}`;
  }
  if (!options.jsKey) {
    throw codedError("ERR_AMAP_CONFIG", "Provide jsKey or jsScriptUrl before loading AMap.");
  }
  return `https://webapi.amap.com/maps?v=2.0&key=${encodeURIComponent(options.jsKey)}&callback=${callback}`;
}

function loadSdk(options) {
  if (window.AMap) return Promise.resolve(window.AMap);
  const key = JSON.stringify([options.jsKey, options.jsSecurityCode, options.jsScriptUrl]);
  if (sdkPromise && sdkKey === key) return sdkPromise;
  if (sdkPromise) {
    return Promise.reject(codedError("ERR_AMAP_CONFIG", "AMap loaded with different credentials; reload the page to change them."));
  }
  sdkKey = key;
  sdkPromise = new Promise((resolve, reject) => {
    const callback = `__nshmAmap${++callbackId}`;
    let settled = false;
    let script;
    const finish = (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      delete window[callback];
      if (error) {
        sdkPromise = null;
        sdkKey = null;
        reject(error);
      } else {
        resolve(window.AMap);
      }
    };
    const timer = setTimeout(
      () => finish(codedError("ERR_AMAP_LOAD", "AMap did not initialize. Check the key, security code, domain whitelist, and network.")),
      10000,
    );
    window[callback] = () => {
      if (window.AMap) finish();
      else finish(codedError("ERR_AMAP_INIT", "The AMap callback ran without an AMap global."));
    };
    if (options.jsSecurityCode) {
      window._AMapSecurityConfig = Object.assign({}, window._AMapSecurityConfig, {
        securityJsCode: options.jsSecurityCode,
      });
    }
    try {
      script = document.createElement("script");
      script.src = scriptUrl(options, callback);
      script.onerror = () => finish(codedError("ERR_AMAP_SCRIPT", "The AMap script could not be loaded."));
      document.head.appendChild(script);
    } catch (error) {
      finish(error);
    }
  });
  return sdkPromise;
}

function coordinateFrom(lnglat) {
  return {
    latitude: typeof lnglat?.getLat === "function" ? lnglat.getLat() : lnglat?.lat,
    longitude: typeof lnglat?.getLng === "function" ? lnglat.getLng() : lnglat?.lng,
  };
}

function validCoordinate(value) {
  return value && Number.isFinite(value.latitude) && value.latitude >= -90 && value.latitude <= 90 && Number.isFinite(value.longitude) && value.longitude >= -180 && value.longitude <= 180;
}

function parseCamera(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  if (Object.keys(value).some((key) => !["latitude", "longitude", "zoom"].includes(key))) return null;
  const { latitude, longitude, zoom } = value;
  if (!validCoordinate({ latitude, longitude })) return null;
  if (!Number.isFinite(zoom) || zoom < 0 || zoom > 30) return null;
  return { latitude, longitude, zoom };
}

const MARKER_ANCHORS = new Set([
  "top-left", "top-center", "top-right", "middle-left", "center",
  "middle-right", "bottom-left", "bottom-center", "bottom-right",
]);

function validMarkerIcon(value) {
  return typeof value === "string" && value.length <= 400000 && /^data:image\/(png|jpeg|jpg);base64,[A-Za-z0-9+/=]+$/.test(value);
}

function parseMarkers(value) {
  if (!Array.isArray(value) || value.length > 10000) return null;
  const ids = new Set();
  const markers = [];
  for (const item of value) {
    if (!item || typeof item !== "object" || typeof item.id !== "string" || !item.id || ids.has(item.id) || !validCoordinate(item.position)) return null;
    if (item.title !== undefined && (typeof item.title !== "string" || item.title.length > 2048)) return null;
    if (item.snippet !== undefined && (typeof item.snippet !== "string" || item.snippet.length > 2048)) return null;
    if (item.anchor !== undefined && !MARKER_ANCHORS.has(item.anchor)) return null;
    if (item.icon !== undefined && !validMarkerIcon(item.icon)) return null;
    ids.add(item.id);
    markers.push(item);
  }
  return markers;
}

function validOptions(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  if (value.styleId !== undefined && (typeof value.styleId !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(value.styleId))) return false;
  if (value.mapType !== undefined && !["standard", "satellite", "night"].includes(value.mapType)) return false;
  for (const key of ["traffic", "buildings", "labels", "compass", "scale"]) {
    if (value[key] !== undefined && typeof value[key] !== "boolean") return false;
  }
  if (value.language !== undefined && !["zh-CN", "en"].includes(value.language)) return false;
  if (value.gestures !== undefined) {
    if (!value.gestures || typeof value.gestures !== "object" || Array.isArray(value.gestures)) return false;
    for (const key of ["pan", "zoom", "rotate"]) {
      if (value.gestures[key] !== undefined && typeof value.gestures[key] !== "boolean") return false;
    }
  }
  return true;
}

function validBounds(value) {
  if (!value || !validCoordinate(value.southWest) || !validCoordinate(value.northEast)) return false;
  if (value.southWest.latitude > value.northEast.latitude || value.southWest.longitude > value.northEast.longitude) return false;
  if (value.padding === undefined) return true;
  if (!value.padding || typeof value.padding !== "object" || Array.isArray(value.padding)) return false;
  return ["top", "right", "bottom", "left"].every((key) => value.padding[key] === undefined || (Number.isFinite(value.padding[key]) && value.padding[key] >= 0 && value.padding[key] <= 2000));
}

export function createHost(player) {
  player.registerComponent(COMPONENT, (context) => {
    const element = document.createElement("div");
    element.style.width = "100%";
    element.style.height = "100%";
    element.setAttribute("role", "application");
    element.setAttribute("aria-label", "AMap map");

    const props = Object.create(null);
    let map = null;
    let creating = false;
    let destroyed = false;
    let privacyErrorSent = false;
    let lastCamera = "";
    let trafficLayer = null;
    let compassControl = null;
    let scaleControl = null;
    let longPressTimer = null;
    let longPressCoordinate = null;
    let suppressClick = false;
    let infoWindow = null;
    const markerObjects = new Map();

    const emitError = (code, message) => context.emit("error", { code, message });
    const currentCamera = () => {
      const center = map.getCenter();
      return { latitude: center.lat, longitude: center.lng, zoom: map.getZoom() };
    };
    const emitCamera = (type) => {
      const camera = currentCamera();
      const serialized = JSON.stringify(camera);
      if (serialized === lastCamera) return;
      lastCamera = serialized;
      context.emit(type, { camera });
    };
    const applyCamera = (camera, force = false, animated = false) => {
      props.camera = camera;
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
      if (!map || !validOptions(options)) return;
      const AMap = window.AMap;
      if (typeof map.setMapStyle === "function") map.setMapStyle("amap://styles/" + (options.styleId || "normal"));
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
        if (compassControl) map.removeControl(compassControl);
        compassControl = options.compass && typeof AMap.ControlBar === "function" ? new AMap.ControlBar({ showZoomBar: false, showControlButton: true }) : null;
        if (compassControl) map.addControl(compassControl);
      }
      if (options.scale !== undefined) {
        if (scaleControl) map.removeControl(scaleControl);
        scaleControl = options.scale && typeof AMap.Scale === "function" ? new AMap.Scale() : null;
        if (scaleControl) map.addControl(scaleControl);
      }
      if (options.language) map.setLang(options.language === "en" ? "en" : "zh_cn");
    };
    const applyMarkers = (markers) => {
      if (!map || !Array.isArray(markers)) return;
      const AMap = window.AMap;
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
          if (validCoordinate(coordinate)) context.emit(type, { markerId: item.id, coordinate });
        };
        marker.on("click", () => {
          suppressClick = true;
          setTimeout(() => (suppressClick = false), 500);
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
      if (!map || !validBounds(bounds)) return;
      const AMap = window.AMap;
      const mapBounds = new AMap.Bounds(
        new AMap.LngLat(bounds.southWest.longitude, bounds.southWest.latitude),
        new AMap.LngLat(bounds.northEast.longitude, bounds.northEast.latitude),
      );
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
        context.emit("mapLongPress", { coordinate: longPressCoordinate });
        longPressCoordinate = null;
        longPressTimer = null;
        setTimeout(() => (suppressClick = false), 500);
      }, 600);
    };
    const cancelLongPress = () => {
      if (longPressTimer) clearTimeout(longPressTimer);
      longPressTimer = null;
      longPressCoordinate = null;
    };

    const maybeCreate = async () => {
      if (map || creating || destroyed) return;
      const camera = parseCamera(props.camera);
      if (!camera || props.privacyAccepted === undefined || (!props.jsKey && !props.jsScriptUrl)) return;
      if (!props.privacyAccepted) {
        if (!privacyErrorSent) {
          privacyErrorSent = true;
          emitError("ERR_PRIVACY_REQUIRED", "Privacy consent is required before loading AMap.");
        }
        return;
      }
      privacyErrorSent = false;
      creating = true;
      try {
        const AMap = await loadSdk(props);
        if (destroyed) return;
        map = new AMap.Map(element, {
          center: [camera.longitude, camera.latitude],
          zoom: camera.zoom,
          resizeEnable: true,
        });
        map.on("complete", () => context.emit("load", { camera: currentCamera() }));
        map.on("moveend", () => {
          cancelLongPress();
          emitCamera("cameraChange");
        });
        map.on("zoomend", () => emitCamera("cameraChange"));
        map.on("mousedown", beginLongPress);
        map.on("touchstart", beginLongPress);
        map.on("mouseup", cancelLongPress);
        map.on("touchend", cancelLongPress);
        map.on("dragstart", cancelLongPress);
        map.on("click", (event) => {
          if (suppressClick) {
            suppressClick = false;
            return;
          }
          const coordinate = coordinateFrom(event.lnglat);
          if (!validCoordinate(coordinate)) {
            emitError("ERR_INVALID_EVENT", "The map click event has an invalid coordinate.");
            return;
          }
          context.emit("mapPress", { coordinate });
        });
        map.on("hotspotclick", (event) => {
          const coordinate = coordinateFrom(event.lnglat);
          const id = typeof event.id === "string" || typeof event.id === "number" ? String(event.id) : "";
          if (!validCoordinate(coordinate) || typeof event.name !== "string") {
            emitError("ERR_INVALID_EVENT", "The POI event has an invalid payload.");
            return;
          }
          context.emit("poiPress", { poi: { id, name: event.name, coordinate } });
        });
        applyOptions(props.options);
        applyMarkers(props.markers || []);
        applyCamera(camera, true);
      } catch (error) {
        if (!destroyed) emitError(error.code || "ERR_AMAP_LOAD", error.message || String(error));
      } finally {
        creating = false;
      }
    };

    return {
      element,
      setProp(name, value) {
        if (name === "camera") {
          const camera = parseCamera(value);
          if (!camera) {
            emitError("ERR_INVALID_CAMERA", "The camera is invalid.");
            return;
          }
          props.camera = camera;
          if (map) {
            applyCamera(camera);
            return;
          }
        } else {
          props[name] = value;
          if (name === "options" || name === "markers") {
            if (!map) return maybeCreate();
            if (name === "options") {
              if (!validOptions(value)) {
                emitError("ERR_INVALID_OPTIONS", "The map options are invalid.");
              } else {
                applyOptions(value);
              }
            } else {
              const markers = parseMarkers(value);
              if (!markers) emitError("ERR_INVALID_MARKERS", "The markers are invalid.");
              else applyMarkers(markers);
            }
            return;
          }
          if (name === "privacyAccepted" && value === false && map) {
            emitError("ERR_PRIVACY_REQUIRED", "Privacy consent was revoked; the map was destroyed. Remount it after consent.");
            destroyed = true;
            try {
              map.destroy();
            } finally {
              map = null;
              element.remove();
            }
            return;
          }
        }
        maybeCreate();
      },
      command(name, args) {
        if (name === "setCamera") {
          const camera = parseCamera(args && args.camera);
          if (!camera) {
            emitError("ERR_INVALID_CAMERA", "The camera is invalid.");
            return;
          }
          applyCamera(camera, true, args.animated === true);
        } else if (name === "recenter") {
          const camera = parseCamera(props.camera);
          if (camera) applyCamera(camera, true);
        } else if (name === "fitBounds") {
          if (!validBounds(args)) {
            emitError("ERR_INVALID_BOUNDS", "The bounds are invalid.");
            return;
          }
          applyBounds(args);
        }
        // The browser page owns its own lifecycle; resume/pause are intentional no-ops.
      },
      destroy() {
        destroyed = true;
        if (map) map.destroy();
        map = null;
        element.remove();
      },
    };
  });

  return {
    call(name) {
      throw new Error(`no host function ${name}`);
    },
  };
}
