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
    const applyCamera = (camera, force = false) => {
      props.camera = camera;
      if (!map) return;
      const current = currentCamera();
      if (!force && Math.abs(current.latitude - camera.latitude) < 1e-7 && Math.abs(current.longitude - camera.longitude) < 1e-7 && Math.abs(current.zoom - camera.zoom) < 1e-3) return;
      map.setCenter([camera.longitude, camera.latitude]);
      map.setZoom(camera.zoom);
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
        map.on("moveend", () => emitCamera("cameraChange"));
        map.on("zoomend", () => emitCamera("cameraChange"));
        map.on("click", (event) => {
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
        if (name === "setCamera" || name === "recenter") {
          const camera = parseCamera(name === "setCamera" ? args : props.camera);
          if (!camera) {
            emitError("ERR_INVALID_CAMERA", "The camera is invalid.");
            return;
          }
          applyCamera(camera, true);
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
