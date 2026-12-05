use super::*;
use crate::transitions::presets::parse_slot;

const GRID: [f32; 5] = [0.1, 0.3, 0.5, 0.7, 0.9];

fn from_field(uv: [f32; 2]) -> [f32; 4] {
    [uv[0], uv[1], 0.25, 1.0]
}

fn to_field(uv: [f32; 2]) -> [f32; 4] {
    [1.0 - uv[0], 0.5, uv[1], 1.0]
}

fn reference_at(preset_id: &str, uv: [f32; 2], progress: f32) -> [f32; 4] {
    reference::evaluate(preset_id, uv, progress, 1.0, &[], &from_field, &to_field)
        .unwrap_or_else(|| panic!("{preset_id} has no reference implementation"))
}

fn preset(preset_id: &str) -> &'static TransitionPresetInfo {
    TRANSITION_PRESETS
        .iter()
        .find(|preset| preset.id == preset_id)
        .unwrap_or_else(|| panic!("missing preset '{preset_id}'"))
}

#[test]
fn registry_has_the_ordered_stage_one_presets() {
    let expected = [
        ("fade", "Fade", "basic"),
        ("fade-color", "Fade to colour", "basic"),
        ("fade-grayscale", "Fade through grey", "basic"),
        ("push", "Push", "slide"),
        ("wipe", "Wipe", "wipe"),
        ("push-eased", "Push (eased)", "slide"),
        ("circle-open", "Circle open", "shape"),
        ("radial-wipe", "Radial wipe", "wipe"),
        ("simple-zoom", "Zoom in", "zoom"),
        ("cross-zoom", "Zoom blur", "zoom"),
        ("pixelize", "Pixelate", "glitch"),
        ("dreamy", "Dreamy", "stylised"),
        ("push-scaled", "Push and shrink", "slide"),
        ("push-warp", "Warp slide", "slide"),
        ("zoom-out", "Zoom out", "zoom"),
        ("dreamy-zoom", "Dreamy zoom", "zoom"),
        ("zoom-circles", "Zoom circles", "zoom"),
        ("doorway", "Doorway", "3d"),
        ("cube", "Cube", "3d"),
        ("swirl", "Swirl", "stylised"),
        ("ripple", "Ripple", "stylised"),
        ("mosaic", "Mosaic", "shape"),
        ("window-slices", "Window slices", "shape"),
        ("random-squares", "Random squares", "shape"),
        ("polka-dots", "Polka dots", "shape"),
        ("kaleidoscope", "Kaleidoscope", "stylised"),
        ("morph", "Morph", "stylised"),
        ("cross-warp", "Cross warp", "stylised"),
        ("burn", "Burn through", "light"),
        ("swap", "Swap", "3d"),
        ("squeeze", "Squeeze", "slide"),
        ("fly-eye", "Fly eye", "stylised"),
        ("whip-pan", "Whip pan", "camera"),
        ("whip-spin", "Whip spin", "camera"),
        ("whip-tilt", "Whip tilt", "camera"),
        ("bounce", "Bounce", "slide"),
        ("zoom-in-out", "Zoom in and out", "zoom"),
        ("rotate-scale-fade", "Spin zoom", "zoom"),
        ("simple-flip", "Flip", "3d"),
        ("grid-flip", "Grid flip", "3d"),
        ("page-curl", "Page curl", "3d"),
        ("window-blinds", "Blinds", "wipe"),
        ("wind", "Wind", "wipe"),
        ("clock-wipe", "Clock wipe", "wipe"),
        ("heart-wipe", "Heart", "shape"),
        ("star-wipe", "Star", "shape"),
        ("diamond-wipe", "Diamond", "shape"),
        ("hexagonalize", "Hexagons", "shape"),
        ("glitch-memories", "Glitch", "glitch"),
        ("film-burn", "Film burn", "light"),
        ("light-streaks", "Light streaks", "light"),
        ("tv-off", "TV off", "glitch"),
        ("camera-shake", "Shake", "camera"),
        ("defocus-blur", "Blur", "basic"),
        ("flash-fade", "Flash", "light"),
        ("glitch-displace", "Glitch blocks", "glitch"),
        ("overexposure", "Overexposure", "light"),
        ("shockwave", "Shockwave", "stylised"),
        ("motion-blur-slide", "Motion blur", "slide"),
        ("barn-door", "Barn door", "wipe"),
    ];
    let actual: Vec<(&str, &str, &str)> = TRANSITION_PRESETS
        .iter()
        .map(|preset| (preset.id, preset.name, preset.category))
        .collect();
    assert_eq!(actual, expected);
}

