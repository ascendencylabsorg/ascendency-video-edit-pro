//! CPU port of the twelve GL Transitions formulas, in f32, one arm per preset.
//!
//! Sampling is passed in so the same maths can be driven by analytic fields (unit tests) or by the
//! GPU readback (native test). `uv` is the GL convention: origin bottom-left. Samples outside
//! `[0, 1]` clamp to the edge, matching the pipeline's clamp-to-edge sampler.

use super::presets::{TRANSITION_PRESETS, TransitionPresetInfo, pack_params};

use std::f32::consts::{PI, SQRT_2};

/// Dreamy's phase is the literal 3.14 in the original GLSL, not pi; kept exact so the port matches.
#[allow(clippy::approx_constant)]
const DREAMY_PHASE: f32 = 3.14;

type Sample<'a> = dyn Fn([f32; 2]) -> [f32; 4] + 'a;

pub fn evaluate(
    preset_id: &str,
    uv: [f32; 2],
    progress: f32,
    ratio: f32,
    params: &[(&str, &[f32])],
    from: &Sample<'_>,
    to: &Sample<'_>,
) -> Option<[f32; 4]> {
    // None of the twelve original formulas reads the aspect ratio; it is kept for API parity.
    let _ratio = ratio;
    let preset = TRANSITION_PRESETS
        .iter()
        .find(|preset| preset.id == preset_id)?;
    let slots = pack_params(preset, params).ok()?;
    let param = |name: &str| param(preset, &slots, name);

    Some(match preset_id {
        "fade" => mix4(sample(from, uv), sample(to, uv), progress),
        "fade-color" => {
            let color = v4(param("color"));
            let color_phase = f1(param("colorPhase"));
            mix4(
                mix4(
                    color,
                    sample(from, uv),
                    smoothstep(1.0 - color_phase, 0.0, progress),
                ),
                mix4(
                    color,
                    sample(to, uv),
                    smoothstep(color_phase, 1.0, progress),
                ),
                progress,
            )
        }
        "fade-grayscale" => {
            let intensity = f1(param("intensity"));
            let fc = sample(from, uv);
            let tc = sample(to, uv);
            let from_grey = with_rgb(grayscale([fc[0], fc[1], fc[2]]), fc[3]);
            let to_grey = with_rgb(grayscale([tc[0], tc[1], tc[2]]), tc[3]);
            mix4(
                mix4(from_grey, fc, smoothstep(1.0 - intensity, 0.0, progress)),
                mix4(to_grey, tc, smoothstep(intensity, 1.0, progress)),
                progress,
            )
        }
        "push" | "push-eased" => {
            let direction = v2(param("direction"));
            let eased = if preset_id == "push-eased" {
                ((2.0 - progress) * progress).sqrt()
            } else {
                progress
            };
            let p = [
                uv[0] + eased * sign(direction[0]),
                uv[1] + eased * sign(direction[1]),
            ];
            let f = [fract(p[0]), fract(p[1])];
            let mask = step(0.0, p[1]) * step(p[1], 1.0) * step(0.0, p[0]) * step(p[0], 1.0);
            mix4(sample(to, f), sample(from, f), mask)
        }
        "wipe" => {
            let direction = v2(param("direction"));
            let smoothness = f1(param("smoothness"));
            let normalized = normalize(direction);
            let denominator = normalized[0].abs() + normalized[1].abs();
            let v = [normalized[0] / denominator, normalized[1] / denominator];
            let d = v[0] * 0.5 + v[1] * 0.5;
            let m = (1.0 - step(progress, 0.0))
                * (1.0
                    - smoothstep(
                        -smoothness,
                        0.0,
                        v[0] * uv[0] + v[1] * uv[1] - (d - 0.5 + progress * (1.0 + smoothness)),
                    ));
            mix4(sample(from, uv), sample(to, uv), m)
        }
        "circle-open" => {
            let smoothness = f1(param("smoothness"));
            let opening = f1(param("opening")) != 0.0;
            let x = if opening { progress } else { 1.0 - progress };
            let distance = ((uv[0] - 0.5).powi(2) + (uv[1] - 0.5).powi(2)).sqrt();
            let m = smoothstep(-smoothness, 0.0, SQRT_2 * distance - x * (1.0 + smoothness));
            let blend = if opening { 1.0 - m } else { m };
            mix4(sample(from, uv), sample(to, uv), blend)
        }
        "radial-wipe" => {
            let smoothness = f1(param("smoothness"));
            let rp = [uv[0] * 2.0 - 1.0, uv[1] * 2.0 - 1.0];
            let angle = rp[1].atan2(rp[0]);
            mix4(
                sample(to, uv),
                sample(from, uv),
                smoothstep(
                    0.0,
                    smoothness,
                    angle + PI + smoothness - progress * (2.0 * PI + smoothness),
                ),
            )
        }
        "simple-zoom" => {
            let zoom_quickness = f1(param("zoom_quickness"));
            let n_quick = zoom_quickness.clamp(0.2, 1.0);
            mix4(
                sample(from, zoom(uv, smoothstep(0.0, n_quick, progress))),
                sample(to, uv),
                smoothstep(n_quick - 0.2, 1.0, progress),
            )
        }
        "cross-zoom" => {
            let strength_uniform = f1(param("strength"));
            let tex_coord = uv;
            let center = [linear_ease(0.25, 0.5, 1.0, progress), 0.5];
            let dissolve = exponential_ease_in_out(0.0, 1.0, 1.0, progress);
            // The original shadows its strength uniform; the slot feeds the sinusoid instead.
            let strength = sinusoidal_ease_in_out(0.0, strength_uniform, 0.5, progress);
            let mut color = [0.0_f32; 4];
            let mut total = 0.0_f32;
            let to_center = [center[0] - tex_coord[0], center[1] - tex_coord[1]];
            let offset = rand(uv);
            let mut t = 0.0_f32;
            while t <= 40.0 {
                let percent = (t + offset) / 40.0;
                let weight = 4.0 * (percent - percent * percent);
                let sampled = cross_fade(
                    from,
                    to,
                    [
                        tex_coord[0] + to_center[0] * percent * strength,
                        tex_coord[1] + to_center[1] * percent * strength,
                    ],
                    dissolve,
                );
                for (channel, value) in color.iter_mut().enumerate() {
                    *value += sampled[channel] * weight;
                }
                total += weight;
                t += 1.0;
            }
            [
                color[0] / total,
                color[1] / total,
                color[2] / total,
                color[3] / total,
            ]
        }
        "pixelize" => {
            // squaresMin is an ivec2 in the original, so `vec2(squaresMin)` truncates.
            let squares_min_uniform = v2(param("squaresMin"));
            let squares_min = [
                (squares_min_uniform[0] as i32) as f32,
                (squares_min_uniform[1] as i32) as f32,
            ];
            let steps = f1(param("steps"));
            let d = progress.min(1.0 - progress);
            let dist = if steps > 0.0 {
                (d * steps).ceil() / steps
            } else {
                d
            };
            let square_size = [2.0 * dist / squares_min[0], 2.0 * dist / squares_min[1]];
            let p = if dist > 0.0 {
                [
                    ((uv[0] / square_size[0]).floor() + 0.5) * square_size[0],
                    ((uv[1] / square_size[1]).floor() + 0.5) * square_size[1],
                ]
            } else {
                uv
            };
            mix4(sample(from, p), sample(to, p), progress)
        }
        "dreamy" => {
            let from_offset = offset(progress, uv[0], 0.0);
            let to_offset = offset(1.0 - progress, uv[0], DREAMY_PHASE);
            mix4(
                sample(from, [uv[0] + from_offset[0], uv[1] + from_offset[1]]),
                sample(to, [uv[0] + to_offset[0], uv[1] + to_offset[1]]),
                progress,
            )
        }
        _ => return None,
    })
}

