#[cfg(target_os = "ios")]
use nsh_dev as _;

use nsh_core::prelude::*;

#[cfg(any(target_os = "ios", target_os = "android", test))]
mod camera;
#[cfg(target_os = "android")]
mod android;
#[cfg(target_os = "ios")]
mod ios;

#[cfg(any(target_os = "ios", target_os = "android"))]
pub(crate) const NATIVE_COMPONENT: &str = "nshm-amap/mapview";

/// Platform information for the AMap MapView package.
#[module]
pub struct Amap;

#[module]
impl Amap {
    /// Whether this target uses the native AMap SDK instead of the JS API.
    pub fn native_map_available() -> bool {
        cfg!(any(target_os = "ios", target_os = "android"))
    }
}

#[native_module("nshm-amap-native/native")]
fn native(registry: &mut Registry) {
    registry.module::<Amap>();
}

#[cfg(target_os = "ios")]
#[native_components(ios)]
fn components(components: &nsh_platform_ios::Components) {
    ios::register(components);
}

#[cfg(target_os = "android")]
#[native_components(android)]
fn components(components: &nsh::Components) {
    android::register(components);
}