#[test]
fn transition_categories_are_known_and_names_unique() {
    const KNOWN_CATEGORIES: [&str; 10] = [
        "basic", "slide", "wipe", "zoom", "camera", "light", "glitch", "shape", "3d", "stylised",
    ];

    assert_eq!(
        TRANSITION_PRESETS.len(),
        60,
        "the preset count is unchanged"
    );

    let mut used_categories: Vec<&str> = Vec::new();
    let mut names: Vec<&str> = Vec::new();
    for preset in TRANSITION_PRESETS {
        assert!(
            KNOWN_CATEGORIES.contains(&preset.category),
            "{} has unknown category '{}'",
            preset.id,
            preset.category
        );
        if !used_categories.contains(&preset.category) {
            used_categories.push(preset.category);
        }
        assert!(
            !names.contains(&preset.name),
            "duplicate preset name '{}'",
            preset.name
        );
        names.push(preset.name);
    }

    assert!(
        used_categories.len() >= 10,
        "expected at least 10 distinct categories, found {}: {:?}",
        used_categories.len(),
        used_categories
    );
}

#[test]
fn grid_flip_tile_size_is_an_integer_vector() {
    let size = preset("grid-flip")
        .params
        .iter()
        .find(|param| param.name == "size")
        .expect("grid-flip has a size parameter");
    assert_eq!(size.kind, ParamKind::Ivec2);
    assert_eq!(size.kind.components(), 2);
    assert_eq!(size.default, &[4.0, 4.0]);
    assert!(
        size.default.iter().all(|value| value.fract() == 0.0),
        "ivec2 defaults must be whole numbers"
    );
}

#[test]
fn every_transition_shader_validates() {
    assert_eq!(
        TRANSITION_PRESETS.len(),
        60,
        "all stage one presets are validated"
    );
    for preset in TRANSITION_PRESETS {
        let source = assemble_shader(preset.source);
        let module = naga::front::wgsl::parse_str(&source)
            .unwrap_or_else(|error| panic!("{}: {}", preset.id, error.emit_to_string(&source)));
        naga::valid::Validator::new(
            naga::valid::ValidationFlags::all(),
            naga::valid::Capabilities::all(),
        )
        .validate(&module)
        .unwrap_or_else(|error| panic!("{}: {error}", preset.id));
    }
}

/// An endpoint the original's own maths does not reproduce exactly, with the reason, the worst
/// channel error measured over the compared grid points, and any grid points it leaves undefined.
struct EndpointException {
    id: &'static str,
    progress: f32,
    reason: &'static str,
    /// The worst channel error measured over the compared grid points.
    worst_error: f32,
    /// The tolerance the comparison uses; `None` would skip the endpoint outright.
    tolerance: Option<f32>,
    /// Grid points where the original is undefined (it divides 0 by 0); never compared.
    undefined: &'static [[f32; 2]],
}

