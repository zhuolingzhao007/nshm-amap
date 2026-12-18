use serde::{Deserialize, Serialize};
use serde_json::Value;

/// A map camera in GCJ-02 coordinates, shared by every backend.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Camera {
    pub latitude: f64,
    pub longitude: f64,
    pub zoom: f64,
}

/// A coordinate emitted by a map interaction event.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Coordinate {
    pub latitude: f64,
    pub longitude: f64,
}

impl Coordinate {
    fn validate(self) -> Result<Self, String> {
        if !self.latitude.is_finite() || !(-90.0..=90.0).contains(&self.latitude) {
            return Err("position.latitude must be a finite number from -90 to 90".into());
        }
        if !self.longitude.is_finite() || !(-180.0..=180.0).contains(&self.longitude) {
            return Err("position.longitude must be a finite number from -180 to 180".into());
        }
        Ok(self)
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct MapOptions {
    pub style_id: Option<String>,
    pub map_type: Option<String>,
    pub traffic: Option<bool>,
    pub buildings: Option<bool>,
    pub labels: Option<bool>,
    pub compass: Option<bool>,
    pub scale: Option<bool>,
    pub language: Option<String>,
    pub gestures: Option<MapGestures>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct MapGestures {
    pub pan: Option<bool>,
    pub zoom: Option<bool>,
    pub rotate: Option<bool>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct MapMarker {
    pub id: String,
    pub position: Coordinate,
    pub title: Option<String>,
    pub snippet: Option<String>,
    pub icon: Option<String>,
    pub anchor: Option<String>,
    pub draggable: Option<bool>,
    pub visible: Option<bool>,
    pub z_index: Option<f32>,
}

#[derive(Debug, Clone, Copy, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct MapPadding {
    pub top: Option<f64>,
    pub right: Option<f64>,
    pub bottom: Option<f64>,
    pub left: Option<f64>,
}

#[derive(Debug, Clone, Copy, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct MapBounds {
    pub south_west: Coordinate,
    pub north_east: Coordinate,
    pub padding: Option<MapPadding>,
}

pub(crate) fn parse_options(value: &Value) -> Result<MapOptions, String> {
    let options: MapOptions = serde_json::from_value(value.clone())
        .map_err(|error| format!("invalid map options: {error}"))?;
    if let Some(style_id) = options.style_id.as_deref() {
        if style_id.is_empty()
            || style_id.len() > 64
            || !style_id.chars().all(|character| character.is_ascii_alphanumeric() || character == '_' || character == '-')
        {
            return Err("options.styleId must be 1-64 letters, digits, underscores, or hyphens".into());
        }
    }
    if let Some(map_type) = options.map_type.as_deref() {
        if !matches!(map_type, "standard" | "satellite" | "night") {
            return Err("options.mapType must be standard, satellite, or night".into());
        }
    }
    if let Some(language) = options.language.as_deref() {
        if !matches!(language, "zh-CN" | "en") {
            return Err("options.language must be zh-CN or en".into());
        }
    }
    Ok(options)
}

pub(crate) fn parse_markers(value: &Value) -> Result<Vec<MapMarker>, String> {
    let markers: Vec<MapMarker> = serde_json::from_value(value.clone())
        .map_err(|error| format!("invalid markers: {error}"))?;
    if markers.len() > 10_000 {
        return Err("markers: at most 10000 are supported".into());
    }
    let mut ids = std::collections::HashSet::new();
    for marker in &markers {
        if marker.id.is_empty() || !ids.insert(marker.id.clone()) {
            return Err("marker.id must be non-empty and unique".into());
        }
        marker.position.validate()?;
        for (name, value) in [("title", &marker.title), ("snippet", &marker.snippet)] {
            if value.as_ref().is_some_and(|value| value.len() > 2048) {
                return Err(format!("marker.{name} must be at most 2048 characters"));
            }
        }
        if let Some(icon) = marker.icon.as_deref() {
            if icon.len() > 400_000
                || !(icon.starts_with("data:image/png;base64,")
                    || icon.starts_with("data:image/jpeg;base64,")
                    || icon.starts_with("data:image/jpg;base64,"))
            {
                return Err("marker.icon must be a PNG or JPEG base64 data URI".into());
            }
        }
        if let Some(anchor) = marker.anchor.as_deref() {
            if !matches!(
                anchor,
                "top-left"
                    | "top-center"
                    | "top-right"
                    | "middle-left"
                    | "center"
                    | "middle-right"
                    | "bottom-left"
                    | "bottom-center"
                    | "bottom-right"
            ) {
                return Err("marker.anchor is invalid".into());
            }
        }
        if let Some(z_index) = marker.z_index {
            if !z_index.is_finite() {
                return Err("marker.zIndex must be finite".into());
            }
        }
    }
    Ok(markers)
}

pub(crate) fn parse_bounds(value: &Value) -> Result<MapBounds, String> {
    let bounds: MapBounds = serde_json::from_value(value.clone())
        .map_err(|error| format!("invalid bounds: {error}"))?;
    bounds.south_west.validate()?;
    bounds.north_east.validate()?;
    if bounds.south_west.latitude > bounds.north_east.latitude
        || bounds.south_west.longitude > bounds.north_east.longitude
    {
        return Err("bounds.southWest must be below and left of northEast".into());
    }
    if let Some(padding) = bounds.padding {
        for (name, value) in [
            ("top", padding.top),
            ("right", padding.right),
            ("bottom", padding.bottom),
            ("left", padding.left),
        ] {
            if let Some(value) = value {
                if !value.is_finite() || !(0.0..=2000.0).contains(&value) {
                    return Err(format!("bounds.padding.{name} must be from 0 to 2000"));
                }
            }
        }
    }
    Ok(bounds)
}

pub(crate) fn parse_set_camera(value: &Value) -> Result<(Camera, bool), String> {
    if value.get("camera").is_some() {
        let camera = value
            .get("camera")
            .ok_or_else(|| "setCamera requires camera".to_owned())
            .and_then(parse_camera)?;
        let animated = value.get("animated").and_then(Value::as_bool).unwrap_or(false);
        Ok((camera, animated))
    } else {
        Ok((parse_camera(value)?, false))
    }
}

impl Camera {
    fn validate(self) -> Result<Self, String> {
        if !self.latitude.is_finite() || !(-90.0..=90.0).contains(&self.latitude) {
            return Err("camera.latitude must be a finite number from -90 to 90".into());
        }
        if !self.longitude.is_finite() || !(-180.0..=180.0).contains(&self.longitude) {
            return Err("camera.longitude must be a finite number from -180 to 180".into());
        }
        if !self.zoom.is_finite() || !(0.0..=30.0).contains(&self.zoom) {
            return Err("camera.zoom must be a finite number from 0 to 30".into());
        }
        Ok(self)
    }
}

pub(crate) fn parse_camera(value: &Value) -> Result<Camera, String> {
    serde_json::from_value::<Camera>(value.clone())
        .map_err(|error| format!("invalid camera: {error}"))?
        .validate()
}

#[cfg(any(target_os = "android", test))]
pub(crate) fn same_camera(a: Camera, b: Camera) -> bool {
    (a.latitude - b.latitude).abs() < 1e-7
        && (a.longitude - b.longitude).abs() < 1e-7
        && (a.zoom - b.zoom).abs() < 1e-3
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::{parse_bounds, parse_camera, parse_markers, parse_options, parse_set_camera, same_camera};

    #[test]
    fn accepts_a_complete_camera() {
        let camera = parse_camera(&json!({"latitude": 39.90923, "longitude": 116.397428, "zoom": 12})).unwrap();
        assert_eq!(camera.latitude, 39.90923);
        assert_eq!(camera.zoom, 12.0);
    }

    #[test]
    fn rejects_invalid_or_incomplete_cameras() {
        for value in [
            json!({"latitude": 91, "longitude": 116, "zoom": 12}),
            json!({"latitude": 39, "longitude": 181, "zoom": 12}),
            json!({"latitude": 39, "longitude": 116, "zoom": -1}),
            json!({"latitude": 39, "longitude": 116}),
            json!({"latitude": 39, "longitude": 116, "zoom": 12, "extra": true}),
        ] {
            assert!(parse_camera(&value).is_err(), "accepted {value}");
        }
    }

    #[test]
    fn validates_options_bounds_and_set_camera() {
        let options = parse_options(&json!({
            "styleId": "abc123",
            "mapType": "night",
            "traffic": true,
            "gestures": {"pan": false, "zoom": true}
        }))
        .unwrap();
        assert_eq!(options.style_id.as_deref(), Some("abc123"));
        assert_eq!(options.map_type.as_deref(), Some("night"));
        assert!(parse_options(&json!({"mapType": "terrain"})).is_err());

        let bounds = parse_bounds(&json!({
            "southWest": {"latitude": 39.0, "longitude": 116.0},
            "northEast": {"latitude": 40.0, "longitude": 117.0},
            "padding": {"top": 80, "bottom": 120}
        }))
        .unwrap();
        assert_eq!(bounds.north_east.latitude, 40.0);
        assert_eq!(bounds.padding.and_then(|padding| padding.top), Some(80.0));

        let (camera, animated) = parse_set_camera(&json!({
            "camera": {"latitude": 39.0, "longitude": 116.0, "zoom": 12},
            "animated": true
        }))
        .unwrap();
        assert!(animated);
        assert_eq!(camera.zoom, 12.0);
    }

    #[test]
    fn validates_and_deduplicates_markers() {
        let markers = parse_markers(&json!([
            {"id": "a", "position": {"latitude": 39.0, "longitude": 116.0}, "draggable": true}
        ]))
        .unwrap();
        assert_eq!(markers.len(), 1);
        let with_icon = parse_markers(&json!([{
            "id": "icon",
            "position": {"latitude": 39.0, "longitude": 116.0},
            "snippet": "hello",
            "anchor": "bottom-center",
            "icon": "data:image/png;base64,iVBORw0KGgo="
        }]))
        .unwrap();
        assert_eq!(with_icon[0].anchor.as_deref(), Some("bottom-center"));
        assert!(parse_markers(&json!([{
            "id": "bad",
            "position": {"latitude": 39.0, "longitude": 116.0},
            "icon": "https://example.com/pin.png"
        }]))
        .is_err());
        assert!(parse_markers(&json!([
            {"id": "a", "position": {"latitude": 39.0, "longitude": 116.0}},
            {"id": "a", "position": {"latitude": 40.0, "longitude": 117.0}}
        ]))
        .is_err());
    }

    #[test]
    fn compares_at_the_map_event_precision() {
        let camera = parse_camera(&json!({"latitude": 39.0, "longitude": 116.0, "zoom": 12.0})).unwrap();
        let nearby = parse_camera(&json!({"latitude": 39.00000001, "longitude": 116.00000001, "zoom": 12.0001})).unwrap();
        assert!(same_camera(camera, nearby));
    }
}
