use std::rc::Rc;

use nsh::{
    ComponentContext, Components, NativeComponent,
    jni::{
        JNIEnv,
        errors::Result as JniResult,
        objects::{GlobalRef, JByteArray, JObject, JString, JValue},
    },
    proxy::{self, Proxy},
};
use nsh_core::JsonValue;
use serde_json::json;

use crate::{
    NATIVE_COMPONENT,
    camera::{Camera, Coordinate, MapBounds, MapMarker, MapOptions, parse_bounds, parse_camera, parse_markers, parse_options, parse_set_camera, same_camera},
};

const MAP_VIEW: &str = "com/amap/api/maps/MapView";
const LAT_LNG: &str = "com/amap/api/maps/model/LatLng";
const CAMERA_LISTENER: &str = "com.amap.api.maps.AMap$OnCameraChangeListener";
const LOADED_LISTENER: &str = "com.amap.api.maps.AMap$OnMapLoadedListener";
const MAP_CLICK_LISTENER: &str = "com.amap.api.maps.AMap$OnMapClickListener";
const MAP_LONG_CLICK_LISTENER: &str = "com.amap.api.maps.AMap$OnMapLongClickListener";
const POI_CLICK_LISTENER: &str = "com.amap.api.maps.AMap$OnPOIClickListener";
const MARKER_CLICK_LISTENER: &str = "com.amap.api.maps.AMap$OnMarkerClickListener";
const MARKER_DRAG_LISTENER: &str = "com.amap.api.maps.AMap$OnMarkerDragListener";

struct AndroidMapComponent {
    context: ComponentContext,
    container: GlobalRef,
    map_view: Option<GlobalRef>,
    amap: Option<GlobalRef>,
    camera_listener: Option<Proxy>,
    loaded_listener: Option<Proxy>,
    map_click_listener: Option<Proxy>,
    map_long_click_listener: Option<Proxy>,
    poi_click_listener: Option<Proxy>,
    marker_click_listener: Option<Proxy>,
    marker_drag_listener: Option<Proxy>,
    camera: Option<Camera>,
    options: Option<MapOptions>,
    markers: Vec<MapMarker>,
    privacy: Option<bool>,
    privacy_error_sent: bool,
    api_key: Option<String>,
    key_error_sent: bool,
    resumed: bool,
    destroyed: bool,
}

impl AndroidMapComponent {
    fn new(context: ComponentContext) -> Self {
        let container = context
            .with_env(|env| {
                let container = env.new_object(
                    "android/widget/FrameLayout",
                    "(Landroid/content/Context;)V",
                    &[JValue::Object(context.android_context().as_obj())],
                )?;
                env.new_global_ref(container)
            })
            .unwrap_or_else(|error| panic!("create the AMap container: {error}"));
        Self {
            context,
            container,
            map_view: None,
            amap: None,
            camera_listener: None,
            loaded_listener: None,
            map_click_listener: None,
            map_long_click_listener: None,
            poi_click_listener: None,
            marker_click_listener: None,
            marker_drag_listener: None,
            camera: None,
            options: None,
            markers: Vec::new(),
            privacy: None,
            privacy_error_sent: false,
            api_key: None,
            key_error_sent: false,
            resumed: false,
            destroyed: false,
        }
    }

    fn emit_error(&self, code: &str, message: &str) {
        self.context.emit("error", json!({"code": code, "message": message}));
    }

    fn maybe_create(&mut self, env: &mut JNIEnv<'_>) -> JniResult<()> {
        if self.destroyed {
            return Ok(());
        }
        if self.map_view.is_some() {
            self.apply_options(env)?;
            self.apply_markers(env)?;
            return self.apply_camera(env, false);
        }
        if self.privacy != Some(true) {
            if self.privacy == Some(false) && !self.privacy_error_sent {
                self.privacy_error_sent = true;
                self.emit_error(
                    "ERR_PRIVACY_REQUIRED",
                    "Privacy consent is required before creating the AMap map.",
                );
            }
            return Ok(());
        }
        if self.camera.is_none() || self.api_key.is_none() {
            return Ok(());
        }
        let key = self.api_key.clone().unwrap_or_default();
        if key.is_empty() {
            if !self.key_error_sent {
                self.key_error_sent = true;
                self.emit_error("ERR_AMAP_KEY", "An Android AMap API key is required before creating the map.");
            }
            return Ok(());
        }
        self.privacy_error_sent = false;
        self.key_error_sent = false;
        self.create_map(env, &key)
    }

