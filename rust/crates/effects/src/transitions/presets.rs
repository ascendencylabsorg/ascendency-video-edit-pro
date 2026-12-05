use super::pipeline::TransitionError;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ParamKind {
    Float,
    Vec2,
    /// A pair of integers carried in two float slots, as in the GLSL `ivec2` uniforms.
    Ivec2,
    Vec3,
    Vec4,
}

impl ParamKind {
    pub fn components(self) -> usize {
        match self {
            Self::Float => 1,
            Self::Vec2 => 2,
            Self::Ivec2 => 2,
            Self::Vec3 => 3,
            Self::Vec4 => 4,
        }
    }
}

#[derive(Clone, Copy, Debug)]
pub struct ParamInfo {
    pub name: &'static str,
    pub kind: ParamKind,
    /// Uniform slot, e.g. "p0.x", "p0.xy" or "p1".
    pub slot: &'static str,
    pub default: &'static [f32],
    pub min: Option<f32>,
    pub max: Option<f32>,
}

#[derive(Clone, Copy, Debug)]
pub struct TransitionPresetInfo {
    pub id: &'static str,
    pub name: &'static str,
    pub category: &'static str,
    /// The WGSL body: helpers plus `fn transition(uv: vec2f) -> vec4f`.
    pub source: &'static str,
    pub params: &'static [ParamInfo],
}

/// Splits a slot string into (vec4 index, component offset, component count).
pub(crate) fn parse_slot(slot: &str) -> (usize, usize, usize) {
    let (vector, components) = match slot.split_once('.') {
        Some((vector, components)) => (vector, Some(components)),
        None => (slot, None),
    };
    let index: usize = vector
        .strip_prefix('p')
        .unwrap_or_else(|| panic!("param slot '{slot}' must start with 'p'"))
        .parse()
        .unwrap_or_else(|_| panic!("param slot '{slot}' has a non numeric vector index"));
    let (offset, len) = match components {
        None => (0, 4),
        Some("x") => (0, 1),
        Some("y") => (1, 1),
        Some("z") => (2, 1),
        Some("w") => (3, 1),
        Some("xy") => (0, 2),
        Some("xyz") => (0, 3),
        Some("yz") => (1, 2),
        Some("zw") => (2, 2),
        Some(components) => panic!("param slot '{slot}' has unsupported components '{components}'"),
    };
    (index, offset, len)
}

pub(crate) fn write_slot(slots: &mut [[f32; 4]; 4], slot: &str, values: &[f32]) {
    let (index, offset, _) = parse_slot(slot);
    slots[index][offset..offset + values.len()].copy_from_slice(values);
}

pub(crate) fn read_slot<'a>(slots: &'a [[f32; 4]; 4], slot: &str) -> &'a [f32] {
    let (index, offset, len) = parse_slot(slot);
    &slots[index][offset..offset + len]
}

/// Packs defaults plus caller overrides into the four vec4 uniform slots.
pub(crate) fn pack_params(
    preset: &TransitionPresetInfo,
    params: &[(&str, &[f32])],
) -> Result<[[f32; 4]; 4], TransitionError> {
    let mut slots = [[0.0_f32; 4]; 4];
    for param in preset.params {
        if param.default.len() != param.kind.components() {
            return Err(TransitionError::InvalidParam {
                preset: preset.id.to_string(),
                param: param.name.to_string(),
                expected: param.kind.components(),
            });
        }
        if param.default.iter().any(|value| !value.is_finite()) {
            return Err(TransitionError::NonFiniteParam {
                preset: preset.id.to_string(),
                param: param.name.to_string(),
            });
        }
        write_slot(&mut slots, param.slot, param.default);
    }
    for &(name, values) in params {
        let Some(param) = preset.params.iter().find(|param| param.name == name) else {
            return Err(TransitionError::UnknownParam {
                preset: preset.id.to_string(),
                param: name.to_string(),
            });
        };
        if values.len() != param.kind.components() {
            return Err(TransitionError::InvalidParam {
                preset: preset.id.to_string(),
                param: name.to_string(),
                expected: param.kind.components(),
            });
        }
        if values.iter().any(|value| !value.is_finite()) {
            return Err(TransitionError::NonFiniteParam {
                preset: preset.id.to_string(),
                param: name.to_string(),
            });
        }
        write_slot(&mut slots, param.slot, values);
    }
    Ok(slots)
}

