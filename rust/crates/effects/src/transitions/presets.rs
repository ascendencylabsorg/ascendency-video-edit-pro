use super::pipeline::TransitionError;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ParamKind {
    Float,
    Vec2,
    Vec4,
}

impl ParamKind {
    pub fn components(self) -> usize {
        match self {
            Self::Float => 1,
            Self::Vec2 => 2,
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
];