    fn create_map(&mut self, env: &mut JNIEnv<'_>, key: &str) -> JniResult<()> {
        let key = env.new_string(key)?;
        env.call_static_method(
            "com/amap/api/maps/MapsInitializer",
            "setApiKey",
            "(Ljava/lang/String;)V",
            &[JValue::Object(&key)],
        )?;
        let app_context = env
            .call_method(
                self.context.android_context().as_obj(),
                "getApplicationContext",
                "()Landroid/content/Context;",
                &[],
            )?
            .l()?;
        env.call_static_method(
            "com/amap/api/maps/MapsInitializer",
            "updatePrivacyShow",
            "(Landroid/content/Context;ZZ)V",
            &[
                JValue::Object(&app_context),
                JValue::Bool(true.into()),
                JValue::Bool(true.into()),
            ],
        )?;
        env.call_static_method(
            "com/amap/api/maps/MapsInitializer",
            "updatePrivacyAgree",
            "(Landroid/content/Context;Z)V",
            &[JValue::Object(&app_context), JValue::Bool(true.into())],
        )?;

        let map_view = env.new_object(
            MAP_VIEW,
            "(Landroid/content/Context;)V",
            &[JValue::Object(self.context.android_context().as_obj())],
        )?;
        env.call_method(
            &map_view,
            "onCreate",
            "(Landroid/os/Bundle;)V",
            &[JValue::Object(&JObject::null())],
        )?;
        env.call_method(
            self.container.as_obj(),
            "addView",
            "(Landroid/view/View;)V",
            &[JValue::Object(&map_view)],
        )?;
        let amap = env
            .call_method(&map_view, "getMap", "()Lcom/amap/api/maps/AMap;", &[])?
            .l()?;
        self.map_view = Some(env.new_global_ref(map_view)?);
        self.amap = Some(env.new_global_ref(amap)?);
        self.install_listeners(env)?;
        self.install_interaction_listeners(env)?;
        self.apply_options(env)?;
        self.apply_markers(env)?;
        self.apply_camera(env, true)?;
        self.set_resumed(env, true)
    }

    fn install_listeners(&mut self, env: &mut JNIEnv<'_>) -> JniResult<()> {
        let amap = self.amap.clone().expect("AMap was just created");
        let context = self.context.clone();
        let camera_listener = proxy::implement(env, &[CAMERA_LISTENER], move |env, method, args| {
            if method == "onCameraChangeFinish" {
                let position = env.get_object_array_element(args, 0)?;
                let camera = camera_from_position(env, &position)?;
                context.emit("cameraChange", json!({"camera": camera}));
            }
            Ok(None)
        })?;
        env.call_method(
            amap.as_obj(),
            "setOnCameraChangeListener",
            "(Lcom/amap/api/maps/AMap$OnCameraChangeListener;)V",
            &[JValue::Object(camera_listener.as_obj())],
        )?;
        self.camera_listener = Some(camera_listener);

        let context = self.context.clone();
        let loaded_listener = proxy::implement(env, &[LOADED_LISTENER], move |env, method, _| {
            if method == "onMapLoaded" {
                let camera = current_camera(env, amap.as_obj())?;
                context.emit("load", json!({"camera": camera}));
            }
            Ok(None)
        })?;
        let amap = self.amap.clone().expect("AMap was just created");
        env.call_method(
            amap.as_obj(),
            "setOnMapLoadedListener",
            "(Lcom/amap/api/maps/AMap$OnMapLoadedListener;)V",
            &[JValue::Object(loaded_listener.as_obj())],
        )?;
        self.loaded_listener = Some(loaded_listener);

        let context = self.context.clone();
        let map_click_listener = proxy::implement(env, &[MAP_CLICK_LISTENER], move |env, method, args| {
            if method == "onMapClick" {
                let point = env.get_object_array_element(args, 0)?;
                let coordinate = coordinate_from_lat_lng(env, &point)?;
                context.emit("mapPress", json!({"coordinate": coordinate}));
            }
            Ok(None)
        })?;
        env.call_method(
            amap.as_obj(),
            "setOnMapClickListener",
            "(Lcom/amap/api/maps/AMap$OnMapClickListener;)V",
            &[JValue::Object(map_click_listener.as_obj())],
        )?;
        self.map_click_listener = Some(map_click_listener);

        let context = self.context.clone();
        let poi_click_listener = proxy::implement(env, &[POI_CLICK_LISTENER], move |env, method, args| {
            if method == "onPOIClick" {
                let poi = env.get_object_array_element(args, 0)?;
                let id = string_from_method(env, &poi, "getPoiId")?;
                let name = string_from_method(env, &poi, "getName")?;
                let point = env
                    .call_method(&poi, "getCoordinate", "()Lcom/amap/api/maps/model/LatLng;", &[])?
                    .l()?;
                let coordinate = coordinate_from_lat_lng(env, &point)?;
                context.emit("poiPress", json!({"poi": {"id": id, "name": name, "coordinate": coordinate}}));
            }
            Ok(None)
        })?;
        env.call_method(
            amap.as_obj(),
            "setOnPOIClickListener",
            "(Lcom/amap/api/maps/AMap$OnPOIClickListener;)V",
            &[JValue::Object(poi_click_listener.as_obj())],
        )?;
        self.poi_click_listener = Some(poi_click_listener);
        Ok(())
    }