/// The endpoints that deviate from the single frame, and nothing else. Every other ported formula
/// lands on the outgoing frame at progress 0 and the incoming frame at progress 1 to within 1e-4:
/// - cross-zoom averages 41 taps of the same frame, so its rounding cancels (measured 0).
/// - pixelize is exact: min(progress, 1 - progress) is 0 at both endpoints, so the pixel step is 0.
/// - fade-color and fade-grayscale are exact: their inner smoothstep phases reach 1 exactly.
/// - cube, doorway (at progress 1), swap, mosaic and burn reach their exact images: their floor,
///   reflection and threshold terms all vanish at the endpoints.
/// - the B5 motion-blur presets (whip-pan, whip-spin, whip-tilt) collapse to a single tap at both
///   endpoints (their shutter and blur lengths are 0), so every tap reads the same frame.
/// - bounce, zoom-in-out, simple-flip, window-blinds, wind, page-curl and hexagonalize are exact:
///   their outward steps, easing zeros and the page curl's outside-the-cylinder branch land on the
///   outgoing/incoming frame without filtering at progress 0 and 1.
/// - glitch-memories, film-burn, light-streaks and tv-off are exact at both endpoints: the first
///   three scale their noise and glow terms by smoothstep(0, 0.05, progress), (1 - progress) and
///   sin(progress * PI), which are 0 there, and tv-off's radius, fade and white terms are 0 at
///   t = 0, which its own soft edge places outside the picture.
/// - heart-wipe and star-wipe are exact: the heart's scale is 0 at progress 0 and its edge is past
///   the frame at progress 1, and the star's border is only entered at progress > 0.
/// - the B6 hash presets need no entry: camera-shake multiplies its jolt offset and roll by
///   envelope(progress), glitch-displace weights its displaced samples by smoothstep and ease1
///   phases that are 0 or 1 at the endpoints, shockwave's old mask and rim glow are 0 there, and
///   motion-blur-slide's blur length is exp(-5) - exp(-5) = 0, so each port lands on the frame
///   (measured worst errors: 6.0e-8, 0, 0 and 2.4e-7). Their hashes only move the mid-transition
///   frames, which is why they are endpoint-only in the native GPU test.
const ENDPOINT_EXCEPTIONS: &[EndpointException] = &[
    EndpointException {
        id: "doorway",
        progress: 0.0,
        reason: "the two leaves meet exactly on the hinge line x = 0.5, where the original's \
                 anti-aliasing term makes that one pixel a 50/50 mix of the leaf and the dark room \
                 behind it; the test grid samples the hinge itself, real pixels straddle it",
        worst_error: 0.25,
        tolerance: Some(0.26),
        undefined: &[],
    },
    EndpointException {
        id: "squeeze",
        progress: 1.0,
        reason: "the original divides (uv.y - 0.5) by (1 - progress), so at progress 1 the whole \
                 uv.y = 0.5 row is 0/0 = NaN; every other pixel is exactly the incoming frame",
        worst_error: 0.0,
        tolerance: Some(1e-4),
        undefined: &[[0.1, 0.5], [0.3, 0.5], [0.5, 0.5], [0.7, 0.5], [0.9, 0.5]],
    },
    EndpointException {
        id: "rotate-scale-fade",
        progress: 0.0,
        reason: "the original normalises (uv - center), which is 0/0 at the centre itself; the test \
                 grid samples the centre, where the original's own maths has no value",
        worst_error: 0.0,
        tolerance: Some(1e-4),
        undefined: &[[0.5, 0.5]],
    },
    EndpointException {
        id: "rotate-scale-fade",
        progress: 1.0,
        reason: "the original normalises (uv - center), which is 0/0 at the centre itself; the test \
                 grid samples the centre, where the original's own maths has no value",
        worst_error: 0.0,
        tolerance: Some(1e-4),
        undefined: &[[0.5, 0.5]],
    },
    EndpointException {
        id: "grid-flip",
        progress: 0.0,
        reason: "the default 4x4 tile seams fall exactly on the u = 0.5 and v = 0.5 test lines, where \
                 the original's two neighbouring tiles each cover half the pixel and the background \
                 behind them shows through, so the seam samples are 75% tile instead of 100%; real \
                 pixels straddle the seam",
        worst_error: 0.225,
        tolerance: Some(0.23),
        undefined: &[],
    },
    EndpointException {
        id: "grid-flip",
        progress: 1.0,
        reason: "the default 4x4 tile seams fall exactly on the u = 0.5 and v = 0.5 test lines, where \
                 the original's two neighbouring tiles each cover half the pixel and the background \
                 behind them shows through, so the seam samples are 75% tile instead of 100%; real \
                 pixels straddle the seam",
        worst_error: 0.225,
        tolerance: Some(0.23),
        undefined: &[],
    },
    EndpointException {
        id: "clock-wipe",
        progress: 0.0,
        reason: "with the default 90 degree start angle the wipe's leading edge lies exactly on the \
                 u = 0.5 test line above the centre, and the original's step() is inclusive there, so \
                 those two samples show the incoming frame instead of the outgoing one",
        worst_error: 0.65,
        tolerance: Some(0.66),
        undefined: &[],
    },
    EndpointException {
        id: "barn-door",
        progress: 0.0,
        reason: "the original divides (uv.x - 0.5) by (regress - 1), which is 0 at progress 0, so the \
                 centre column is 0/0 = NaN; every other pixel is exactly the outgoing frame",
        worst_error: 0.0,
        tolerance: Some(1e-4),
        undefined: &[[0.5, 0.1], [0.5, 0.3], [0.5, 0.5], [0.5, 0.7], [0.5, 0.9]],
    },
];