pub const TRANSITION_PRESETS: &[TransitionPresetInfo] = &[
    TransitionPresetInfo {
        id: "fade",
        name: "Fade",
        category: "basic",
        source: include_str!("../shaders/transitions/fade.wgsl"),
        params: &[],
    },
    TransitionPresetInfo {
        id: "fade-color",
        name: "Fade to colour",
        category: "basic",
        source: include_str!("../shaders/transitions/fade-color.wgsl"),
        params: &[
            ParamInfo {
                name: "color",
                kind: ParamKind::Vec4,
                slot: "p0",
                default: &[0.0, 0.0, 0.0, 1.0],
                min: None,
                max: None,
            },
            ParamInfo {
                name: "colorPhase",
                kind: ParamKind::Float,
                slot: "p1.x",
                default: &[0.4],
                min: Some(0.0),
                max: Some(1.0),
            },
        ],
    },
    TransitionPresetInfo {
        id: "fade-grayscale",
        name: "Fade through grey",
        category: "basic",
        source: include_str!("../shaders/transitions/fade-grayscale.wgsl"),
        params: &[ParamInfo {
            name: "intensity",
            kind: ParamKind::Float,
            slot: "p0.x",
            default: &[0.3],
            min: Some(0.0),
            max: Some(1.0),
        }],
    },
    TransitionPresetInfo {
        id: "push",
        name: "Push",
        category: "slide",
        source: include_str!("../shaders/transitions/push.wgsl"),
        params: &[ParamInfo {
            name: "direction",
            kind: ParamKind::Vec2,
            slot: "p0.xy",
            default: &[0.0, 1.0],
            min: None,
            max: None,
        }],
    },
    TransitionPresetInfo {
        id: "wipe",
        name: "Wipe",
        category: "wipe",
        source: include_str!("../shaders/transitions/wipe.wgsl"),
        params: &[
            ParamInfo {
                name: "direction",
                kind: ParamKind::Vec2,
                slot: "p0.xy",
                default: &[1.0, -1.0],
                min: None,
                max: None,
            },
            ParamInfo {
                name: "smoothness",
                kind: ParamKind::Float,
                slot: "p0.z",
                default: &[0.5],
                min: None,
                max: None,
            },
        ],
    },
    TransitionPresetInfo {
        id: "push-eased",
        name: "Push (eased)",
        category: "slide",
        source: include_str!("../shaders/transitions/push-eased.wgsl"),
        params: &[ParamInfo {
            name: "direction",
            kind: ParamKind::Vec2,
            slot: "p0.xy",
            default: &[0.0, 1.0],
            min: None,
            max: None,
        }],
    },
    TransitionPresetInfo {
        id: "circle-open",
        name: "Circle open",
        category: "shape",
        source: include_str!("../shaders/transitions/circle-open.wgsl"),
        params: &[
            ParamInfo {
                name: "smoothness",
                kind: ParamKind::Float,
                slot: "p0.x",
                default: &[0.3],
                min: None,
                max: None,
            },
            ParamInfo {
                name: "opening",
                kind: ParamKind::Float,
                slot: "p0.y",
                default: &[1.0],
                min: None,
                max: None,
            },
        ],
    },
    TransitionPresetInfo {
        id: "radial-wipe",
        name: "Clock wipe",
        category: "wipe",
        source: include_str!("../shaders/transitions/radial-wipe.wgsl"),
        params: &[ParamInfo {
            name: "smoothness",
            kind: ParamKind::Float,
            slot: "p0.x",
            default: &[1.0],
            min: None,
            max: None,
        }],
    },
    TransitionPresetInfo {
        id: "simple-zoom",
        name: "Zoom in",
        category: "zoom",
        source: include_str!("../shaders/transitions/simple-zoom.wgsl"),
        params: &[ParamInfo {
            name: "zoom_quickness",
            kind: ParamKind::Float,
            slot: "p0.x",
            default: &[0.8],
            min: Some(0.2),
            max: Some(1.0),
        }],
    },
    TransitionPresetInfo {
        id: "cross-zoom",
        name: "Zoom blur",
        category: "zoom",
        source: include_str!("../shaders/transitions/cross-zoom.wgsl"),
        params: &[ParamInfo {
            name: "strength",
            kind: ParamKind::Float,
            slot: "p0.x",
            default: &[0.4],
            min: Some(0.0),
            max: Some(1.0),
        }],
    },
    TransitionPresetInfo {
        id: "pixelize",
        name: "Pixelate",
        category: "stylised",
        source: include_str!("../shaders/transitions/pixelize.wgsl"),
        params: &[
            ParamInfo {
                name: "squaresMin",
                kind: ParamKind::Vec2,
                slot: "p0.xy",
                default: &[20.0, 20.0],
                min: None,
                max: None,
            },
            ParamInfo {
                name: "steps",
                kind: ParamKind::Float,
                slot: "p0.z",
                default: &[50.0],
                min: None,
                max: None,
            },
        ],
    },
    TransitionPresetInfo {
        id: "dreamy",
        name: "Dreamy",
        category: "stylised",
        source: include_str!("../shaders/transitions/dreamy.wgsl"),
        params: &[],
    },
    TransitionPresetInfo {
        id: "push-scaled",
        name: "Push and shrink",
        category: "slide",
        source: include_str!("../shaders/transitions/push-scaled.wgsl"),
        params: &[
            ParamInfo {
                name: "direction",
                kind: ParamKind::Vec2,
                slot: "p0.xy",
                default: &[0.0, 1.0],
                min: None,
                max: None,
            },
            ParamInfo {
                name: "scale",
                kind: ParamKind::Float,
                slot: "p0.z",
                default: &[0.7],
                min: None,
                max: None,
            },
        ],
    },
    TransitionPresetInfo {
        id: "push-warp",
        name: "Warp slide",
        category: "slide",
        source: include_str!("../shaders/transitions/push-warp.wgsl"),
        params: &[
            ParamInfo {
                name: "smoothness",
                kind: ParamKind::Float,
                slot: "p0.x",
                default: &[0.1],
                min: None,
                max: None,
            },
            ParamInfo {
                name: "direction",
                kind: ParamKind::Vec2,
                slot: "p0.yz",
                default: &[-1.0, 1.0],
                min: None,
                max: None,
            },
        ],
    },
    TransitionPresetInfo {
        id: "zoom-out",
        name: "Zoom out",
        category: "zoom",
        source: include_str!("../shaders/transitions/zoom-out.wgsl"),
        params: &[
            ParamInfo {
                name: "zoom_quickness",
                kind: ParamKind::Float,
                slot: "p0.x",
                default: &[0.8],
                min: Some(0.2),
                max: Some(1.0),
            },
            ParamInfo {
                name: "fade",
                kind: ParamKind::Float,
                slot: "p0.y",
                default: &[1.0],
                min: Some(0.0),
                max: Some(1.0),
            },
        ],
    },
    TransitionPresetInfo {
        id: "dreamy-zoom",
        name: "Dreamy zoom",
        category: "zoom",
        source: include_str!("../shaders/transitions/dreamy-zoom.wgsl"),
        params: &[
            ParamInfo {
                name: "rotation",
                kind: ParamKind::Float,
                slot: "p0.x",
                default: &[6.0],
                min: None,
                max: None,
            },
            ParamInfo {
                name: "scale",
                kind: ParamKind::Float,
                slot: "p0.y",
                default: &[1.2],
                min: None,
                max: None,
            },
        ],
    },
    TransitionPresetInfo {
        id: "zoom-circles",
        name: "Zoom circles",
        category: "zoom",
        source: include_str!("../shaders/transitions/zoom-circles.wgsl"),
        params: &[],
    },
    TransitionPresetInfo {
        id: "doorway",
        name: "Doorway",
        category: "3d",
        source: include_str!("../shaders/transitions/doorway.wgsl"),
        params: &[
            ParamInfo {
                name: "reflection",
                kind: ParamKind::Float,
                slot: "p0.x",
                default: &[0.4],
                min: Some(0.0),
                max: Some(1.0),
            },
            ParamInfo {
                name: "perspective",
                kind: ParamKind::Float,
                slot: "p0.y",
                default: &[0.4],
                min: Some(0.0),
                max: Some(1.0),
            },
            ParamInfo {
                name: "depth",
                kind: ParamKind::Float,
                slot: "p0.z",
                default: &[3.0],
                min: Some(1.0),
                max: Some(10.0),
            },
        ],
    },
    TransitionPresetInfo {
        id: "cube",
        name: "Cube",
        category: "3d",
        source: include_str!("../shaders/transitions/cube.wgsl"),
        params: &[
            ParamInfo {
                name: "persp",
                kind: ParamKind::Float,
                slot: "p0.x",
                default: &[0.7],
                min: Some(0.0),
                max: Some(1.0),
            },
            ParamInfo {
                name: "unzoom",
                kind: ParamKind::Float,
                slot: "p0.y",
                default: &[0.3],
                min: Some(0.0),
                max: Some(1.0),
            },
            ParamInfo {
                name: "reflection",
                kind: ParamKind::Float,
                slot: "p0.z",
                default: &[0.4],
                min: Some(0.0),
                max: Some(1.0),
            },
            ParamInfo {
                name: "floating",
                kind: ParamKind::Float,
                slot: "p0.w",
                default: &[3.0],
                min: Some(0.0),
                max: Some(20.0),
            },
            ParamInfo {
                name: "shading",
                kind: ParamKind::Float,
                slot: "p1.x",
                default: &[0.5],
                min: Some(0.0),
                max: Some(1.0),
            },
        ],
    },
    TransitionPresetInfo {
        id: "swirl",
        name: "Swirl",
        category: "stylised",
        source: include_str!("../shaders/transitions/swirl.wgsl"),
        params: &[
            ParamInfo {
                name: "strength",
                kind: ParamKind::Float,
                slot: "p0.x",
                default: &[1.0],
                min: Some(-3.0),
                max: Some(3.0),
            },
            ParamInfo {
                name: "radius",
                kind: ParamKind::Float,
                slot: "p0.y",
                default: &[0.9],
                min: Some(0.1),
                max: Some(2.0),
            },
            ParamInfo {
                name: "center",
                kind: ParamKind::Vec2,
                slot: "p0.zw",
                default: &[0.5, 0.5],
                min: None,
                max: None,
            },
        ],
    },
    TransitionPresetInfo {
        id: "ripple",
        name: "Ripple",
        category: "stylised",
        source: include_str!("../shaders/transitions/ripple.wgsl"),
        params: &[
            ParamInfo {
                name: "amplitude",
                kind: ParamKind::Float,
                slot: "p0.x",
                default: &[100.0],
                min: None,
                max: None,
            },
            ParamInfo {
                name: "speed",
                kind: ParamKind::Float,
                slot: "p0.y",
                default: &[50.0],
                min: None,
                max: None,
            },
        ],
    },
    TransitionPresetInfo {
        id: "mosaic",
        name: "Mosaic",
        category: "shape",
        source: include_str!("../shaders/transitions/mosaic.wgsl"),
        params: &[
            ParamInfo {
                name: "endx",
                kind: ParamKind::Float,
                slot: "p0.x",
                default: &[2.0],
                min: None,
                max: None,
            },
            ParamInfo {
                name: "endy",
                kind: ParamKind::Float,
                slot: "p0.y",
                default: &[-1.0],
                min: None,
                max: None,
            },
        ],
    },
    TransitionPresetInfo {
        id: "window-slices",
        name: "Window slices",
        category: "shape",
        source: include_str!("../shaders/transitions/window-slices.wgsl"),
        params: &[
            ParamInfo {
                name: "count",
                kind: ParamKind::Float,
                slot: "p0.x",
                default: &[10.0],
                min: None,
                max: None,
            },
            ParamInfo {
                name: "smoothness",
                kind: ParamKind::Float,
                slot: "p0.y",
                default: &[0.5],
                min: None,
                max: None,
            },
        ],
    },
    TransitionPresetInfo {
        id: "random-squares",
        name: "Random squares",
        category: "shape",
        source: include_str!("../shaders/transitions/random-squares.wgsl"),
        params: &[
            ParamInfo {
                name: "size",
                kind: ParamKind::Vec2,
                slot: "p0.xy",
                default: &[10.0, 10.0],
                min: None,
                max: None,
            },
            ParamInfo {
                name: "smoothness",
                kind: ParamKind::Float,
                slot: "p0.z",
                default: &[0.5],
                min: None,
                max: None,
            },
        ],
    },
    TransitionPresetInfo {
        id: "polka-dots",
        name: "Polka dots",
        category: "shape",
        source: include_str!("../shaders/transitions/polka-dots.wgsl"),
        params: &[
            ParamInfo {
                name: "dots",
                kind: ParamKind::Float,
                slot: "p0.x",
                default: &[20.0],
                min: None,
                max: None,
            },
            ParamInfo {
                name: "center",
                kind: ParamKind::Vec2,
                slot: "p0.yz",
                default: &[0.0, 0.0],
                min: None,
                max: None,
            },
        ],
    },
    TransitionPresetInfo {
        id: "kaleidoscope",
        name: "Kaleidoscope",
        category: "stylised",
        source: include_str!("../shaders/transitions/kaleidoscope.wgsl"),
        params: &[
            ParamInfo {
                name: "speed",
                kind: ParamKind::Float,
                slot: "p0.x",
                default: &[1.0],
                min: None,
                max: None,
            },
            ParamInfo {
                name: "angle",
                kind: ParamKind::Float,
                slot: "p0.y",
                default: &[1.0],
                min: None,
                max: None,
            },
            ParamInfo {
                name: "power",
                kind: ParamKind::Float,
                slot: "p0.z",
                default: &[1.5],
                min: None,
                max: None,
            },
        ],
    },
    TransitionPresetInfo {
        id: "morph",
        name: "Morph",
        category: "stylised",
        source: include_str!("../shaders/transitions/morph.wgsl"),
        params: &[ParamInfo {
            name: "strength",
            kind: ParamKind::Float,
            slot: "p0.x",
            default: &[0.1],
            min: None,
            max: None,
        }],
    },
    TransitionPresetInfo {
        id: "cross-warp",
        name: "Cross warp",
        category: "stylised",
        source: include_str!("../shaders/transitions/cross-warp.wgsl"),
        params: &[],
    },
    TransitionPresetInfo {
        id: "burn",
        name: "Burn through",
        category: "stylised",
        source: include_str!("../shaders/transitions/burn.wgsl"),
        params: &[ParamInfo {
            name: "burnColor",
            kind: ParamKind::Vec3,
            slot: "p0.xyz",
            default: &[1.0, 0.5, 0.0],
            min: None,
            max: None,
        }],
    },
    TransitionPresetInfo {
        id: "swap",
        name: "Swap",
        category: "3d",
        source: include_str!("../shaders/transitions/swap.wgsl"),
        params: &[
            ParamInfo {
                name: "reflection",
                kind: ParamKind::Float,
                slot: "p0.x",
                default: &[0.4],
                min: None,
                max: None,
            },
            ParamInfo {
                name: "perspective",
                kind: ParamKind::Float,
                slot: "p0.y",
                default: &[0.2],
                min: None,
                max: None,
            },
            ParamInfo {
                name: "depth",
                kind: ParamKind::Float,
                slot: "p0.z",
                default: &[3.0],
                min: None,
                max: None,
            },
        ],
    },
    TransitionPresetInfo {
        id: "squeeze",
        name: "Squeeze",
        category: "slide",
        source: include_str!("../shaders/transitions/squeeze.wgsl"),
        params: &[ParamInfo {
            name: "colorSeparation",
            kind: ParamKind::Float,
            slot: "p0.x",
            default: &[0.04],
            min: None,
            max: None,
        }],
    },
    TransitionPresetInfo {
        id: "fly-eye",
        name: "Fly eye",
        category: "stylised",
        source: include_str!("../shaders/transitions/fly-eye.wgsl"),
        params: &[
            ParamInfo {
                name: "size",
                kind: ParamKind::Float,
                slot: "p0.x",
                default: &[0.04],
                min: None,
                max: None,
            },
            ParamInfo {
                name: "zoom",
                kind: ParamKind::Float,
                slot: "p0.y",
                default: &[50.0],
                min: None,
                max: None,
            },
            ParamInfo {
                name: "colorSeparation",
                kind: ParamKind::Float,
                slot: "p0.z",
                default: &[0.3],
                min: None,
                max: None,
            },
        ],
    },
    TransitionPresetInfo {
        id: "whip-pan",
        name: "Whip pan",
        category: "slide",
        source: include_str!("../shaders/transitions/whip-pan.wgsl"),
        params: &[
            ParamInfo {
                name: "direction",
                kind: ParamKind::Vec2,
                slot: "p0.xy",
                default: &[-1.0, 0.0],
                min: None,
                max: None,
            },
            ParamInfo {
                name: "blur",
                kind: ParamKind::Float,
                slot: "p0.z",
                default: &[0.4],
                min: Some(0.0),
                max: Some(1.0),
            },
        ],
    },
    TransitionPresetInfo {
        id: "whip-spin",
        name: "Whip spin",
        category: "slide",
        source: include_str!("../shaders/transitions/whip-spin.wgsl"),
        params: &[
            ParamInfo {
                name: "turns",
                kind: ParamKind::Float,
                slot: "p0.x",
                default: &[1.0],
                min: Some(-3.0),
                max: Some(3.0),
            },
            ParamInfo {
                name: "blur",
                kind: ParamKind::Float,
                slot: "p0.y",
                default: &[0.5],
                min: Some(0.0),
                max: Some(1.0),
            },
            ParamInfo {
                name: "chroma",
                kind: ParamKind::Float,
                slot: "p0.z",
                default: &[0.6],
                min: Some(0.0),
                max: Some(1.0),
            },
            ParamInfo {
                name: "zoom",
                kind: ParamKind::Float,
                slot: "p0.w",
                default: &[0.25],
                min: Some(0.0),
                max: Some(1.0),
            },
        ],
    },
    TransitionPresetInfo {
        id: "whip-tilt",
        name: "Whip tilt",
        category: "slide",
        source: include_str!("../shaders/transitions/whip-tilt.wgsl"),
        params: &[
            ParamInfo {
                name: "down",
                kind: ParamKind::Float,
                slot: "p0.x",
                default: &[0.0],
                min: None,
                max: None,
            },
            ParamInfo {
                name: "blur",
                kind: ParamKind::Float,
                slot: "p0.y",
                default: &[0.5],
                min: Some(0.0),
                max: Some(1.0),
            },
            ParamInfo {
                name: "chroma",
                kind: ParamKind::Float,
                slot: "p0.z",
                default: &[0.5],
                min: Some(0.0),
                max: Some(1.0),
            },
            ParamInfo {
                name: "perspective",
                kind: ParamKind::Float,
                slot: "p0.w",
                default: &[0.7],
                min: Some(0.0),
                max: Some(1.0),
            },
        ],
    },
    TransitionPresetInfo {
        id: "bounce",
        name: "Bounce",
        category: "slide",
        source: include_str!("../shaders/transitions/bounce.wgsl"),
        params: &[
            ParamInfo {
                name: "shadow_colour",
                kind: ParamKind::Vec4,
                slot: "p0",
                default: &[0.0, 0.0, 0.0, 0.6],
                min: None,
                max: None,
            },
            ParamInfo {
                name: "shadow_height",
                kind: ParamKind::Float,
                slot: "p1.x",
                default: &[0.075],
                min: Some(0.01),
                max: Some(0.5),
            },
            ParamInfo {
                name: "bounces",
                kind: ParamKind::Float,
                slot: "p1.y",
                default: &[3.0],
                min: Some(1.0),
                max: Some(10.0),
            },
        ],
    },
    TransitionPresetInfo {
        id: "zoom-in-out",
        name: "Zoom in and out",
        category: "zoom",
        source: include_str!("../shaders/transitions/zoom-in-out.wgsl"),
        params: &[],
    },
    TransitionPresetInfo {
        id: "rotate-scale-fade",
        name: "Spin zoom",
        category: "zoom",
        source: include_str!("../shaders/transitions/rotate-scale-fade.wgsl"),
        params: &[
            ParamInfo {
                name: "center",
                kind: ParamKind::Vec2,
                slot: "p0.xy",
                default: &[0.5, 0.5],
                min: None,
                max: None,
            },
            ParamInfo {
                name: "rotations",
                kind: ParamKind::Float,
                slot: "p0.z",
                default: &[1.0],
                min: None,
                max: None,
            },
            ParamInfo {
                name: "scale",
                kind: ParamKind::Float,
                slot: "p0.w",
                default: &[8.0],
                min: None,
                max: None,
            },
            ParamInfo {
                name: "backColor",
                kind: ParamKind::Vec4,
                slot: "p1",
                default: &[0.15, 0.15, 0.15, 1.0],
                min: None,
                max: None,
            },
        ],
    },
    TransitionPresetInfo {
        id: "simple-flip",
        name: "Flip",
        category: "3d",
        source: include_str!("../shaders/transitions/simple-flip.wgsl"),
        params: &[],
    },
    TransitionPresetInfo {
        id: "grid-flip",
        name: "Grid flip",
        category: "3d",
        source: include_str!("../shaders/transitions/grid-flip.wgsl"),
        params: &[
            ParamInfo {
                name: "size",
                kind: ParamKind::Ivec2,
                slot: "p0.xy",
                default: &[4.0, 4.0],
                min: None,
                max: None,
            },
            ParamInfo {
                name: "pause",
                kind: ParamKind::Float,
                slot: "p0.z",
                default: &[0.1],
                min: Some(0.0),
                max: Some(0.4),
            },
            ParamInfo {
                name: "dividerWidth",
                kind: ParamKind::Float,
                slot: "p0.w",
                default: &[0.05],
                min: Some(0.0),
                max: Some(0.4),
            },
            ParamInfo {
                name: "bgcolor",
                kind: ParamKind::Vec4,
                slot: "p1",
                default: &[0.0, 0.0, 0.0, 1.0],
                min: None,
                max: None,
            },
            ParamInfo {
                name: "randomness",
                kind: ParamKind::Float,
                slot: "p2.x",
                default: &[0.1],
                min: Some(0.0),
                max: Some(1.0),
            },
        ],
    },
    TransitionPresetInfo {
        id: "page-curl",
        name: "Page curl",
        category: "3d",
        source: include_str!("../shaders/transitions/page-curl.wgsl"),
        params: &[],
    },
    TransitionPresetInfo {
        id: "window-blinds",
        name: "Blinds",
        category: "wipe",
        source: include_str!("../shaders/transitions/window-blinds.wgsl"),
        params: &[],
    },
    TransitionPresetInfo {
        id: "wind",
        name: "Wind",
        category: "wipe",
        source: include_str!("../shaders/transitions/wind.wgsl"),
        params: &[
            ParamInfo {
                name: "size",
                kind: ParamKind::Float,
                slot: "p0.x",
                default: &[0.2],
                min: Some(0.0),
                max: Some(1.0),
            },
            ParamInfo {
                name: "reversed",
                kind: ParamKind::Float,
                slot: "p0.y",
                default: &[0.0],
                min: None,
                max: None,
            },
        ],
    },
    TransitionPresetInfo {
        id: "clock-wipe",
        name: "Clock wipe",
        category: "wipe",
        source: include_str!("../shaders/transitions/clock-wipe.wgsl"),
        params: &[ParamInfo {
            name: "startingAngle",
            kind: ParamKind::Float,
            slot: "p0.x",
            default: &[90.0],
            min: Some(0.0),
            max: Some(360.0),
        }],
    },
    TransitionPresetInfo {
        id: "heart-wipe",
        name: "Heart",
        category: "shape",
        source: include_str!("../shaders/transitions/heart-wipe.wgsl"),
        params: &[
            ParamInfo {
                name: "center",
                kind: ParamKind::Vec2,
                slot: "p0.xy",
                default: &[0.5, 0.5],
                min: None,
                max: None,
            },
            ParamInfo {
                name: "smoothness",
                kind: ParamKind::Float,
                slot: "p0.z",
                default: &[0.006],
                min: Some(0.0),
                max: Some(0.1),
            },
            ParamInfo {
                name: "pulse",
                kind: ParamKind::Float,
                slot: "p0.w",
                default: &[0.5],
                min: Some(0.0),
                max: Some(1.0),
            },
            ParamInfo {
                name: "glowColor",
                kind: ParamKind::Vec3,
                slot: "p1.xyz",
                default: &[1.0, 0.85, 0.9],
                min: None,
                max: None,
            },
            ParamInfo {
                name: "glow",
                kind: ParamKind::Float,
                slot: "p1.w",
                default: &[0.3],
                min: Some(0.0),
                max: Some(1.0),
            },
        ],
    },
    TransitionPresetInfo {
        id: "star-wipe",
        name: "Star",
        category: "shape",
        source: include_str!("../shaders/transitions/star-wipe.wgsl"),
        params: &[
            ParamInfo {
                name: "border_thickness",
                kind: ParamKind::Float,
                slot: "p0.x",
                default: &[0.01],
                min: None,
                max: None,
            },
            ParamInfo {
                name: "star_rotation",
                kind: ParamKind::Float,
                slot: "p0.y",
                default: &[0.75],
                min: None,
                max: None,
            },
            ParamInfo {
                name: "border_color",
                kind: ParamKind::Vec4,
                slot: "p1",
                default: &[1.0, 1.0, 1.0, 1.0],
                min: None,
                max: None,
            },
            ParamInfo {
                name: "star_center",
                kind: ParamKind::Vec2,
                slot: "p2.xy",
                default: &[0.5, 0.5],
                min: None,
                max: None,
            },
        ],
    },
    TransitionPresetInfo {
        id: "diamond-wipe",
        name: "Diamond",
        category: "shape",
        source: include_str!("../shaders/transitions/diamond-wipe.wgsl"),
        params: &[
            ParamInfo {
                name: "center",
                kind: ParamKind::Vec2,
                slot: "p0.xy",
                default: &[0.5, 0.5],
                min: None,
                max: None,
            },
            ParamInfo {
                name: "smoothness",
                kind: ParamKind::Float,
                slot: "p0.z",
                default: &[0.03],
                min: Some(0.0),
                max: Some(0.5),
            },
        ],
    },
    TransitionPresetInfo {
        id: "hexagonalize",
        name: "Hexagons",
        category: "shape",
        source: include_str!("../shaders/transitions/hexagonalize.wgsl"),
        params: &[
            ParamInfo {
                name: "steps",
                kind: ParamKind::Float,
                slot: "p0.x",
                default: &[50.0],
                min: None,
                max: None,
            },
            ParamInfo {
                name: "horizontalHexagons",
                kind: ParamKind::Float,
                slot: "p0.y",
                default: &[20.0],
                min: None,
                max: None,
            },
        ],
    },
    TransitionPresetInfo {
        id: "glitch-memories",
        name: "Glitch",
        category: "stylised",
        source: include_str!("../shaders/transitions/glitch-memories.wgsl"),
        params: &[],
    },
    TransitionPresetInfo {
        id: "film-burn",
        name: "Film burn",
        category: "stylised",
        source: include_str!("../shaders/transitions/film-burn.wgsl"),
        params: &[ParamInfo {
            name: "Seed",
            kind: ParamKind::Float,
            slot: "p0.x",
            default: &[2.31],
            min: None,
            max: None,
        }],
    },
    TransitionPresetInfo {
        id: "light-streaks",
        name: "Light streaks",
        category: "stylised",
        source: include_str!("../shaders/transitions/light-streaks.wgsl"),
        params: &[
            ParamInfo {
                name: "reach",
                kind: ParamKind::Float,
                slot: "p0.x",
                default: &[0.6],
                min: Some(0.0),
                max: Some(2.0),
            },
            ParamInfo {
                name: "threshold",
                kind: ParamKind::Float,
                slot: "p0.y",
                default: &[0.7],
                min: Some(0.0),
                max: Some(1.0),
            },
            ParamInfo {
                name: "intensity",
                kind: ParamKind::Float,
                slot: "p0.z",
                default: &[1.5],
                min: Some(0.0),
                max: Some(4.0),
            },
            ParamInfo {
                name: "tint",
                kind: ParamKind::Vec3,
                slot: "p1.xyz",
                default: &[0.45, 0.7, 1.0],
                min: None,
                max: None,
            },
            ParamInfo {
                name: "blur",
                kind: ParamKind::Float,
                slot: "p1.w",
                default: &[0.1],
                min: Some(0.0),
                max: Some(0.5),
            },
            ParamInfo {
                name: "vertical",
                kind: ParamKind::Float,
                slot: "p2.x",
                default: &[0.0],
                min: None,
                max: None,
            },
        ],
    },
    TransitionPresetInfo {
        id: "tv-off",
        name: "TV off",
        category: "stylised",
        source: include_str!("../shaders/transitions/tv-off.wgsl"),
        params: &[
            ParamInfo {
                name: "color",
                kind: ParamKind::Vec4,
                slot: "p0",
                default: &[0.0, 0.0, 0.0, 1.0],
                min: None,
                max: None,
            },
            ParamInfo {
                name: "glow",
                kind: ParamKind::Float,
                slot: "p1.x",
                default: &[1.0],
                min: Some(0.0),
                max: Some(2.0),
            },
        ],
    },
];