fn param<'a>(preset: &TransitionPresetInfo, slots: &'a [[f32; 4]; 4], name: &str) -> &'a [f32] {
    let param = preset
        .params
        .iter()
        .find(|param| param.name == name)
        .unwrap_or_else(|| panic!("preset '{}' declares no '{name}' parameter", preset.id));
    super::presets::read_slot(slots, param.slot)
}

fn sample(sampler: &Sample<'_>, uv: [f32; 2]) -> [f32; 4] {
    sampler([uv[0].clamp(0.0, 1.0), uv[1].clamp(0.0, 1.0)])
}

fn f1(values: &[f32]) -> f32 {
    values[0]
}

fn v2(values: &[f32]) -> [f32; 2] {
    [values[0], values[1]]
}

fn v4(values: &[f32]) -> [f32; 4] {
    [values[0], values[1], values[2], values[3]]
}

fn with_rgb(rgb: [f32; 3], alpha: f32) -> [f32; 4] {
    [rgb[0], rgb[1], rgb[2], alpha]
}

/// GLSL mix: x * (1 - a) + y * a.
fn mix4(x: [f32; 4], y: [f32; 4], a: f32) -> [f32; 4] {
    [
        x[0] * (1.0 - a) + y[0] * a,
        x[1] * (1.0 - a) + y[1] * a,
        x[2] * (1.0 - a) + y[2] * a,
        x[3] * (1.0 - a) + y[3] * a,
    ]
}