/// Every ported formula must land on the outgoing frame at progress 0 and the incoming frame at
/// progress 1. Deviations are listed one by one in `ENDPOINT_EXCEPTIONS`, with the reason and the
/// measured error; nothing else is allowed to drift.
#[test]
fn every_transition_matches_the_endpoint_frames() {
    assert_eq!(
        TRANSITION_PRESETS.len(),
        60,
        "all stage one presets are compared"
    );
    for preset in TRANSITION_PRESETS {
        for progress in [0.0_f32, 1.0] {
            let exception = ENDPOINT_EXCEPTIONS
                .iter()
                .find(|exception| exception.id == preset.id && exception.progress == progress);
            let tolerance = exception
                .and_then(|exception| exception.tolerance)
                .unwrap_or(1e-4);
            let reason = exception.map(|exception| exception.reason).unwrap_or("");
            let undefined = exception.map_or(&[][..], |exception| exception.undefined);
            let expected_field: fn([f32; 2]) -> [f32; 4] = if progress == 0.0 {
                from_field
            } else {
                to_field
            };
            let mut worst = 0.0_f32;
            for y in GRID {
                for x in GRID {
                    let uv = [x, y];
                    if undefined.contains(&uv) {
                        continue;
                    }
                    let actual = reference_at(preset.id, uv, progress);
                    let expected = expected_field(uv);
                    for channel in 0..4 {
                        let error = (actual[channel] - expected[channel]).abs();
                        assert!(
                            error <= tolerance,
                            "{} at progress {progress} uv {uv:?} channel {channel}: {actual:?} != \
                             {expected:?} (error {error}, tolerance {tolerance}); {reason}",
                            preset.id
                        );
                        worst = worst.max(error);
                    }
                }
            }
            if let Some(exception) = exception.filter(|exception| exception.tolerance.is_some()) {
                assert!(
                    (worst - exception.worst_error).abs() <= 1e-3,
                    "{} at progress {progress}: measured worst error {worst} no longer matches the \
                     {} recorded in ENDPOINT_EXCEPTIONS",
                    preset.id,
                    exception.worst_error
                );
            }
        }
    }
}

#[test]
fn fade_is_a_linear_crossfade() {
    let progress = 0.25_f32;
    for y in GRID {
        for x in GRID {
            let uv = [x, y];
            let from = from_field(uv);
            let to = to_field(uv);
            let expected: [f32; 4] = std::array::from_fn(|i| 0.75 * from[i] + 0.25 * to[i]);
            assert_eq!(reference_at("fade", uv, progress), expected);
        }
    }
}

/// wipe, default direction (1, -1) and smoothness 0.5, at progress 0.5, uv (0.1, 0.9):
///   v = normalize((1, -1)) / (|0.7071| + |0.7071|) = (0.5, -0.5)
///   d = 0.5*0.5 + (-0.5)*0.5 = 0
///   v·uv = 0.5*0.1 + (-0.5)*0.9 = -0.4
///   threshold = d - 0.5 + progress*(1 + smoothness) = 0 - 0.5 + 0.75 = 0.25
///   v·uv - threshold = -0.65, and smoothstep(-0.5, 0, -0.65) = 0 because -0.65 < -0.5
///   m = (1 - step(0.5, 0)) * (1 - 0) = 1
/// so the pixel is fully on the incoming frame: to(uv) = (0.9, 0.5, 0.9, 1).
#[test]
fn wipe_half_way_leaves_the_trailing_corner_on_the_incoming_frame() {
    let uv = [0.1, 0.9];
    let actual = reference_at("wipe", uv, 0.5);
    let expected = [1.0 - 0.1, 0.5, 0.9, 1.0];
    assert_eq!(actual, expected);
}