    fn install_interaction_listeners(&mut self, env: &mut JNIEnv<'_>) -> JniResult<()> {
        let Some(amap) = self.amap.clone() else {
            return Ok(());
        };
        let context = self.context.clone();
        let long_click = proxy::implement(env, &[MAP_LONG_CLICK_LISTENER], move |env, method, args| {
            if method == "onMapLongClick" {
                let point = env.get_object_array_element(args, 0)?;
                let coordinate = coordinate_from_lat_lng(env, &point)?;
                context.emit("mapLongPress", json!({"coordinate": coordinate}));
            }
            Ok(None)
        })?;
        env.call_method(
            amap.as_obj(),
            "setOnMapLongClickListener",
            "(Lcom/amap/api/maps/AMap$OnMapLongClickListener;)V",
            &[JValue::Object(long_click.as_obj())],
        )?;
        self.map_long_click_listener = Some(long_click);

        let context = self.context.clone();
        let marker_click = proxy::implement(env, &[MARKER_CLICK_LISTENER], move |env, method, args| {
            if method == "onMarkerClick" {
                let marker = env.get_object_array_element(args, 0)?;
                let (marker_id, coordinate) = marker_id_and_coordinate(env, &marker)?;
                context.emit("markerPress", json!({"markerId": marker_id, "coordinate": coordinate}));
                let value = env.new_object("java/lang/Boolean", "(Z)V", &[JValue::Bool(true.into())])?;
                return Ok(Some(env.new_global_ref(value)?));
            }
            Ok(None)
        })?;
        env.call_method(
            amap.as_obj(),
            "setOnMarkerClickListener",
            "(Lcom/amap/api/maps/AMap$OnMarkerClickListener;)V",
            &[JValue::Object(marker_click.as_obj())],
        )?;
        self.marker_click_listener = Some(marker_click);

        let context = self.context.clone();
        let marker_drag = proxy::implement(env, &[MARKER_DRAG_LISTENER], move |env, method, args| {
            if method == "onMarkerDragStart" || method == "onMarkerDragEnd" {
                let marker = env.get_object_array_element(args, 0)?;
                let (marker_id, coordinate) = marker_id_and_coordinate(env, &marker)?;
                let event = if method == "onMarkerDragStart" { "markerDragStart" } else { "markerDragEnd" };
                context.emit(event, json!({"markerId": marker_id, "coordinate": coordinate}));
            }
            Ok(None)
        })?;
        env.call_method(
            amap.as_obj(),
            "setOnMarkerDragListener",
            "(Lcom/amap/api/maps/AMap$OnMarkerDragListener;)V",
            &[JValue::Object(marker_drag.as_obj())],
        )?;
        self.marker_drag_listener = Some(marker_drag);
        Ok(())
    }

    fn apply_camera(&mut self, env: &mut JNIEnv<'_>, force: bool) -> JniResult<()> {
        let Some(camera) = self.camera else {
            return Ok(());
        };
        if let (Some(amap), false) = (self.amap.clone(), force) {
            if same_camera(current_camera(env, amap.as_obj())?, camera) {
                return Ok(());
            }
        }
        self.apply_camera_value(env, camera, false)
    }

