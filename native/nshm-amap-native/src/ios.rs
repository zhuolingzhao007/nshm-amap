use std::{
    ffi::{CStr, CString, c_char, c_void},
    panic::{AssertUnwindSafe, catch_unwind},
    rc::Rc,
};

use nsh_core::JsonValue;
use nsh_platform_ios::{ComponentContext, Components, NativeComponent};
use objc2::rc::Retained;
use objc2_ui_kit::UIView;
use serde_json::json;

use crate::{
    NATIVE_COMPONENT,
    camera::{Camera, parse_bounds, parse_camera, parse_markers, parse_options, parse_set_camera},
};

#[allow(non_snake_case)]
unsafe extern "C" {
    fn NshmAmapCreate(context: *mut c_void, callback: unsafe extern "C" fn(*mut c_void, *const c_char, *const c_char)) -> *mut c_void;
    fn NshmAmapView(wrapper: *mut c_void) -> *mut c_void;
    fn NshmAmapSetApiKey(wrapper: *mut c_void, api_key: *const c_char);
    fn NshmAmapSetPrivacyAccepted(wrapper: *mut c_void, accepted: u8);
    fn NshmAmapSetCamera(wrapper: *mut c_void, latitude: f64, longitude: f64, zoom: f64, animated: u8);
    fn NshmAmapSetOptions(wrapper: *mut c_void, options: *const c_char);
    fn NshmAmapSetMarkers(wrapper: *mut c_void, markers: *const c_char);
    fn NshmAmapFitBounds(
        wrapper: *mut c_void,
        sw_latitude: f64,
        sw_longitude: f64,
        ne_latitude: f64,
        ne_longitude: f64,
        top: f64,
        right: f64,
        bottom: f64,
        left: f64,
    );
    fn NshmAmapDestroy(wrapper: *mut c_void);
}

struct IosMapComponent {
    wrapper: *mut c_void,
    context: *mut c_void,
    view: Retained<UIView>,
    camera: Option<Camera>,
}

impl IosMapComponent {
    fn new(context: ComponentContext) -> Self {
        let context = Box::into_raw(Box::new(context)).cast::<c_void>();
        let wrapper = unsafe { NshmAmapCreate(context, event_trampoline) };
        assert!(!wrapper.is_null(), "NshmAmapCreate returned null");
        let view = unsafe { NshmAmapView(wrapper) }.cast::<UIView>();
        assert!(!view.is_null(), "NshmAmapView returned null");
        let view = unsafe { Retained::from_raw(view) }.expect("retain the map container");
        Self {
            wrapper,
            context,
            view,
            camera: None,
        }
    }

    fn context(&self) -> &ComponentContext {
        unsafe { &*self.context.cast::<ComponentContext>() }
    }

    fn emit_error(&self, code: &str, message: &str) {
        self.context().emit("error", json!({"code": code, "message": message}));
    }

    fn set_camera(&mut self, camera: Camera, animated: bool) {
        self.camera = Some(camera);
        unsafe {
            NshmAmapSetCamera(
                self.wrapper,
                camera.latitude,
                camera.longitude,
                camera.zoom,
                u8::from(animated),
            );
        }
    }
}

impl NativeComponent for IosMapComponent {
    fn view(&self) -> &UIView {
        &self.view
    }

    fn set_prop(&mut self, name: &str, value: Option<&JsonValue>) {
        match name {
            "camera" => {
                if let Some(value) = value {
                    match parse_camera(value) {
                        Ok(camera) => self.set_camera(camera, false),
                        Err(message) => self.emit_error("ERR_INVALID_CAMERA", &message),
                    }
                } else {
                    self.emit_error("ERR_INVALID_CAMERA", "camera is required");
                }
            }
            "options" => {
                if let Some(value) = value {
                    match parse_options(value) {
                        Ok(options) => match CString::new(options_to_json(&options)) {
                            Ok(json) => unsafe { NshmAmapSetOptions(self.wrapper, json.as_ptr()) },
                            Err(_) => self.emit_error("ERR_INVALID_OPTIONS", "options contain a NUL character"),
                        },
                        Err(message) => self.emit_error("ERR_INVALID_OPTIONS", &message),
                    }
                }
            }
            "markers" => {
                if let Some(value) = value {
                    match parse_markers(value) {
                        Ok(markers) => match CString::new(serde_json::to_string(&markers).unwrap_or_default()) {
                            Ok(json) => unsafe { NshmAmapSetMarkers(self.wrapper, json.as_ptr()) },
                            Err(_) => self.emit_error("ERR_INVALID_MARKERS", "markers contain a NUL character"),
                        },
                        Err(message) => self.emit_error("ERR_INVALID_MARKERS", &message),
                    }
                }
            }
            "privacyAccepted" => {
                let accepted = value.and_then(JsonValue::as_bool).unwrap_or(false);
                unsafe { NshmAmapSetPrivacyAccepted(self.wrapper, u8::from(accepted)) };
            }
            "apiKey" => {
                let key = value.and_then(JsonValue::as_str).unwrap_or_default();
                match CString::new(key) {
                    Ok(key) => unsafe { NshmAmapSetApiKey(self.wrapper, key.as_ptr()) },
                    Err(_) => self.emit_error("ERR_AMAP_KEY", "apiKey contains a NUL character"),
                }
            }
            _ => {}
        }
    }