#[test]
fn uniform_buffer_is_80_bytes_and_slots_are_unique() {
    assert_eq!(std::mem::size_of::<pipeline::TransitionUniformBuffer>(), 80);
    for preset in TRANSITION_PRESETS {
        let mut used = std::collections::HashSet::new();
        for param in preset.params {
            let (vector, offset, len) = parse_slot(param.slot);
            assert!(
                vector < 4,
                "{} {}: slot outside p0..p3",
                preset.id,
                param.name
            );
            assert!(
                offset + len <= 4,
                "{} {}: slot straddles two vec4s",
                preset.id,
                param.name
            );
            assert_eq!(
                len,
                param.kind.components(),
                "{} {}: slot width",
                preset.id,
                param.name
            );
            assert_eq!(
                param.default.len(),
                len,
                "{} {}: default width",
                preset.id,
                param.name
            );
            assert!(
                param.default.iter().all(|value| value.is_finite()),
                "{} {}: non finite default",
                preset.id,
                param.name
            );
            for component in offset..offset + len {
                assert!(
                    used.insert((vector, component)),
                    "{} {}: slot component p{vector}.{component} is used twice",
                    preset.id,
                    param.name
                );
            }
            if let (Some(min), Some(max)) = (param.min, param.max) {
                for value in param.default {
                    assert!(
                        *value >= min && *value <= max,
                        "{} {}: default outside range",
                        preset.id,
                        param.name
                    );
                }
            }
        }
    }
}

#[test]
fn packing_rejects_bad_params_and_defaults_fill_the_gaps() {
    let wipe = preset("wipe");
    let slots = presets::pack_params(wipe, &[]).unwrap();
    assert_eq!(slots[0], [1.0, -1.0, 0.5, 0.0]);
    assert!(matches!(
        presets::pack_params(wipe, &[("unknown", &[0.0])]),
        Err(TransitionError::UnknownParam { .. })
    ));
    assert!(matches!(
        presets::pack_params(wipe, &[("direction", &[1.0])]),
        Err(TransitionError::InvalidParam { expected: 2, .. })
    ));
    assert!(matches!(
        presets::pack_params(wipe, &[("smoothness", &[f32::NAN])]),
        Err(TransitionError::NonFiniteParam { .. })
    ));
    let overridden = presets::pack_params(wipe, &[("direction", &[0.0, -1.0])]).unwrap();
    assert_eq!(overridden[0], [0.0, -1.0, 0.5, 0.0]);
    assert!(
        reference::evaluate("nope", [0.5, 0.5], 0.5, 1.0, &[], &from_field, &to_field).is_none()
    );
}

// No async runtime is needed for the native adapter acquisition.
fn block_on<F: std::future::Future>(future: F) -> F::Output {
    struct WakeThread(std::thread::Thread);
    impl std::task::Wake for WakeThread {
        fn wake(self: std::sync::Arc<Self>) {
            self.0.unpark();
        }
    }
    let waker = std::task::Waker::from(std::sync::Arc::new(WakeThread(std::thread::current())));
    let mut context = std::task::Context::from_waker(&waker);
    let mut future = std::pin::pin!(future);
    loop {
        match future.as_mut().poll(&mut context) {
            std::task::Poll::Ready(value) => return value,
            std::task::Poll::Pending => std::thread::park(),
        }
    }
}

const GPU_SIZE: u32 = 16;

/// GL-convention uv of the centre of texel (x, y) when row 0 is the top row.
fn texel_uv(x: u32, y: u32) -> [f32; 2] {
    [
        (x as f32 + 0.5) / GPU_SIZE as f32,
        1.0 - (y as f32 + 0.5) / GPU_SIZE as f32,
    ]
}

/// The 16x16 input fields exactly as the GPU stores and samples them: channels quantised to 8 bits
/// and reconstructed with the pipeline's clamp-to-edge linear sampler.
///
/// The native test feeds these to the reference so the comparison isolates the transition maths
/// from the texture's quantisation and edge clamping. Without it, formulas that read outside
/// `[0, 1]` (push, push-eased, dreamy, ...) differ by up to half a texel at the borders, which is
/// a sampling artefact rather than a divergence from the GLSL.
struct FieldTexture {
    texels: Vec<[f32; 4]>,
}