    fn apply_camera_value(
        &mut self,
        env: &mut JNIEnv<'_>,
        camera: Camera,
        animated: bool,
    ) -> JniResult<()> {
        let Some(amap) = self.amap.clone() else {
            return Ok(());
        };
        let center = env.new_object(
            LAT_LNG,
            "(DD)V",
            &[JValue::Double(camera.latitude), JValue::Double(camera.longitude)],
        )?;
        let update = env
            .call_static_method(
                "com/amap/api/maps/CameraUpdateFactory",
                "newLatLngZoom",
                "(Lcom/amap/api/maps/model/LatLng;F)Lcom/amap/api/maps/CameraUpdate;",
                &[JValue::Object(&center), JValue::Float(camera.zoom as f32)],
            )?
            .l()?;
        let method = if animated { "animateCamera" } else { "moveCamera" };
        env.call_method(
            amap.as_obj(),
            method,
            "(Lcom/amap/api/maps/CameraUpdate;)V",
            &[JValue::Object(&update)],
        )?;
        Ok(())
    }

    fn fit_bounds(&mut self, env: &mut JNIEnv<'_>, bounds: MapBounds) -> JniResult<()> {
        let Some(amap) = self.amap.clone() else {
            return Ok(());
        };
        let south_west = env.new_object(
            LAT_LNG,
            "(DD)V",
            &[JValue::Double(bounds.south_west.latitude), JValue::Double(bounds.south_west.longitude)],
        )?;
        let north_east = env.new_object(
            LAT_LNG,
            "(DD)V",
            &[JValue::Double(bounds.north_east.latitude), JValue::Double(bounds.north_east.longitude)],
        )?;
        let java_bounds = env.new_object(
            "com/amap/api/maps/model/LatLngBounds",
            "(Lcom/amap/api/maps/model/LatLng;Lcom/amap/api/maps/model/LatLng;)V",
            &[JValue::Object(&south_west), JValue::Object(&north_east)],
        )?;
        let (left, top, right, bottom) = self.padding_px(env, bounds)?;
        let update = env
            .call_static_method(
                "com/amap/api/maps/CameraUpdateFactory",
                "newLatLngBoundsRect",
                "(Lcom/amap/api/maps/model/LatLngBounds;IIII)Lcom/amap/api/maps/CameraUpdate;",
                &[
                    JValue::Object(&java_bounds),
                    JValue::Int(left),
                    JValue::Int(top),
                    JValue::Int(right),
                    JValue::Int(bottom),
                ],
            )?
            .l()?;
        env.call_method(
            amap.as_obj(),
            "animateCamera",
            "(Lcom/amap/api/maps/CameraUpdate;)V",
            &[JValue::Object(&update)],
        )?;
        Ok(())
    }