fn grayscale(color: [f32; 3]) -> [f32; 3] {
    let grey = 0.2126 * color[0] + 0.7152 * color[1] + 0.0722 * color[2];
    [grey, grey, grey]
}

fn step(edge: f32, x: f32) -> f32 {
    if x < edge { 0.0 } else { 1.0 }
}

fn smoothstep(edge0: f32, edge1: f32, x: f32) -> f32 {
    let t = ((x - edge0) / (edge1 - edge0)).clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}

fn fract(x: f32) -> f32 {
    x - x.floor()
}

fn sign(x: f32) -> f32 {
    if x > 0.0 {
        1.0
    } else if x < 0.0 {
        -1.0
    } else {
        0.0
    }
}

fn normalize(v: [f32; 2]) -> [f32; 2] {
    let length = (v[0] * v[0] + v[1] * v[1]).sqrt();
    [v[0] / length, v[1] / length]
}

fn zoom(uv: [f32; 2], amount: f32) -> [f32; 2] {
    [
        0.5 + ((uv[0] - 0.5) * (1.0 - amount)),
        0.5 + ((uv[1] - 0.5) * (1.0 - amount)),
    ]
}

fn offset(progress: f32, x: f32, theta: f32) -> [f32; 2] {
    // The original computes this phase and never uses it.
    let _phase = progress * progress + progress + theta;
    let shifty = 0.03 * progress * (10.0 * (progress + x)).cos();
    [0.0, shifty]
}

fn linear_ease(begin: f32, change: f32, duration: f32, time: f32) -> f32 {
    change * time / duration + begin
}

fn exponential_ease_in_out(begin: f32, change: f32, duration: f32, time: f32) -> f32 {
    if time == 0.0 {
        return begin;
    } else if time == duration {
        return begin + change;
    }
    let t = time / (duration / 2.0);
    if t < 1.0 {
        return change / 2.0 * 2.0_f32.powf(10.0 * (t - 1.0)) + begin;
    }
    change / 2.0 * (-2.0_f32.powf(-10.0 * (t - 1.0)) + 2.0) + begin
}

fn sinusoidal_ease_in_out(begin: f32, change: f32, duration: f32, time: f32) -> f32 {
    -change / 2.0 * ((PI * time / duration).cos() - 1.0) + begin
}

fn rand(co: [f32; 2]) -> f32 {
    fract((co[0] * 12.9898 + co[1] * 78.233).sin() * 43758.5453)
}

fn cross_fade(from: &Sample<'_>, to: &Sample<'_>, uv: [f32; 2], dissolve: f32) -> [f32; 4] {
    mix4(sample(from, uv), sample(to, uv), dissolve)
}