impl FieldTexture {
    fn new(field: fn([f32; 2]) -> [f32; 4]) -> Self {
        let mut texels = Vec::with_capacity((GPU_SIZE * GPU_SIZE) as usize);
        for y in 0..GPU_SIZE {
            for x in 0..GPU_SIZE {
                texels.push(
                    field(texel_uv(x, y))
                        .map(|channel| (channel.clamp(0.0, 1.0) * 255.0).round() / 255.0),
                );
            }
        }
        Self { texels }
    }

    /// Bilinear tap with clamp-to-edge addressing, in the GL uv convention.
    fn sample(&self, uv: [f32; 2]) -> [f32; 4] {
        let size = GPU_SIZE as f32;
        let x = uv[0] * size - 0.5;
        let y = (1.0 - uv[1]) * size - 0.5;
        let x0 = x.floor();
        let y0 = y.floor();
        let tx = x - x0;
        let ty = y - y0;
        let texel = |ix: f32, iy: f32| {
            let ix = (ix as i32).clamp(0, GPU_SIZE as i32 - 1) as usize;
            let iy = (iy as i32).clamp(0, GPU_SIZE as i32 - 1) as usize;
            self.texels[iy * GPU_SIZE as usize + ix]
        };
        let top = lerp4(texel(x0, y0), texel(x0 + 1.0, y0), tx);
        let bottom = lerp4(texel(x0, y0 + 1.0), texel(x0 + 1.0, y0 + 1.0), tx);
        lerp4(top, bottom, ty)
    }
}

fn lerp4(a: [f32; 4], b: [f32; 4], t: f32) -> [f32; 4] {
    std::array::from_fn(|i| a[i] * (1.0 - t) + b[i] * t)
}

fn upload_field(
    context: &gpu::GpuContext,
    field: fn([f32; 2]) -> [f32; 4],
    bgra: bool,
) -> wgpu::Texture {
    let mut pixels = Vec::with_capacity((GPU_SIZE * GPU_SIZE * 4) as usize);
    for y in 0..GPU_SIZE {
        for x in 0..GPU_SIZE {
            let color = field(texel_uv(x, y));
            let rgb = color.map(|channel| (channel.clamp(0.0, 1.0) * 255.0).round() as u8);
            pixels.extend_from_slice(&if bgra {
                [rgb[2], rgb[1], rgb[0], rgb[3]]
            } else {
                [rgb[0], rgb[1], rgb[2], rgb[3]]
            });
        }
    }
    let texture = context.create_render_texture(GPU_SIZE, GPU_SIZE, "transition-input");
    context.queue().write_texture(
        texture.as_image_copy(),
        &pixels,
        wgpu::TexelCopyBufferLayout {
            offset: 0,
            bytes_per_row: Some(GPU_SIZE * 4),
            rows_per_image: Some(GPU_SIZE),
        },
        texture.size(),
    );
    texture
}

fn read_back(context: &gpu::GpuContext, texture: &wgpu::Texture) -> Vec<u8> {
    let unpadded = GPU_SIZE * 4;
    let stride = unpadded.div_ceil(256) * 256;
    let buffer = context.device().create_buffer(&wgpu::BufferDescriptor {
        label: Some("transition-readback"),
        size: (stride * GPU_SIZE) as u64,
        usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ,
        mapped_at_creation: false,
    });
    let mut encoder = context.device().create_command_encoder(&Default::default());
    encoder.copy_texture_to_buffer(
        texture.as_image_copy(),
        wgpu::TexelCopyBufferInfo {
            buffer: &buffer,
            layout: wgpu::TexelCopyBufferLayout {
                offset: 0,
                bytes_per_row: Some(stride),
                rows_per_image: Some(GPU_SIZE),
            },
        },
        texture.size(),
    );
    context.queue().submit([encoder.finish()]);
    let (tx, rx) = std::sync::mpsc::channel();
    buffer
        .slice(..)
        .map_async(wgpu::MapMode::Read, move |result| {
            tx.send(result).unwrap();
        });
    context
        .device()
        .poll(wgpu::PollType::wait_indefinitely())
        .unwrap();
    rx.recv().unwrap().unwrap();
    let mapped = buffer.slice(..).get_mapped_range();
    let mut pixels = Vec::with_capacity((unpadded * GPU_SIZE) as usize);
    for row in 0..GPU_SIZE as usize {
        pixels.extend_from_slice(
            &mapped[row * stride as usize..row * stride as usize + unpadded as usize],
        );
    }
    drop(mapped);
    buffer.unmap();
    pixels
}