    fn apply_options(&mut self, env: &mut JNIEnv<'_>) -> JniResult<()> {
        let (Some(amap), Some(options)) = (self.amap.clone(), self.options.as_ref()) else {
            return Ok(());
        };
        if let Some(style_id) = options.style_id.as_deref() {
            let style_id = env.new_string(style_id)?;
            env.call_method(amap.as_obj(), "setCustomMapStyleID", "(Ljava/lang/String;)V", &[JValue::Object(&style_id)])?;
            env.call_method(amap.as_obj(), "setMapCustomEnable", "(Z)V", &[JValue::Bool(true.into())])?;
        } else {
            env.call_method(amap.as_obj(), "setMapCustomEnable", "(Z)V", &[JValue::Bool(false.into())])?;
        }
        if let Some(map_type) = options.map_type.as_deref() {
            let field = match map_type {
                "satellite" => "MAP_TYPE_SATELLITE",
                "night" => "MAP_TYPE_NIGHT",
                _ => "MAP_TYPE_NORMAL",
            };
            let value = env.get_static_field("com/amap/api/maps/AMap", field, "I")?.i()?;
            env.call_method(amap.as_obj(), "setMapType", "(I)V", &[JValue::Int(value)])?;
        }
        if let Some(value) = options.traffic {
            env.call_method(amap.as_obj(), "setTrafficEnabled", "(Z)V", &[JValue::Bool(value.into())])?;
        }
        if let Some(value) = options.buildings {
            env.call_method(amap.as_obj(), "showBuildings", "(Z)V", &[JValue::Bool(value.into())])?;
        }
        if let Some(value) = options.labels {
            env.call_method(amap.as_obj(), "showMapText", "(Z)V", &[JValue::Bool(value.into())])?;
        }
        let ui = env.call_method(amap.as_obj(), "getUiSettings", "()Lcom/amap/api/maps/UiSettings;", &[])?.l()?;
        if let Some(value) = options.compass {
            env.call_method(&ui, "setCompassEnabled", "(Z)V", &[JValue::Bool(value.into())])?;
        }
        if let Some(value) = options.scale {
            env.call_method(&ui, "setScaleControlsEnabled", "(Z)V", &[JValue::Bool(value.into())])?;
        }
        if let Some(gestures) = &options.gestures {
            for (field, value) in [
                ("setScrollGesturesEnabled", gestures.pan),
                ("setZoomGesturesEnabled", gestures.zoom),
                ("setRotateGesturesEnabled", gestures.rotate),
                ("setTiltGesturesEnabled", gestures.rotate),
            ] {
                if let Some(value) = value {
                    env.call_method(&ui, field, "(Z)V", &[JValue::Bool(value.into())])?;
                }
            }
        }
        if let Some(language) = options.language.as_deref() {
            let language = env.new_string(if language == "en" { "en" } else { "zh_cn" })?;
            env.call_method(amap.as_obj(), "setMapLanguage", "(Ljava/lang/String;)V", &[JValue::Object(&language)])?;
        }
        Ok(())
    }

    fn apply_markers(&mut self, env: &mut JNIEnv<'_>) -> JniResult<()> {
        let Some(amap) = self.amap.clone() else {
            return Ok(());
        };
        env.call_method(amap.as_obj(), "clear", "()V", &[])?;
        for marker in &self.markers {
            let position = env.new_object(
                LAT_LNG,
                "(DD)V",
                &[JValue::Double(marker.position.latitude), JValue::Double(marker.position.longitude)],
            )?;
            let options = env.new_object("com/amap/api/maps/model/MarkerOptions", "()V", &[])?;
            env.call_method(
                &options,
                "position",
                "(Lcom/amap/api/maps/model/LatLng;)Lcom/amap/api/maps/model/MarkerOptions;",
                &[JValue::Object(&position)],
            )?;
            if let Some(title) = &marker.title {
                let title = env.new_string(title)?;
                env.call_method(
                    &options,
                    "title",
                    "(Ljava/lang/String;)Lcom/amap/api/maps/model/MarkerOptions;",
                    &[JValue::Object(&title)],
                )?;
            }
            if let Some(snippet) = &marker.snippet {
                let snippet = env.new_string(snippet)?;
                env.call_method(
                    &options,
                    "snippet",
                    "(Ljava/lang/String;)Lcom/amap/api/maps/model/MarkerOptions;",
                    &[JValue::Object(&snippet)],
                )?;
            }
            let (anchor_x, anchor_y) = marker_anchor_uv(marker.anchor.as_deref());
            env.call_method(
                &options,
                "anchor",
                "(FF)Lcom/amap/api/maps/model/MarkerOptions;",
                &[JValue::Float(anchor_x), JValue::Float(anchor_y)],
            )?;
            if let Some(icon) = marker.icon.as_deref() {
                if let Some(descriptor) = marker_icon(env, icon)? {
                    env.call_method(
                        &options,
                        "icon",
                        "(Lcom/amap/api/maps/model/BitmapDescriptor;)Lcom/amap/api/maps/model/MarkerOptions;",
                        &[JValue::Object(&descriptor)],
                    )?;
                }
            }
            if marker.draggable == Some(true) {
                env.call_method(&options, "draggable", "(Z)Lcom/amap/api/maps/model/MarkerOptions;", &[JValue::Bool(true.into())])?;
            }
            if let Some(visible) = marker.visible {
                env.call_method(&options, "visible", "(Z)Lcom/amap/api/maps/model/MarkerOptions;", &[JValue::Bool(visible.into())])?;
            }
            if let Some(z_index) = marker.z_index {
                env.call_method(&options, "zIndex", "(F)Lcom/amap/api/maps/model/MarkerOptions;", &[JValue::Float(z_index)])?;
            }
            let marker_object = env
                .call_method(
                    amap.as_obj(),
                    "addMarker",
                    "(Lcom/amap/api/maps/model/MarkerOptions;)Lcom/amap/api/maps/model/Marker;",
                    &[JValue::Object(&options)],
                )?
                .l()?;
            let id = env.new_string(&marker.id)?;
            env.call_method(&marker_object, "setObject", "(Ljava/lang/Object;)V", &[JValue::Object(&id)])?;
        }
        Ok(())
    }

