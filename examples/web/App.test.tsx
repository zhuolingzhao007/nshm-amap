import { expect, open, test } from "nsh/test";
import { buildJsPage, parseCamera, parseJsMessage, parseMapOptions, parseMarkers } from "../../src/js-page";

const camera = { latitude: 39.90923, longitude: 116.397428, zoom: 12 };

test("does not show the map before privacy consent", async () => {
  const app = await open("./App.tsx");
  expect(app.texts()).toContain("同意并显示地图");
  expect(app.texts()).not.toContain("正在加载地图…");
  await app.press("同意并显示地图");
  await app.waitFor("id:map-status");
  expect(app.texts().some((text) => text.length > 0)).toBe(true);
});

test("validates messages from the JS map", () => {
  expect(parseJsMessage(JSON.stringify({ type: "cameraChange", camera }))).toEqual({ type: "cameraChange", camera });
  const coordinate = { latitude: camera.latitude, longitude: camera.longitude };
  expect(parseJsMessage(JSON.stringify({ type: "mapPress", coordinate }))).toEqual({ type: "mapPress", coordinate });
  const poi = { id: "poi-1", name: "天安门", coordinate };
  expect(parseJsMessage(JSON.stringify({ type: "poiPress", poi }))).toEqual({ type: "poiPress", poi });
  expect(parseJsMessage(JSON.stringify({ type: "mapLongPress", coordinate }))).toEqual({ type: "mapLongPress", coordinate });
  expect(parseJsMessage(JSON.stringify({ type: "markerPress", markerId: "m1", coordinate }))).toEqual({
    type: "markerPress",
    markerId: "m1",
    coordinate,
  });
  expect(parseJsMessage(JSON.stringify({ type: "markerDragEnd", markerId: "m1", coordinate }))).toEqual({
    type: "markerDragEnd",
    markerId: "m1",
    coordinate,
  });
  expect(parseJsMessage(JSON.stringify({ type: "mapPress", coordinate: { ...coordinate, latitude: 91 } }))).toBeNull();
  expect(parseJsMessage(JSON.stringify({ type: "load", camera: { ...camera, extra: true } }))).toBeNull();
  expect(parseJsMessage("not json")).toBeNull();
  expect(parseCamera({ ...camera, latitude: 91 })).toBeNull();
  expect(parseMapOptions({ styleId: "abc123" })).toEqual({ styleId: "abc123" });
  expect(parseMapOptions({ styleId: "not valid!" })).toBeNull();
  expect(parseMarkers([{ id: "m1", position: coordinate, snippet: "说明", anchor: "bottom-center" }])).toHaveLength(1);
  expect(parseMarkers([{ id: "m1", position: coordinate, anchor: "middle" }])).toBeNull();
  expect(parseMarkers([{ id: "m1", position: coordinate, icon: "https://example.com/pin.png" }])).toBeNull();
});

test("escapes configuration before placing it in inline HTML", () => {
  const html = buildJsPage({
    camera,
    privacyAccepted: true,
    jsKey: "test",
    jsSecurityCode: "</script><script>globalThis.injected=true</script>",
  });
  expect(html).not.toContain("</script><script>globalThis.injected=true</script>");
  expect(html).toContain("\\u003c/script\\u003e");
});