/// How the native GPU test compares one preset with the CPU reference.
#[derive(Clone, Copy)]
enum GpuLimit {
    /// Compare every frame with this channel tolerance.
    Tolerance(f32),
    /// Compare only the endpoint frames. The mid-transition frames hash with
    /// fract(sin(dot(uv, k)) * 43758): GPU sin() is not bit-identical to the CPU's, and the hash
    /// turns a one-ulp argument difference into a different tile or noise field, so those frames
    /// legitimately disagree. The preset is still rendered at every progress, which exercises its
    /// pipeline and shader on the GPU.
    EndpointsOnly(&'static str),
}

/// The 3/255 baseline covers bilinear sampling and 8-bit quantisation. The entries below differ,
/// with the reason. Nothing else is widened.
fn gpu_limit(preset_id: &str) -> GpuLimit {
    match preset_id {
        // cross-zoom averages 41 bilinear taps per pixel and swirl 12, so their rounding is looser.
        "cross-zoom" | "swirl" => GpuLimit::Tolerance(8.0 / 255.0),
        // glitch-displace hashes each voronoi cell, shockwave hashes each tile's start, drift and
        // rim colour, camera-shake hashes every jolt key (the same hash12 the whip presets use) and
        // motion-blur-slide hashes its tap offset: a one-ulp difference in sin() moves those
        // tiles/taps somewhere else entirely.
        "random-squares" | "mosaic" | "burn" | "camera-shake" | "glitch-displace" | "shockwave"
        | "motion-blur-slide" => {
            GpuLimit::EndpointsOnly("the hashed tile/noise field differs between CPU and GPU sin()")
        }
        // whip-pan, whip-spin and whip-tilt jitter every blur tap, grid-flip hashes each tile's
        // flip order, film-burn hashes its grain and streaks, and light-streaks hashes its tap
        // offset: a one-ulp difference in sin() moves those taps/tiles somewhere else entirely.
        "whip-pan" | "whip-spin" | "whip-tilt" | "grid-flip" | "film-burn" | "light-streaks" => {
            GpuLimit::EndpointsOnly(
                "the hashed jitter, order or grain differs between CPU and GPU sin()",
            )
        }
        _ => GpuLimit::Tolerance(3.0 / 255.0),
    }
}

/// Explicit opt-in: lack of a real adapter is a failure, never a silent pass.
#[test]
#[ignore = "requires a native GPU; run cargo test -p effects native_gpu_transitions -- --ignored --nocapture"]
fn native_gpu_transitions_match_reference() {
    let context = block_on(gpu::GpuContext::new()).expect("native GPU adapter required");
    println!("GPU adapter: {:?}", context.adapter().get_info());
    let pipeline = TransitionPipeline::new(&context);
    let bgra = context.texture_format() == wgpu::TextureFormat::Bgra8Unorm;
    let from_texture = upload_field(&context, from_field, bgra);
    let to_texture = upload_field(&context, to_field, bgra);
    // Feed the reference the same quantised, bilinearly filtered fields the shader reads.
    let from_sample = FieldTexture::new(from_field);
    let to_sample = FieldTexture::new(to_field);
    let from_sampler = |uv: [f32; 2]| from_sample.sample(uv);
    let to_sampler = |uv: [f32; 2]| to_sample.sample(uv);
    let mut compared = 0;
    let mut max_error = 0.0_f32;
    let mut endpoints_only = Vec::new();
    for preset in TRANSITION_PRESETS {
        let limit = gpu_limit(preset.id);
        for progress in [0.0_f32, 0.25, 0.5, 0.75, 1.0] {
            let output = pipeline
                .render(
                    &context,
                    &from_texture,
                    &to_texture,
                    GPU_SIZE,
                    GPU_SIZE,
                    preset.id,
                    progress,
                    &[],
                )
                .unwrap();
            let pixels = read_back(&context, &output);
            let tolerance = match limit {
                GpuLimit::Tolerance(tolerance) => tolerance,
                GpuLimit::EndpointsOnly(reason) => {
                    if progress != 0.0 && progress != 1.0 {
                        if !endpoints_only.contains(&(preset.id, reason)) {
                            endpoints_only.push((preset.id, reason));
                        }
                        continue;
                    }
                    3.0 / 255.0
                }
            };
            for y in 0..GPU_SIZE {
                for x in 0..GPU_SIZE {
                    let uv = texel_uv(x, y);
                    let expected = reference::evaluate(
                        preset.id,
                        uv,
                        progress,
                        1.0,
                        &[],
                        &from_sampler,
                        &to_sampler,
                    )
                    .unwrap_or_else(|| panic!("{} has no reference implementation", preset.id));
                    // The render target is an 8-bit unorm texture, so the GPU clamps the shader's
                    // output to [0, 1]; the reference is free to go brighter (dreamy-zoom's flash).
                    let expected = expected.map(|channel| channel.clamp(0.0, 1.0));
                    let offset = ((y * GPU_SIZE + x) * 4) as usize;
                    for channel in 0..4 {
                        let byte = if bgra && channel < 3 {
                            pixels[offset + 2 - channel]
                        } else {
                            pixels[offset + channel]
                        };
                        let actual = byte as f32 / 255.0;
                        let error = (actual - expected[channel]).abs();
                        max_error = max_error.max(error);
                        assert!(
                            error <= tolerance,
                            "{} progress {progress} pixel ({x}, {y}) channel {channel}: \
                             {actual} != {}",
                            preset.id,
                            expected[channel]
                        );
                        compared += 1;
                    }
                }
            }
        }
    }
    println!("GPU: {compared} channel comparisons; max error {max_error}");
    println!("GPU: compared at the endpoints only: {endpoints_only:?}");
}

/// B6's mid-transition maths, checked against hand-computed values. The endpoint test cannot see
/// these: at progress 0 and 1 every hash term and ease phase is multiplied away.
#[test]
fn b6_mid_frame_formulas_match_the_originals() {
    let uv = [0.3, 0.7];
    // flash-fade at progress 0.5: brighten each frame by half the flash colour, then crossfade.
    let color = [0.9, 0.4, 0.2];
    let from = from_field(uv);
    let to = to_field(uv);
    let expected: [f32; 4] = std::array::from_fn(|i| {
        let brighten = if i < 3 { 0.5 * color[i] } else { 0.0 };
        0.5 * (from[i] + brighten) + 0.5 * (to[i] + brighten)
    });
    assert_eq!(reference_at("flash-fade", uv, 0.5), expected);

    // overexposure at progress 0.5: both frames are scaled by 0.5 + sin(pi/2) * 0.6 = 1.1 and added.
    let from = from_field(uv);
    let to = to_field(uv);
    let actual = reference_at("overexposure", uv, 0.5);
    let expected = [
        from[0] * from[3] * 1.1 + to[0] * to[3] * 1.1,
        from[1] * from[3] * 1.1 + to[1] * to[3] * 1.1,
        from[2] * from[3] * 1.1 + to[2] * to[3] * 1.1,
        0.5 * from[3] + 0.5 * to[3],
    ];
    for channel in 0..4 {
        assert!((actual[channel] - expected[channel]).abs() <= 1e-6);
    }

    // barn-door at progress 0.5, uv (0.1, 0.9): s = 2 - |(-0.4)/(-0.5)| - 1 = 0.2, so the edge
    // has opened 0.352 of the way: smoothstep(0, 0.5, 0.2) = 0.4^2 * (3 - 0.8) = 0.352.
    let from = from_field([0.1, 0.9]);
    let to = to_field([0.1, 0.9]);
    let actual = reference_at("barn-door", [0.1, 0.9], 0.5);
    let expected: [f32; 4] = std::array::from_fn(|i| from[i] + 0.352 * (to[i] - from[i]));
    for channel in 0..4 {
        assert!(
            (actual[channel] - expected[channel]).abs() <= 1e-6,
            "barn-door channel {channel}: {} != {}",
            actual[channel],
            expected[channel]
        );
    }
}