    fn padding_px(&self, env: &mut JNIEnv<'_>, bounds: MapBounds) -> JniResult<(i32, i32, i32, i32)> {
        let padding = bounds.padding.unwrap_or(crate::camera::MapPadding {
            top: None,
            right: None,
            bottom: None,
            left: None,
        });
        let resources = env
            .call_method(self.context.android_context().as_obj(), "getResources", "()Landroid/content/res/Resources;", &[])?
            .l()?;
        let metrics = env.call_method(&resources, "getDisplayMetrics", "()Landroid/util/DisplayMetrics;", &[])?.l()?;
        let density = env.get_field(&metrics, "density", "F")?.f()? as f64;
        let px = |value: Option<f64>| value.map_or(0, |value| (value * density).round() as i32);
        Ok((px(padding.left), px(padding.top), px(padding.right), px(padding.bottom)))
    }

    fn set_resumed(&mut self, env: &mut JNIEnv<'_>, resumed: bool) -> JniResult<()> {
        if self.resumed == resumed {
            return Ok(());
        }
        if let Some(map_view) = &self.map_view {
            let method = if resumed { "onResume" } else { "onPause" };
            env.call_method(map_view.as_obj(), method, "()V", &[])?;
            self.resumed = resumed;
        }
        Ok(())
    }

    fn revoke_consent(&mut self, env: &mut JNIEnv<'_>) -> JniResult<()> {
        let privacy_result: JniResult<()> = (|| {
            let app_context = env
                .call_method(
                    self.context.android_context().as_obj(),
                    "getApplicationContext",
                    "()Landroid/content/Context;",
                    &[],
                )?
                .l()?;
            env.call_static_method(
                "com/amap/api/maps/MapsInitializer",
                "updatePrivacyAgree",
                "(Landroid/content/Context;Z)V",
                &[JValue::Object(&app_context), JValue::Bool(false.into())],
            )?;
            Ok(())
        })();
        // Revoking consent must tear down the view even if the SDK call fails.
        let destroy_result = self.destroy_inner(env);
        privacy_result?;
        destroy_result
    }

    fn destroy_inner(&mut self, env: &mut JNIEnv<'_>) -> JniResult<()> {
        if self.destroyed {
            return Ok(());
        }
        self.destroyed = true;
        let amap = self.amap.take();
        let map_view = self.map_view.take();
        if let Some(amap) = amap {
            let null = JObject::null();
            env.call_method(
                amap.as_obj(),
                "setOnCameraChangeListener",
                "(Lcom/amap/api/maps/AMap$OnCameraChangeListener;)V",
                &[JValue::Object(&null)],
            )?;
            env.call_method(
                amap.as_obj(),
                "setOnMapLoadedListener",
                "(Lcom/amap/api/maps/AMap$OnMapLoadedListener;)V",
                &[JValue::Object(&null)],
            )?;
            env.call_method(
                amap.as_obj(),
                "setOnMapClickListener",
                "(Lcom/amap/api/maps/AMap$OnMapClickListener;)V",
                &[JValue::Object(&null)],
            )?;
            env.call_method(
                amap.as_obj(),
                "setOnPOIClickListener",
                "(Lcom/amap/api/maps/AMap$OnPOIClickListener;)V",
                &[JValue::Object(&null)],
            )?;
            env.call_method(
                amap.as_obj(),
                "setOnMapLongClickListener",
                "(Lcom/amap/api/maps/AMap$OnMapLongClickListener;)V",
                &[JValue::Object(&null)],
            )?;
            env.call_method(
                amap.as_obj(),
                "setOnMarkerClickListener",
                "(Lcom/amap/api/maps/AMap$OnMarkerClickListener;)V",
                &[JValue::Object(&null)],
            )?;
            env.call_method(
                amap.as_obj(),
                "setOnMarkerDragListener",
                "(Lcom/amap/api/maps/AMap$OnMarkerDragListener;)V",
                &[JValue::Object(&null)],
            )?;
        }
        self.camera_listener = None;
        self.loaded_listener = None;
        self.map_click_listener = None;
        self.map_long_click_listener = None;
        self.poi_click_listener = None;
        self.marker_click_listener = None;
        self.marker_drag_listener = None;
        if let Some(map_view) = map_view {
            if self.resumed {
                env.call_method(map_view.as_obj(), "onPause", "()V", &[])?;
                self.resumed = false;
            }
            env.call_method(map_view.as_obj(), "onDestroy", "()V", &[])?;
            env.call_method(
                self.container.as_obj(),
                "removeView",
                "(Landroid/view/View;)V",
                &[JValue::Object(map_view.as_obj())],
            )?;
        }
        Ok(())
    }
}