    fn command(&mut self, name: &str, args: &JsonValue) {
        match name {
            "setCamera" => match parse_set_camera(args) {
                Ok((camera, animated)) => self.set_camera(camera, animated),
                Err(message) => self.emit_error("ERR_INVALID_CAMERA", &message),
            },
            "fitBounds" => match parse_bounds(args) {
                Ok(bounds) => unsafe {
                    NshmAmapFitBounds(
                        self.wrapper,
                        bounds.south_west.latitude,
                        bounds.south_west.longitude,
                        bounds.north_east.latitude,
                        bounds.north_east.longitude,
                        bounds.padding.and_then(|padding| padding.top).unwrap_or(0.0),
                        bounds.padding.and_then(|padding| padding.right).unwrap_or(0.0),
                        bounds.padding.and_then(|padding| padding.bottom).unwrap_or(0.0),
                        bounds.padding.and_then(|padding| padding.left).unwrap_or(0.0),
                    );
                },
                Err(message) => self.emit_error("ERR_INVALID_BOUNDS", &message),
            },
            "recenter" => {
                if let Some(camera) = self.camera {
                    self.set_camera(camera, false);
                }
            }
            // MAMapView follows the UIKit view lifecycle; there is no resume call.
            "resume" | "pause" => {}
            _ => {}
        }
    }
}

impl Drop for IosMapComponent {
    fn drop(&mut self) {
        unsafe {
            NshmAmapDestroy(self.wrapper);
            drop(Box::from_raw(self.context.cast::<ComponentContext>()));
        }
    }
}

fn options_to_json(options: &crate::camera::MapOptions) -> String {
    let mut value = serde_json::Map::new();
    if let Some(style_id) = &options.style_id {
        value.insert("styleId".into(), JsonValue::String(style_id.clone()));
    }
    if let Some(map_type) = &options.map_type {
        value.insert("mapType".into(), JsonValue::String(map_type.clone()));
    }
    for (name, field) in [
        ("traffic", options.traffic),
        ("buildings", options.buildings),
        ("labels", options.labels),
        ("compass", options.compass),
        ("scale", options.scale),
    ] {
        if let Some(field) = field {
            value.insert(name.into(), JsonValue::Bool(field));
        }
    }
    if let Some(language) = &options.language {
        value.insert("language".into(), JsonValue::String(language.clone()));
    }
    if let Some(gestures) = &options.gestures {
        let mut object = serde_json::Map::new();
        for (name, field) in [("pan", gestures.pan), ("zoom", gestures.zoom), ("rotate", gestures.rotate)] {
            if let Some(field) = field {
                object.insert(name.into(), JsonValue::Bool(field));
            }
        }
        value.insert("gestures".into(), JsonValue::Object(object));
    }
    JsonValue::Object(value).to_string()
}

unsafe extern "C" fn event_trampoline(context: *mut c_void, name: *const c_char, json: *const c_char) {
    let _ = catch_unwind(AssertUnwindSafe(|| {
        let context = unsafe { &*context.cast::<ComponentContext>() };
        let name = unsafe { CStr::from_ptr(name) }.to_string_lossy();
        let data = if json.is_null() {
            JsonValue::Null
        } else {
            let json = unsafe { CStr::from_ptr(json) }.to_string_lossy();
            serde_json::from_str(&json).unwrap_or(JsonValue::Null)
        };
        context.emit(&name, data);
    }));
}

pub(crate) fn register(components: &Components) {
    components.register(
        NATIVE_COMPONENT,
        Rc::new(|context: ComponentContext| -> Box<dyn NativeComponent> {
            Box::new(IosMapComponent::new(context))
        }),
    );
}
