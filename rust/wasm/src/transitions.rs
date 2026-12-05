use effects::transitions::{ParamKind, TRANSITION_PRESETS};
use wasm_bindgen::prelude::wasm_bindgen;

#[cfg(target_arch = "wasm32")]
use gpu::wgpu;
#[cfg(target_arch = "wasm32")]
use js_sys::Object;
#[cfg(target_arch = "wasm32")]
use serde::Deserialize;
#[cfg(target_arch = "wasm32")]
use wasm_bindgen::{JsCast, JsValue};

#[cfg(target_arch = "wasm32")]
use crate::gpu::{
    import_canvas_texture, read_f32_property, read_offscreen_canvas_property, read_property,
    read_u32_property, render_texture_to_canvas, with_gpu_runtime,
};

#[cfg(target_arch = "wasm32")]
struct RenderTransitionOptions {
    from: wgpu::web_sys::OffscreenCanvas,
    to: wgpu::web_sys::OffscreenCanvas,
    width: u32,
    height: u32,
    preset_id: String,
    progress: f32,
    params: Vec<TransitionParamInput>,
}

#[cfg(target_arch = "wasm32")]
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct TransitionParamInput {
    name: String,
    value: Vec<f32>,
}

#[cfg(target_arch = "wasm32")]
#[wasm_bindgen(js_name = renderTransition)]
pub fn render_transition(options: JsValue) -> Result<wgpu::web_sys::OffscreenCanvas, JsValue> {
    let RenderTransitionOptions {
        from,
        to,
        width,
        height,
        preset_id,
        progress,
        params,
    } = parse_render_transition_options(options)?;
    let params: Vec<(&str, &[f32])> = params
        .iter()
        .map(|param| (param.name.as_str(), param.value.as_slice()))
        .collect();

    with_gpu_runtime(|runtime| {
        let from_texture =
            import_canvas_texture(&runtime.context, &from, width, height, "transition-from");
        let to_texture =
            import_canvas_texture(&runtime.context, &to, width, height, "transition-to");
        let result_texture = runtime
            .transitions
            .render(
                &runtime.context,
                &from_texture,
                &to_texture,
                width,
                height,
                &preset_id,
                progress,
                &params,
            )
            .map_err(|error| JsValue::from_str(&error.to_string()))?;
        render_texture_to_canvas(&runtime.context, &result_texture, width, height)
    })
}

/// Describes every transition preset for JavaScript, in `TRANSITION_PRESETS` order.
#[wasm_bindgen(js_name = listTransitionPresets)]
pub fn list_transition_presets() -> String {
    let presets: Vec<serde_json::Value> = TRANSITION_PRESETS
        .iter()
        .map(|preset| {
            let params: Vec<serde_json::Value> = preset
                .params
                .iter()
                .map(|param| {
                    let kind = param_kind_name(param.kind);
                    serde_json::json!({
                        "name": param.name,
                        "kind": kind,
                        "default": param.default,
                        "min": param.min,
                        "max": param.max,
                    })
                })
                .collect();
            serde_json::json!({
                "id": preset.id,
                "name": preset.name,
                "category": preset.category,
                "params": params,
            })
        })
        .collect();

    serde_json::Value::Array(presets).to_string()
}

fn param_kind_name(kind: ParamKind) -> &'static str {
    match kind {
        ParamKind::Float => "float",
        ParamKind::Vec2 => "vec2",
        ParamKind::Ivec2 => "ivec2",
        ParamKind::Vec3 => "vec3",
        ParamKind::Vec4 => "vec4",
    }
}

#[cfg(target_arch = "wasm32")]
fn parse_render_transition_options(value: JsValue) -> Result<RenderTransitionOptions, JsValue> {
    let object: Object = value
        .dyn_into()
        .map_err(|_| JsValue::from_str("renderTransition expects an options object"))?;

    Ok(RenderTransitionOptions {
        from: read_offscreen_canvas_property(&object, "from")?,
        to: read_offscreen_canvas_property(&object, "to")?,
        width: read_u32_property(&object, "width")?,
        height: read_u32_property(&object, "height")?,
        preset_id: read_string_property(&object, "presetId")?,
        progress: read_f32_property(&object, "progress")?,
        params: read_optional_params(&object)?,
    })
}