impl NativeComponent for AndroidMapComponent {
    fn view(&self) -> &GlobalRef {
        &self.container
    }

    fn set_prop(&mut self, env: &mut JNIEnv<'_>, name: &str, value: Option<&JsonValue>) {
        match name {
            "camera" => {
                let Some(value) = value else {
                    self.emit_error("ERR_INVALID_CAMERA", "camera is required");
                    return;
                };
                match parse_camera(value) {
                    Ok(camera) => self.camera = Some(camera),
                    Err(message) => {
                        self.emit_error("ERR_INVALID_CAMERA", &message);
                        return;
                    }
                }
            }
            "privacyAccepted" => {
                self.privacy = Some(value.and_then(JsonValue::as_bool).unwrap_or(false));
                if self.privacy == Some(true) {
                    self.privacy_error_sent = false;
                } else if self.map_view.is_some() {
                    self.emit_error(
                        "ERR_PRIVACY_REQUIRED",
                        "Privacy consent was revoked; the map was destroyed. Remount it after consent.",
                    );
                    if let Err(error) = self.revoke_consent(env) {
                        self.emit_error("ERR_AMAP_NATIVE", &error.to_string());
                    }
                    return;
                }
            }
            "options" => match value.map(parse_options).transpose() {
                Ok(options) => self.options = options,
                Err(message) => {
                    self.emit_error("ERR_INVALID_OPTIONS", &message);
                    return;
                }
            },
            "markers" => match value.map(parse_markers).transpose() {
                Ok(markers) => self.markers = markers.unwrap_or_default(),
                Err(message) => {
                    self.emit_error("ERR_INVALID_MARKERS", &message);
                    return;
                }
            },
            "apiKey" => {
                self.api_key = Some(value.and_then(JsonValue::as_str).unwrap_or_default().to_owned());
                if self.api_key.as_deref().is_some_and(|key| !key.is_empty()) {
                    self.key_error_sent = false;
                }
            }
            _ => return,
        }
        if let Err(error) = self.maybe_create(env) {
            self.emit_error("ERR_AMAP_NATIVE", &error.to_string());
        }
    }

    fn command(&mut self, env: &mut JNIEnv<'_>, name: &str, args: &JsonValue) {
        let result = match name {
            "setCamera" => match parse_set_camera(args) {
                Ok((camera, animated)) => {
                    self.camera = Some(camera);
                    self.apply_camera_value(env, camera, animated)
                }
                Err(message) => {
                    self.emit_error("ERR_INVALID_CAMERA", &message);
                    return;
                }
            },
            "fitBounds" => match parse_bounds(args) {
                Ok(bounds) => self.fit_bounds(env, bounds),
                Err(message) => {
                    self.emit_error("ERR_INVALID_BOUNDS", &message);
                    return;
                }
            },
            "recenter" => self.apply_camera(env, true),
            "resume" => self.set_resumed(env, true),
            "pause" => self.set_resumed(env, false),
            _ => return,
        };
        if let Err(error) = result {
            self.emit_error("ERR_AMAP_NATIVE", &error.to_string());
        }
    }

    fn destroy(&mut self, env: &mut JNIEnv<'_>) {
        if let Err(error) = self.destroy_inner(env) {
            log::error!("destroy AMap MapView: {error}");
        }
    }
}

