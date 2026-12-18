import assert from "node:assert/strict";
import test from "node:test";
import { createHost } from "./host.js";

class MockMap {
  static created = 0;
  static destroyed = 0;
  static last = null;

  constructor(_element, options) {
    this.center = options.center;
    this.zoom = options.zoom;
    this.handlers = Object.create(null);
    MockMap.created += 1;
    MockMap.last = this;
  }

  on(name, handler) {
    this.handlers[name] = handler;
  }
  getCenter() {
    return { lat: this.center[1], lng: this.center[0] };
  }
  getZoom() {
    return this.zoom;
  }
  setCenter(center) {
    this.center = center;
  }
  setZoom(zoom) {
    this.zoom = zoom;
  }
  setMapType(value) { this.mapType = value; }
  setMapStyle(value) { this.style = value; }
  setFeatures(value) { this.features = value; }
  setStatus(value) { this.status = value; }
  setLang(value) { this.language = value; }
  add(value) { this.added = value; }
  remove(value) { this.removed = value; }
  addControl(value) { this.control = value; }
  removeControl() { this.control = null; }
  setBounds(value) { this.bounds = value; }
  setFitView(value, immediate, avoid) { this.fitView = { value, immediate, avoid }; }
  destroy() {
    MockMap.destroyed += 1;
  }
}

class MockMarker {
  static last = null;
  constructor(options) {
    this.options = options;
    this.handlers = Object.create(null);
    MockMarker.last = this;
  }
  on(name, handler) { this.handlers[name] = handler; }
  getPosition() { return { lng: this.options.position[0], lat: this.options.position[1] }; }
}

function setup() {
  MockMap.created = 0;
  MockMap.destroyed = 0;
  MockMap.last = null;
  MockMarker.last = null;
  globalThis.window = {
    AMap: {
      Map: MockMap,
      Marker: MockMarker,
      MAP_TYPE_NORMAL: 1,
      MAP_TYPE_SATELLITE: 2,
      MAP_TYPE_NIGHT: 3,
      Bounds: class { constructor(sw, ne) { this.sw = sw; this.ne = ne; } },
      LngLat: class { constructor(lng, lat) { this.lng = lng; this.lat = lat; } },
      TileLayer: { Traffic: class {} },
      Rectangle: class { constructor(options) { this.options = options; } },
      Pixel: class { constructor(x, y) { this.x = x; this.y = y; } },
    },
  };
  globalThis.document = {
    createElement() {
      return {
        style: {},
        removed: false,
        setAttribute() {},
        remove() {
          this.removed = true;
        },
      };
    },
  };
  let factory;
  const player = {
    registerComponent(_name, value) {
      factory = value;
    },
  };
  createHost(player);
  const events = [];
  const component = factory({ emit: (name, payload) => events.push({ name, payload }) });
  return { component, events };
}

const flush = () => new Promise((resolve) => setImmediate(resolve));
const camera = { latitude: 39.90923, longitude: 116.397428, zoom: 12 };

test("creates only after consent and destroys the map when consent is revoked", async () => {
  const { component, events } = setup();
  component.setProp("camera", camera);
  component.setProp("jsKey", "test");
  await flush();
  assert.equal(MockMap.created, 0);

  component.setProp("privacyAccepted", true);
  await flush();
  assert.equal(MockMap.created, 1);

  component.setProp("privacyAccepted", false);
  await flush();
  assert.equal(MockMap.destroyed, 1);
  assert.equal(component.element.removed, true);
  assert.ok(events.some((event) => event.name === "error" && event.payload.code === "ERR_PRIVACY_REQUIRED"));
});

test("an initial refusal does not prevent a later consent", async () => {
  const { component, events } = setup();
  component.setProp("camera", camera);
  component.setProp("jsKey", "test");
  component.setProp("privacyAccepted", false);
  await flush();
  assert.equal(MockMap.created, 0);
  assert.ok(events.some((event) => event.payload.code === "ERR_PRIVACY_REQUIRED"));

  component.setProp("privacyAccepted", true);
  await flush();
  assert.equal(MockMap.created, 1);
});

test("forwards map and POI events and rejects invalid event coordinates", async () => {
  const { component, events } = setup();
  component.setProp("camera", camera);
  component.setProp("jsKey", "test");
  component.setProp("privacyAccepted", true);
  await flush();
  const map = MockMap.last;
  const coordinate = { latitude: camera.latitude, longitude: camera.longitude };

  map.handlers.click({ lnglat: { lat: camera.latitude, lng: camera.longitude } });
  map.handlers.hotspotclick({
    id: "poi-1",
    name: "天安门",
    lnglat: { getLat: () => camera.latitude, getLng: () => camera.longitude },
  });
  assert.ok(events.some((event) => event.name === "mapPress" && event.payload.coordinate.latitude === coordinate.latitude));
  assert.ok(events.some((event) => event.name === "poiPress" && event.payload.poi.id === "poi-1" && event.payload.poi.coordinate.longitude === coordinate.longitude));

  map.handlers.click({ lnglat: { lat: 91, lng: camera.longitude } });
  assert.ok(events.some((event) => event.name === "error" && event.payload.code === "ERR_INVALID_EVENT"));
});

test("applies options and markers, forwards marker events, and fits bounds", async () => {
  const { component, events } = setup();
  component.setProp("camera", camera);
  component.setProp("jsKey", "test");
  component.setProp("privacyAccepted", true);
  await flush();
  const map = MockMap.last;
  component.setProp("options", { styleId: "abc123", mapType: "night", labels: false, gestures: { pan: false } });
  component.setProp("markers", [{
    id: "m1",
    position: camera,
    title: "天安门",
    snippet: "标记说明",
    anchor: "top-left",
    icon: "data:image/png;base64,iVBORw0KGgo=",
    draggable: true,
  }]);
  await flush();
  assert.equal(map.style, "amap://styles/abc123");
  assert.equal(map.mapType, 3);
  assert.equal(map.status.dragEnable, false);
  assert.equal(MockMarker.last.options.draggable, true);
  assert.equal(MockMarker.last.options.anchor, "top-left");
  assert.equal(MockMarker.last.options.icon, "data:image/png;base64,iVBORw0KGgo=");

  MockMarker.last.handlers.click();
  assert.ok(events.some((event) => event.name === "markerPress" && event.payload.markerId === "m1"));
  component.command("fitBounds", {
    southWest: { latitude: 39.8, longitude: 116.2 },
    northEast: { latitude: 40.0, longitude: 116.6 },
    padding: { top: 80, right: 40, bottom: 120, left: 40 },
  });
  assert.ok(map.fitView);
  assert.deepEqual(map.fitView.avoid, [80, 40, 120, 40]);
});

test("rejects an invalid camera without creating a map", async () => {
  const { component, events } = setup();
  component.setProp("camera", { ...camera, latitude: 91 });
  component.setProp("jsKey", "test");
  component.setProp("privacyAccepted", true);
  await flush();
  assert.equal(MockMap.created, 0);
  assert.ok(events.some((event) => event.payload.code === "ERR_INVALID_CAMERA"));
});
