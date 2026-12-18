import { mount, platform, signal, Text, View } from "nsh";
import {
  MapView,
  type MapCamera,
  type MapMarker,
  type MapOptions,
  type MapViewRef,
} from "nshm-amap-native";
import { amapConfig } from "./config";
import { Button } from "./ui/Button";
import { Consent } from "./ui/Consent";

const INITIAL_CAMERA: MapCamera = { latitude: 39.90923, longitude: 116.397428, zoom: 12 };
const MAP_OPTIONS: MapOptions = {
  mapType: "standard",
  traffic: false,
  buildings: true,
  labels: true,
  compass: true,
  scale: true,
  gestures: { pan: true, zoom: true, rotate: true },
};
const INITIAL_MARKERS: MapMarker[] = [
  {
    id: "tiananmen",
    position: { latitude: 39.9087, longitude: 116.3975 },
    title: "天安门",
    snippet: "长按地图或拖动我",
    icon: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAAAZklEQVR42u2XwQ0AEBAEtaUB/VehjdOAkOPOrmQn8Z55sUoRv2EbYOK0ELskXN5rW56wCK94F/JUfh0RIZ9FPJcfRUADMuSuCAUoQAHwAN2EFI8RxXMMHyQUk4xilFLMcpqPichiALylVsvUriMBAAAAAElFTkSuQmCC",
    anchor: "bottom-center",
    draggable: true,
  },
];

function App() {
  const accepted = signal(false);
  const camera = signal<MapCamera>(INITIAL_CAMERA);
  const markers = signal<MapMarker[]>(INITIAL_MARKERS);
  const status = signal("尚未加载地图");
  const apiKey = platform.select({
    ios: amapConfig.iosApiKey,
    android: amapConfig.androidApiKey,
    default: "",
  }) ?? "";
  let map: MapViewRef | undefined;
  const accept = () => {
    status.set("正在加载地图…");
    accepted.set(true);
  };
  const dragMarker = (markerId: string, coordinate: MapMarker["position"]) => {
    markers.update((items) =>
      items.map((marker) => (marker.id === markerId ? { ...marker, position: coordinate } : marker)),
    );
  };

  return (
    <View class="flex-1 bg-background pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)]">
      <If when={accepted()} else={<Consent onAccept={accept} />}>
        <View class="flex-1">
          <View class="gap-2 p-4">
            <Text role="header" class="text-xl font-semibold text-foreground">高德地图</Text>
            <Text testID="map-status" class="text-sm text-muted-foreground">{status()}</Text>
          </View>
          <MapView
            ref={(node) => (map = node)}
            camera={camera()}
            privacyAccepted={accepted()}
            options={MAP_OPTIONS}
            markers={markers()}
            apiKey={apiKey}
            jsKey={amapConfig.jsKey}
            jsSecurityCode={amapConfig.jsSecurityCode}
            jsScriptUrl={amapConfig.jsScriptUrl}
            jsBaseUrl={amapConfig.jsBaseUrl}
            onLoad={() => status.set("地图已加载")}
            onCameraChange={({ camera: next }) => camera.set(next)}
            onMapPress={({ coordinate }) =>
              status.set(`地图点击：${coordinate.latitude.toFixed(5)}, ${coordinate.longitude.toFixed(5)}`)
            }
            onMapLongPress={({ coordinate }) =>
              status.set(`地图长按：${coordinate.latitude.toFixed(5)}, ${coordinate.longitude.toFixed(5)}`)
            }
            onPoiPress={({ poi }) => status.set(`POI：${poi.name}（${poi.id}）`)}
            onMarkerPress={({ markerId }) => status.set(`标记点击：${markerId}`)}
            onMarkerDragStart={({ markerId }) => status.set(`开始拖动：${markerId}`)}
            onMarkerDragEnd={({ markerId, coordinate }) => {
              dragMarker(markerId, coordinate);
              status.set(`标记移动：${markerId}`);
            }}
            onError={(error) => status.set(`${error.code}：${error.message}`)}
            accessibilityLabel="高德地图"
          />
          <View class="flex-row gap-3 p-4">
            <Button
              label="回到北京"
              variant="secondary"
              onPress={() => map?.setCamera({ camera: INITIAL_CAMERA, animated: true })}
            />
            <Button
              label="全览标记"
              variant="secondary"
              onPress={() =>
                map?.fitBounds({
                  southWest: { latitude: 39.89, longitude: 116.37 },
                  northEast: { latitude: 39.93, longitude: 116.43 },
                  padding: { top: 80, right: 40, bottom: 120, left: 40 },
                })
              }
            />
          </View>
        </View>
      </If>
    </View>
  );
}

mount(App);