fn marker_anchor_uv(anchor: Option<&str>) -> (f32, f32) {
    match anchor {
        Some("top-left") => (0.0, 0.0),
        Some("top-center") => (0.5, 0.0),
        Some("top-right") => (1.0, 0.0),
        Some("middle-left") => (0.0, 0.5),
        Some("center") => (0.5, 0.5),
        Some("middle-right") => (1.0, 0.5),
        Some("bottom-left") => (0.0, 1.0),
        Some("bottom-right") => (1.0, 1.0),
        _ => (0.5, 1.0),
    }
}

fn marker_icon<'local>(env: &mut JNIEnv<'local>, uri: &str) -> JniResult<Option<JObject<'local>>> {
    let Some(comma) = uri.find(',') else {
        return Ok(None);
    };
    let encoded = env.new_string(&uri[comma + 1..])?;
    let bytes: JByteArray = env
        .call_static_method(
            "android/util/Base64",
            "decode",
            "(Ljava/lang/String;I)[B",
            &[JValue::Object(&encoded), JValue::Int(0)],
        )?
        .l()?
        .into();
    let length = env.get_array_length(&bytes)?;
    if length == 0 {
        return Ok(None);
    }
    let bitmap = env
        .call_static_method(
            "android/graphics/BitmapFactory",
            "decodeByteArray",
            "([BII)Landroid/graphics/Bitmap;",
            &[JValue::Object(&bytes), JValue::Int(0), JValue::Int(length)],
        )?
        .l()?;
    if bitmap.is_null() {
        return Ok(None);
    }
    Ok(Some(
        env.call_static_method(
            "com/amap/api/maps/model/BitmapDescriptorFactory",
            "fromBitmap",
            "(Landroid/graphics/Bitmap;)Lcom/amap/api/maps/model/BitmapDescriptor;",
            &[JValue::Object(&bitmap)],
        )?
        .l()?,
    ))
}

fn marker_id_and_coordinate(env: &mut JNIEnv<'_>, marker: &JObject<'_>) -> JniResult<(String, Coordinate)> {
    let id = string_from_object_method(env, marker, "getObject")?;
    let point = env
        .call_method(marker, "getPosition", "()Lcom/amap/api/maps/model/LatLng;", &[])?
        .l()?;
    Ok((id, coordinate_from_lat_lng(env, &point)?))
}

fn coordinate_from_lat_lng(env: &mut JNIEnv<'_>, point: &JObject<'_>) -> JniResult<Coordinate> {
    Ok(Coordinate {
        latitude: env.get_field(point, "latitude", "D")?.d()?,
        longitude: env.get_field(point, "longitude", "D")?.d()?,
    })
}

fn string_from_method(env: &mut JNIEnv<'_>, object: &JObject<'_>, method: &str) -> JniResult<String> {
    let value = env.call_method(object, method, "()Ljava/lang/String;", &[])?.l()?;
    if value.is_null() {
        return Ok(String::new());
    }
    env.get_string(&JString::from(value)).map(String::from)
}

fn string_from_object_method(env: &mut JNIEnv<'_>, object: &JObject<'_>, method: &str) -> JniResult<String> {
    let value = env.call_method(object, method, "()Ljava/lang/Object;", &[])?.l()?;
    if value.is_null() {
        return Ok(String::new());
    }
    env.get_string(&JString::from(value)).map(String::from)
}

fn camera_from_position(env: &mut JNIEnv<'_>, position: &JObject<'_>) -> JniResult<Camera> {
    let target = env
        .get_field(
            position,
            "target",
            "Lcom/amap/api/maps/model/LatLng;",
        )?
        .l()?;
    let coordinate = coordinate_from_lat_lng(env, &target)?;
    Ok(Camera {
        latitude: coordinate.latitude,
        longitude: coordinate.longitude,
        zoom: f64::from(env.get_field(position, "zoom", "F")?.f()?),
    })
}

fn current_camera(env: &mut JNIEnv<'_>, amap: &JObject<'_>) -> JniResult<Camera> {
    let position = env
        .call_method(
            amap,
            "getCameraPosition",
            "()Lcom/amap/api/maps/model/CameraPosition;",
            &[],
        )?
        .l()?;
    camera_from_position(env, &position)
}

pub(crate) fn register(components: &Components) {
    components.register(
        NATIVE_COMPONENT,
        Rc::new(|context: ComponentContext| -> Box<dyn NativeComponent> {
            Box::new(AndroidMapComponent::new(context))
        }),
    );
}
