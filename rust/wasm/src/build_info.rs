use wasm_bindgen::prelude::*;

/// JSON read from the loaded renderer binary, independent of GPU availability.
#[wasm_bindgen(js_name = getRendererBuildInfo)]
pub fn get_renderer_build_info() -> String {
    serde_json::json!({
        "crateVersion": env!("CARGO_PKG_VERSION"),
        "sourceDigest": env!("RENDERER_SOURCE_DIGEST"),
        "effectShaderIds": ::effects::EFFECT_SHADERS.iter().map(|(id, _)| *id).collect::<Vec<_>>(),
        "transitionPresetIds": ::effects::TRANSITION_PRESETS.iter().map(|preset| preset.id).collect::<Vec<_>>(),
        "colourContract": "colour-grade v1",
    })
    .to_string()
}

#[cfg(test)]
mod tests {
    #[test]
    fn build_identity() {
        let info = super::get_renderer_build_info();
        println!("{info}");
        let info: serde_json::Value = serde_json::from_str(&info).unwrap();
        assert_eq!(info["sourceDigest"].as_str().unwrap().len(), 71);
        assert_eq!(
            info["effectShaderIds"],
            serde_json::json!([
                "gaussian-blur",
                "colour-grade",
                "finishing",
                "hsl",
                "curves",
                "colour-adjust",
                "denoise",
                "stylise",
                "chroma-key"
            ])
        );
        assert_eq!(
            info["transitionPresetIds"],
            serde_json::json!([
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
                "barn-door"
            ])
        );
    }
}