#[cfg(target_arch = "wasm32")]
fn read_string_property(object: &Object, name: &str) -> Result<String, JsValue> {
    let value = read_property(object, name)?;
    value
        .as_string()
        .ok_or_else(|| JsValue::from_str(&format!("Property '{name}' must be a string")))
}

#[cfg(target_arch = "wasm32")]
fn read_optional_params(object: &Object) -> Result<Vec<TransitionParamInput>, JsValue> {
    let value = read_property(object, "params")?;
    if value.is_undefined() || value.is_null() {
        return Ok(Vec::new());
    }
    serde_wasm_bindgen::from_value(value)
        .map_err(|error| JsValue::from_str(&format!("Invalid property 'params': {error}")))
}

#[cfg(test)]
mod tests {
    const EXPECTED_IDS: [&str; 60] = [
        "fade",
        "fade-color",
        "fade-grayscale",
        "push",
        "wipe",
        "push-eased",
        "circle-open",
        "radial-wipe",
        "simple-zoom",
        "cross-zoom",
        "pixelize",
        "dreamy",
        "push-scaled",
        "push-warp",
        "zoom-out",
        "dreamy-zoom",
        "zoom-circles",
        "doorway",
        "cube",
        "swirl",
        "ripple",
        "mosaic",
        "window-slices",
        "random-squares",
        "polka-dots",
        "kaleidoscope",
        "morph",
        "cross-warp",
        "burn",
        "swap",
        "squeeze",
        "fly-eye",
        "whip-pan",
        "whip-spin",
        "whip-tilt",
        "bounce",
        "zoom-in-out",
        "rotate-scale-fade",
        "simple-flip",
        "grid-flip",
        "page-curl",
        "window-blinds",
        "wind",
        "clock-wipe",
        "heart-wipe",
        "star-wipe",
        "diamond-wipe",
        "hexagonalize",
        "glitch-memories",
        "film-burn",
        "light-streaks",
        "tv-off",
        "camera-shake",
        "defocus-blur",
        "flash-fade",
        "glitch-displace",
        "overexposure",
        "shockwave",
        "motion-blur-slide",
        "barn-door",
    ];

    #[test]
    fn lists_transition_presets_as_json() {
        let presets: serde_json::Value =
            serde_json::from_str(&super::list_transition_presets()).unwrap();
        let presets = presets.as_array().unwrap();
        assert_eq!(presets.len(), EXPECTED_IDS.len());

        let ids: Vec<&str> = presets
            .iter()
            .map(|preset| preset["id"].as_str().unwrap())
            .collect();
        assert_eq!(ids, EXPECTED_IDS);

        // grid-flip's tile count is an ivec2 in the original GLSL, so it must not be flattened
        // into a plain vec2 for the frontend.
        let grid_flip = presets
            .iter()
            .find(|preset| preset["id"] == "grid-flip")
            .unwrap();
        let size = grid_flip["params"]
            .as_array()
            .unwrap()
            .iter()
            .find(|param| param["name"] == "size")
            .unwrap();
        assert_eq!(size["kind"], "ivec2");
        assert_eq!(size["default"].as_array().unwrap().len(), 2);

        for preset in presets {
            assert!(preset["name"].as_str().is_some());
            assert!(preset["category"].as_str().is_some());
            for param in preset["params"].as_array().unwrap() {
                assert!(param["name"].as_str().is_some());
                let expected = match param["kind"].as_str().unwrap() {
                    "float" => 1,
                    "vec2" => 2,
                    "ivec2" => 2,
                    "vec3" => 3,
                    "vec4" => 4,
                    other => panic!("unexpected param kind '{other}'"),
                };
                assert_eq!(param["default"].as_array().unwrap().len(), expected);
            }
        }
    }
}
