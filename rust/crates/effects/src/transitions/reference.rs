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
    // The first twelve original formulas never read the aspect ratio; the newer ones do.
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
        "push-scaled" => {
            let direction = v2(param("direction"));
            let scale = f1(param("scale"));
            let eased = (progress * PI / 2.0).sin().powf(3.0);
            let p = [
                uv[0] + eased * sign(direction[0]),
                uv[1] + eased * sign(direction[1]),
            ];
            let f0 = [fract(p[0]), fract(p[1])];
            // parabola(x) = pow(sin(x * PI), 1.0), written out as the identity.
            let s = 1.0 - (1.0 - (1.0 / scale)) * (progress * PI).sin();
            let f = [(f0[0] - 0.5) * s + 0.5, (f0[1] - 0.5) * s + 0.5];
            let mixer = step(0.0, p[1]) * step(p[1], 1.0) * step(0.0, p[0]) * step(p[0], 1.0);
            let mut col = mix4(sample(to, f), sample(from, f), mixer);
            let border =
                step(0.0, f[0]) * step(0.0, 1.0 - f[0]) * step(0.0, f[1]) * step(0.0, 1.0 - f[1]);
            for value in col.iter_mut() {
                *value *= border;
            }
            col
        }
        "push-warp" => {
            let smoothness = f1(param("smoothness"));
            let direction = v2(param("direction"));
            let normalized = normalize(direction);
            let denominator = normalized[0].abs() + normalized[1].abs();
            let v = [normalized[0] / denominator, normalized[1] / denominator];
            let d = v[0] * 0.5 + v[1] * 0.5;
            let m = 1.0
                - smoothstep(
                    -smoothness,
                    0.0,
                    v[0] * uv[0] + v[1] * uv[1] - (d - 0.5 + progress * (1.0 + smoothness)),
                );
            mix4(
                sample(
                    from,
                    [
                        (uv[0] - 0.5) * (1.0 - m) + 0.5,
                        (uv[1] - 0.5) * (1.0 - m) + 0.5,
                    ],
                ),
                sample(to, [(uv[0] - 0.5) * m + 0.5, (uv[1] - 0.5) * m + 0.5]),
                m,
            )
        }
        "zoom-out" => {
            let zoom_quickness = f1(param("zoom_quickness"));
            let fade = f1(param("fade")) > 0.5;
            let n_quick = zoom_quickness.clamp(0.2, 1.0);
            let blend = if fade {
                smoothstep(1.0 - n_quick, 1.0, progress)
            } else if progress < 1.0 - n_quick {
                0.0
            } else {
                1.0
            };
            mix4(
                sample(from, uv),
                sample(to, zoom(uv, 1.0 - smoothstep(1.0 - n_quick, 1.0, progress))),
                blend,
            )
        }
        "dreamy-zoom" => {
            const DEG2RAD: f32 = 0.03926990816987241548078304229099;
            let rotation = f1(param("rotation"));
            let scale = f1(param("scale"));
            let first_half = progress < 0.5;
            let phase = if first_half {
                progress * 2.0
            } else {
                (progress - 0.5) * 2.0
            };
            let angle_offset = if first_half {
                mix1(0.0, rotation * DEG2RAD, phase)
            } else {
                mix1(-rotation * DEG2RAD, 0.0, phase)
            };
            let new_scale = if first_half {
                mix1(1.0, scale, phase)
            } else {
                mix1(scale, 1.0, phase)
            };
            let p = [(uv[0] - 0.5) / new_scale * ratio, (uv[1] - 0.5) / new_scale];
            let angle = p[1].atan2(p[0]) + angle_offset;
            let dist = len2(p);
            let q = [angle.cos() * dist / ratio + 0.5, angle.sin() * dist + 0.5];
            let c = if first_half {
                sample(from, q)
            } else {
                sample(to, q)
            };
            let flash = if first_half {
                mix1(0.0, 1.0, phase)
            } else {
                mix1(1.0, 0.0, phase)
            };
            [c[0] + flash, c[1] + flash, c[2] + flash, c[3]]
        }
        "zoom-circles" => {
            let ratio2 = [1.0, 1.0 / ratio];
            let r = [
                2.0 * ((uv[0] - 0.5) * ratio2[0]),
                2.0 * ((uv[1] - 0.5) * ratio2[1]),
            ];
            let pro = progress / 0.8;
            let mut z = pro * 0.2;
            let mut t = 0.0;
            if pro > 1.0 {
                z = 0.2 + (pro - 1.0) * 5.0;
                t = ((progress - 0.8) / 0.07).clamp(0.0, 1.0);
            }
            let mut u = uv;
            let len = len2(r);
            if len < 0.5 + z {
                // The original's empty branch.
            } else if len < 0.8 + z * 1.5 {
                u = zoom_amount(u, 1.0 - 0.15 * pro);
                t *= 0.5;
            } else if len < 1.2 + z * 2.5 {
                u = zoom_amount(u, 1.0 - 0.2 * pro);
                t *= 0.2;
            } else {
                u = zoom_amount(u, 1.0 - 0.25 * pro);
            }
            mix4(sample(from, u), sample(to, u), t)
        }
        "doorway" => {
            let reflection = f1(param("reflection"));
            let perspective = f1(param("perspective"));
            let depth = f1(param("depth"));
            let w = ratio;
            let x = uv[0] * w;
            let eye = w.max(1.0) * (0.5 + 0.2 / perspective.max(0.01));
            let swing = progress * progress * (3.0 - 2.0 * progress);
            let a = ((2.0 * eye / w).atan() + 0.1).min(0.5 * PI) * swing;
            let dolly = mix1(ease_in_out(progress), progress, 0.3);
            let hw = 0.5 * w;
            let front = [hw * a.cos(), hw * -a.sin()];
            let thick = 0.02 * w * (1.0 - smoothstep(0.8, 1.0, swing));
            let edge_l = project_x(front, w, eye);
            let back_l = project_x(
                [front[0] + thick * a.sin(), front[1] + thick * a.cos()],
                w,
                eye,
            );
            let close = 1.0 - swing;
            let back = room(
                uv,
                x,
                back_l,
                w - back_l,
                close,
                dolly,
                reflection,
                depth,
                to,
            );
            let left = x < hw;
            let lx = if left { x } else { w - x };
            let hit = leaf_hit(lx, w, eye, a);
            let s = hit[1].clamp(0.0, hw);
            let v = 0.5 + (uv[1] - 0.5) * hit[0];
            let leaf_uv = [if left { s / w } else { 1.0 - s / w }, v];
            let leaf_sample = sample(from, leaf_uv);
            let shade = 1.0 - 0.5 * (1.0 - a.cos()) - 0.25 * a.sin() * (s / hw);
            let leaf = [
                leaf_sample[0] * shade,
                leaf_sample[1] * shade,
                leaf_sample[2] * shade,
                leaf_sample[3],
            ];
            let side_sample = sample(from, [if left { 0.499 } else { 0.501 }, v]);
            let side = [
                (side_sample[0] * 1.5).min(side_sample[3]),
                (side_sample[1] * 1.5).min(side_sample[3]),
                (side_sample[2] * 1.5).min(side_sample[3]),
                side_sample[3],
            ];
            let aa = 0.003 * 1.0_f32.min(20.0 * a.min(close)) + 1e-6;
            let c = mix4(back, side, smoothstep(-aa, aa, back_l - lx));
            mix4(c, leaf, smoothstep(-aa, aa, edge_l - lx))
        }
        "cube" => {
            let persp = f1(param("persp"));
            let unzoom = f1(param("unzoom"));
            let reflection = f1(param("reflection"));
            let floating = f1(param("floating"));
            let shading = f1(param("shading"));
            let w = ratio;
            let turn = progress * progress * (3.0 - 2.0 * progress);
            let a = 0.5 * PI * turn;
            let mut c = a.cos();
            let mut s = a.sin();
            if progress >= 1.0 {
                c = 0.0;
                s = 1.0;
            }
            // 0 at both ends, for exact images and hard edges there.
            let motion = (PI * progress.clamp(0.0, 1.0)).sin();
            let zoom = 1.0 + unzoom.max(0.0) * motion;

            let dist = 0.8 * w.max(1.0) / persp.clamp(0.01, 1.0);
            let eye = [0.5 * w, 0.5, -dist];
            let sp = [(uv[0] - 0.5) * zoom + 0.5, (uv[1] - 0.5) * zoom + 0.5];
            let dir = [sp[0] * w - eye[0], sp[1] - eye[1], -eye[2]];

            let px = CUBE_EDGE * zoom * (10.0 * motion).min(1.0);
            let shade0 = 1.0 - shading * (1.0 - c);
            let shade1 = 1.0 - shading * (1.0 - s);

            let mut front = [0.0_f32; 4];
            let b = hit_box(eye, dir, w, c, s);
            if b[0] > 0.0 {
                let img = if b[3] < 0.5 {
                    sample(from, [b[1], b[2]])
                } else {
                    sample(to, [b[1], b[2]])
                };
                let shade = if b[3] < 0.5 { shade0 } else { shade1 };
                let mut m = 1.0;
                if px > 0.0 {
                    let e = px * b[0];
                    let n = if b[3] < 0.5 {
                        [s, 0.0, -c]
                    } else {
                        [-c, 0.0, -s]
                    };
                    let fore = dot3(n, normalize3(dir)).abs().max(0.05);
                    let edge = if b[3] < 0.5 { 1.0 - b[1] } else { b[1] };
                    m = (b[2].min(1.0 - b[2]) / e).clamp(0.0, 1.0)
                        * (edge * w * fore / e).clamp(0.0, 1.0);
                }
                // Where the box covers the pixel, nothing behind it shows: the exact image at both
                // ends.
                if m >= 1.0 && img[3] >= 1.0 {
                    return Some([img[0] * shade, img[1] * shade, img[2] * shade, img[3]]);
                }
                front = scale4(
                    [
                        img[0] * shade * img[3],
                        img[1] * shade * img[3],
                        img[2] * shade * img[3],
                        img[3],
                    ],
                    m,
                );
            }

            let mut ground = [0.0_f32; 4];
            let h = 0.005 * floating.max(0.0);
            if dir[1] < 0.0 && motion > 0.0 {
                let tf = -(eye[1] + h) / dir[1];
                let f = [
                    eye[0] + tf * dir[0],
                    eye[1] + tf * dir[1],
                    eye[2] + tf * dir[2],
                ];
                let meye = [eye[0], -2.0 * h - eye[1], eye[2]];
                let mdir = [dir[0], -dir[1], dir[2]];
                let r = hit_box(meye, mdir, w, c, s);
                if r[0] > 0.0 {
                    let img = if r[3] < 0.5 {
                        sample(from, [r[1], r[2]])
                    } else {
                        sample(to, [r[1], r[2]])
                    };
                    let k = reflection.clamp(0.0, 1.0) * (1.0 - r[2]) * (1.0 - r[2]);
                    let shade = if r[3] < 0.5 { shade0 } else { shade1 };
                    ground = scale4(
                        [
                            img[0] * shade * img[3],
                            img[1] * shade * img[3],
                            img[2] * shade * img[3],
                            img[3],
                        ],
                        k,
                    );
                }
                let q = [f[0] - 0.5 * w, f[2] - 0.5 * w];
                let l = [q[0] * c + q[1] * s, -q[0] * s + q[1] * c];
                let soft = 0.03 + 1.5 * h;
                let outside = [
                    (l[0].abs() - 0.5 * w).max(0.0),
                    (l[1].abs() - 0.5 * w).max(0.0),
                ];
                let mut sh = shading * 0.7 * (-(len2(outside) / soft)).exp();
                // Only as opaque as the bottom of the nearest face.
                let bl = [l[0] + 0.5 * w, l[1] + 0.5 * w];
                sh *= if l[1] < l[0] {
                    sample(from, [(bl[0] / w).clamp(0.0, 1.0), 0.0])[3]
                } else {
                    sample(to, [(1.0 - bl[1] / w).clamp(0.0, 1.0), 0.0])[3]
                };
                ground = add4(scale4(ground, 1.0 - sh), [0.0, 0.0, 0.0, sh]);
                ground = scale4(ground, (6.0 * motion).min(1.0));
            }

            let color = add4(front, scale4(ground, 1.0 - front[3]));
            if color[3] > 0.0 {
                [
                    color[0] / color[3],
                    color[1] / color[3],
                    color[2] / color[3],
                    color[3],
                ]
            } else {
                [0.0; 4]
            }
        }
        "swirl" => {
            let strength = f1(param("strength"));
            let radius = f1(param("radius"));
            let center = v2(param("center"));
            let s = (PI * progress).sin();
            let amount = s * s;
            let speed = PI * (SWIRL_TAU * progress).sin();
            let reveal = smoothstep(0.3, 0.7, progress);

            let aspect = [ratio, 1.0];
            let mut d = [
                (uv[0] - center[0]) * aspect[0],
                (uv[1] - center[1]) * aspect[1],
            ];
            let x = (len2(d) / radius.max(1e-3)).clamp(0.0, 1.0);
            let falloff = (1.0 - x) * (1.0 - x);
            let twist = strength * SWIRL_TAU * falloff;
            let angle = twist * amount;
            let spread = (twist * speed * SWIRL_BLUR).clamp(-1.2, 1.2);
            d = [
                d[0] * (1.0 - SWIRL_ZOOM * amount * falloff),
                d[1] * (1.0 - SWIRL_ZOOM * amount * falloff),
            ];

            let mut col = [0.0_f32; 4];
            let mut total = 0.0_f32;
            for i in 0..SWIRL_TAPS {
                let k = i as f32 / (SWIRL_TAPS - 1) as f32 - 0.5;
                let weight = 1.0 - k.abs();
                let a = angle + spread * k;
                let (c, sn) = (a.cos(), a.sin());
                let q = mirrored([
                    center[0] + (c * d[0] - sn * d[1]) / aspect[0],
                    center[1] + (sn * d[0] + c * d[1]) / aspect[1],
                ]);
                let tap = mix4(sample(from, q), sample(to, q), reveal);
                for (channel, value) in col.iter_mut().enumerate() {
                    *value += tap[channel] * weight;
                }
                total += weight;
            }
            [
                col[0] / total,
                col[1] / total,
                col[2] / total,
                col[3] / total,
            ]
        }
        "ripple" => {
            let amplitude = f1(param("amplitude"));
            let speed = f1(param("speed"));
            let dir = [uv[0] - 0.5, uv[1] - 0.5];
            let dist = len2(dir);
            let wave = (progress * dist * amplitude - progress * speed).sin() + 0.5;
            let offset = [
                dir[0] * wave / 30.0 * progress,
                dir[1] * wave / 30.0 * progress,
            ];
            mix4(
                sample(from, [uv[0] + offset[0], uv[1] + offset[1]]),
                sample(to, uv),
                smoothstep(0.2, 1.0, progress),
            )
        }
        "mosaic" => {
            let endx = f1(param("endx")).round() as i32;
            let endy = f1(param("endy")).round() as i32;
            let p = [uv[0] - 0.5, uv[1] - 0.5];
            let rpr = progress * 2.0 - 1.0;
            let z = -(rpr * rpr * 2.0) + 3.0;
            let az = z.abs();
            let blend = cos_interpolation(progress);
            let rp = [
                p[0] * az + mix1(0.5, endx as f32 + 0.5, blend * blend),
                p[1] * az + mix1(0.5, endy as f32 + 0.5, blend * blend),
            ];
            let mut mrp = [fract(rp[0]), fract(rp[1])];
            let crp = rp;
            let on_end = crp[0].floor() as i32 == endx && crp[1].floor() as i32 == endy;
            if !on_end {
                let ang = (rand([crp[0].floor(), crp[1].floor()]) * 4.0) as i32 as f32 * 0.5 * PI;
                let rotated = rotate(mrp[0] - 0.5, mrp[1] - 0.5, ang);
                mrp = [0.5 + rotated[0], 0.5 + rotated[1]];
            }
            if on_end || rand([crp[0].floor(), crp[1].floor()]) > 0.5 {
                sample(to, mrp)
            } else {
                sample(from, mrp)
            }
        }
        "window-slices" => {
            let count = f1(param("count"));
            let smoothness = f1(param("smoothness"));
            let pr = smoothstep(-smoothness, 0.0, uv[0] - progress * (1.0 + smoothness));
            let s = step(pr, fract(count * uv[0]));
            mix4(sample(from, uv), sample(to, uv), s)
        }
        "random-squares" => {
            // size is an ivec2 in the original, so `vec2(size)` truncates.
            let size = v2(param("size"));
            let size = [(size[0] as i32) as f32, (size[1] as i32) as f32];
            let smoothness = f1(param("smoothness"));
            let r = rand([(size[0] * uv[0]).floor(), (size[1] * uv[1]).floor()]);
            let m = smoothstep(0.0, -smoothness, r - (progress * (1.0 + smoothness)));
            mix4(sample(from, uv), sample(to, uv), m)
        }
        "polka-dots" => {
            let dots = f1(param("dots"));
            let center = v2(param("center"));
            let dot = [fract(uv[0] * dots), fract(uv[1] * dots)];
            let next_image = len2([dot[0] - 0.5, dot[1] - 0.5])
                < (progress / len2([uv[0] - center[0], uv[1] - center[1]]));
            if next_image {
                sample(to, uv)
            } else {
                sample(from, uv)
            }
        }
        "kaleidoscope" => {
            let speed = f1(param("speed"));
            let angle = f1(param("angle"));
            let power = f1(param("power"));
            let q = uv;
            let mut t = progress.powf(power) * speed;
            let mut p = [uv[0] - 0.5, uv[1] - 0.5];
            for _ in 0..7 {
                p = [
                    t.sin() * p[0] + t.cos() * p[1],
                    t.sin() * p[1] - t.cos() * p[0],
                ];
                t += angle;
                p = [
                    (p[0] - 2.0 * (p[0] / 2.0).floor() - 1.0).abs(),
                    (p[1] - 2.0 * (p[1] / 2.0).floor() - 1.0).abs(),
                ];
            }
            mix4(
                mix4(sample(from, q), sample(to, q), progress),
                mix4(sample(from, p), sample(to, p), progress),
                1.0 - 2.0 * (progress - 0.5).abs(),
            )
        }
        "morph" => {
            let strength = f1(param("strength"));
            let ca = sample(from, uv);
            let cb = sample(to, uv);
            let oa = [(ca[0] + ca[2]) - 1.0, (ca[1] + ca[2]) - 1.0];
            let ob = [(cb[0] + cb[2]) - 1.0, (cb[1] + cb[2]) - 1.0];
            let oc = [
                mix1(oa[0], ob[0], 0.5) * strength,
                mix1(oa[1], ob[1], 0.5) * strength,
            ];
            let w0 = progress;
            let w1 = 1.0 - w0;
            mix4(
                sample(from, [uv[0] + oc[0] * w0, uv[1] + oc[1] * w0]),
                sample(to, [uv[0] - oc[0] * w1, uv[1] - oc[1] * w1]),
                progress,
            )
        }
        "cross-warp" => {
            let x = smoothstep(0.0, 1.0, progress * 2.0 + uv[0] - 1.0);
            mix4(
                sample(
                    from,
                    [
                        (uv[0] - 0.5) * (1.0 - x) + 0.5,
                        (uv[1] - 0.5) * (1.0 - x) + 0.5,
                    ],
                ),
                sample(to, [(uv[0] - 0.5) * x + 0.5, (uv[1] - 0.5) * x + 0.5]),
                x,
            )
        }
        "burn" => {
            let burn_color = &param("burnColor")[..3];
            let from_color = sample(from, uv);
            let to_color = sample(to, uv);
            let n = fbm([uv[0] * 4.0, uv[1] * 4.0]);
            let e = progress * 1.05 - 0.05;
            let l = smoothstep(e, e + 0.05, n);
            let edge = (1.0 - l) * l * 5.0;
            let mixed = mix4(to_color, from_color, l);
            [
                mixed[0] + burn_color[0] * edge,
                mixed[1] + burn_color[1] * edge,
                mixed[2] + burn_color[2] * edge,
                mixed[3],
            ]
        }
        "swap" => {
            let reflection = f1(param("reflection"));
            let perspective = f1(param("perspective"));
            let depth = f1(param("depth"));
            let mut size = mix1(1.0, depth, progress);
            let mut persp = perspective * progress;
            let pfr = [
                (uv[0] + -0.0) * (size / (1.0 - perspective * progress)),
                (uv[1] - 0.5) * (size / (1.0 - size * persp * uv[0])) + 0.5,
            ];
            size = mix1(1.0, depth, 1.0 - progress);
            persp = perspective * (1.0 - progress);
            let pto = [
                (uv[0] - 1.0) * (size / (1.0 - perspective * (1.0 - progress))) + 1.0,
                (uv[1] - 0.5) * (size / (1.0 - size * persp * (0.5 - uv[0]))) + 0.5,
            ];
            if progress < 0.5 {
                if in_bounds(pfr) {
                    return Some(sample(from, pfr));
                }
                if in_bounds(pto) {
                    return Some(sample(to, pto));
                }
            }
            if in_bounds(pto) {
                return Some(sample(to, pto));
            }
            if in_bounds(pfr) {
                return Some(sample(from, pfr));
            }
            bg_color(pfr, pto, reflection, from, to)
        }
        "squeeze" => {
            let color_separation = f1(param("colorSeparation"));
            let y = 0.5 + (uv[1] - 0.5) / (1.0 - progress);
            if y < 0.0 || y > 1.0 {
                sample(to, uv)
            } else {
                let fp = [uv[0], y];
                let off = [0.0, progress * color_separation];
                let c = sample(from, fp);
                let cn = sample(from, [fp[0] - off[0], fp[1] - off[1]]);
                let cp = sample(from, [fp[0] + off[0], fp[1] + off[1]]);
                [cn[0], c[1], cp[2], c[3]]
            }
        }
        "fly-eye" => {
            let size = f1(param("size"));
            let zoom = f1(param("zoom"));
            let color_separation = f1(param("colorSeparation"));
            let inv = 1.0 - progress;
            let disp = [size * (zoom * uv[0]).cos(), size * (zoom * uv[1]).sin()];
            let tex_to = sample(to, [uv[0] + inv * disp[0], uv[1] + inv * disp[1]]);
            let from_center = sample(
                from,
                [uv[0] + progress * disp[0], uv[1] + progress * disp[1]],
            );
            let tex_from = [
                sample(
                    from,
                    [
                        uv[0] + progress * disp[0] * (1.0 - color_separation),
                        uv[1] + progress * disp[1] * (1.0 - color_separation),
                    ],
                )[0],
                from_center[1],
                sample(
                    from,
                    [
                        uv[0] + progress * disp[0] * (1.0 + color_separation),
                        uv[1] + progress * disp[1] * (1.0 + color_separation),
                    ],
                )[2],
                from_center[3],
            ];
            [
                tex_to[0] * progress + tex_from[0] * inv,
                tex_to[1] * progress + tex_from[1] * inv,
                tex_to[2] * progress + tex_from[2] * inv,
                tex_to[3] * progress + tex_from[3] * inv,
            ]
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

/// GLSL mix for scalars.
fn mix1(x: f32, y: f32, a: f32) -> f32 {
    x * (1.0 - a) + y * a
}

fn add4(a: [f32; 4], b: [f32; 4]) -> [f32; 4] {
    [a[0] + b[0], a[1] + b[1], a[2] + b[2], a[3] + b[3]]
}

fn scale4(a: [f32; 4], s: f32) -> [f32; 4] {
    [a[0] * s, a[1] * s, a[2] * s, a[3] * s]
}

fn len2(v: [f32; 2]) -> f32 {
    (v[0] * v[0] + v[1] * v[1]).sqrt()
}

fn dot3(a: [f32; 3], b: [f32; 3]) -> f32 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}

fn normalize3(v: [f32; 3]) -> [f32; 3] {
    let length = dot3(v, v).sqrt();
    [v[0] / length, v[1] / length, v[2] / length]
}

/// ZoomInCircles' zoom: 0.5 + (uv - 0.5) * amount (not the complement of `zoom` above).
fn zoom_amount(uv: [f32; 2], amount: f32) -> [f32; 2] {
    [0.5 + (uv[0] - 0.5) * amount, 0.5 + (uv[1] - 0.5) * amount]
}

fn project_x(p: [f32; 2], w: f32, eye: f32) -> f32 {
    0.5 * w + (p[0] - 0.5 * w) * eye / (eye + p[1])
}

fn ease_in_out(t: f32) -> f32 {
    if t < 0.5 {
        4.0 * t * t * t
    } else {
        1.0 - 4.0 * (1.0 - t) * (1.0 - t) * (1.0 - t)
    }
}

fn leaf_hit(x: f32, w: f32, eye: f32, a: f32) -> [f32; 2] {
    let c = a.cos();
    let s = a.sin();
    let t = (eye * c - 0.5 * w * s) / (s * (x - 0.5 * w) + eye * c);
    let hit = [0.5 * w + t * (x - 0.5 * w), eye * (t - 1.0)];
    [t, hit[0] * c - hit[1] * s]
}

#[allow(clippy::too_many_arguments)]
fn room(
    uv: [f32; 2],
    x: f32,
    edge_l: f32,
    edge_r: f32,
    close: f32,
    dolly: f32,
    reflection: f32,
    depth: f32,
    to: &Sample<'_>,
) -> [f32; 4] {
    let size = mix1(depth.max(1.0), 1.0, dolly);
    let p = [(uv[0] - 0.5) * size + 0.5, (uv[1] - 0.5) * size + 0.5];
    // Soft border while it is far, exactly sharp once it fills the frame.
    let soft = 0.004 * (size - 1.0) + 1e-6;
    // smoothstep(-soft, soft, p) * smoothstep(-soft, soft, 1 - p), per component.
    let m = [
        smoothstep(-soft, soft, p[0]) * smoothstep(-soft, soft, 1.0 - p[0]),
        smoothstep(-soft, soft, p[1]) * smoothstep(-soft, soft, 1.0 - p[1]),
    ];
    let to_color = sample(to, p);
    let mut c = scale4(to_color, m[0] * m[1]);
    if p[1] < 0.0 {
        let r = [p[0], -1.2 * p[1] - 0.02];
        let f = reflection * (1.0 - r[1]) * m[0] * smoothstep(0.0, 0.01, r[1]);
        let reflected = sample(to, r);
        c = add4(c, scale4(reflected, f * (1.0 - m[1])));
    }
    let wl = 0.03 + 0.12 * close;
    let shadow = (1.0 - smoothstep(0.0, wl, x - edge_l)) + (1.0 - smoothstep(0.0, wl, edge_r - x));
    let light = (1.0 + 0.6 * close * close) * (1.0 - 0.7 * close * shadow.min(1.0));
    [
        (c[0] * light).min(c[3]),
        (c[1] * light).min(c[3]),
        (c[2] * light).min(c[3]),
        c[3],
    ]
}

const CUBE_EDGE: f32 = 0.002;

/// The ray (eye, dir) in the box's frame, the box turned by (c, s) around its vertical axis.
fn hit_box(eye: [f32; 3], dir: [f32; 3], w: f32, c: f32, s: f32) -> [f32; 4] {
    let pivot = [0.5 * w, 0.5 * w];
    let e = [eye[0] - pivot[0], eye[2] - pivot[1]];
    let o = [
        e[0] * c + e[1] * s + pivot[0],
        -e[0] * s + e[1] * c + pivot[1],
    ];
    let d = [dir[0] * c + dir[2] * s, -dir[0] * s + dir[2] * c];
    let inv = [
        1.0 / if d[0] < 0.0 {
            d[0].min(-1e-6)
        } else {
            d[0].max(1e-6)
        },
        1.0 / if d[1] < 0.0 {
            d[1].min(-1e-6)
        } else {
            d[1].max(1e-6)
        },
    ];
    let t0 = [(0.0 - o[0]) * inv[0], (0.0 - o[1]) * inv[1]];
    let t1 = [(w - o[0]) * inv[0], (w - o[1]) * inv[1]];
    let tn = [t0[0].min(t1[0]), t0[1].min(t1[1])];
    let tf = [t0[0].max(t1[0]), t0[1].max(t1[1])];
    let tin = tn[0].max(tn[1]);
    if tin <= 0.0 || tin > tf[0].min(tf[1]) {
        return [-1.0; 4];
    }
    let hit = [o[0] + tin * d[0], o[1] + tin * d[1]];
    let y = eye[1] + tin * dir[1];
    if y < 0.0 || y > 1.0 {
        return [-1.0; 4];
    }
    // The face first entered: z = 0 is the outgoing face, x = 0 the incoming one.
    if tn[1] >= tn[0] {
        if d[1] <= 0.0 {
            return [-1.0; 4];
        }
        return [tin, hit[0] / w, y, 0.0];
    }
    if d[0] <= 0.0 {
        return [-1.0; 4];
    }
    [tin, 1.0 - hit[1] / w, y, 1.0]
}

const SWIRL_TAU: f32 = std::f32::consts::TAU;
const SWIRL_ZOOM: f32 = 0.12;
const SWIRL_BLUR: f32 = 0.05;
const SWIRL_TAPS: usize = 12;

/// Fold the coordinates back into the frame, so the image stays filled without smearing its border.
fn mirrored(v: [f32; 2]) -> [f32; 2] {
    let m = [
        v[0] - 2.0 * (v[0] / 2.0).floor(),
        v[1] - 2.0 * (v[1] / 2.0).floor(),
    ];
    [
        mix1(m[0], 2.0 - m[0], step(1.0, m[0])),
        mix1(m[1], 2.0 - m[1], step(1.0, m[1])),
    ]
}

fn cos_interpolation(x: f32) -> f32 {
    -(x * PI).cos() / 2.0 + 0.5
}

/// GLSL mat2(cos, -sin, sin, cos) is column-major, so the product is (c*x + s*y, -s*x + c*y).
fn rotate(x: f32, y: f32, a: f32) -> [f32; 2] {
    let (c, s) = (a.cos(), a.sin());
    [c * x + s * y, -s * x + c * y]
}

// The original's bounds are strict, so this is not a range containment test.
#[allow(clippy::manual_range_contains)]
fn in_bounds(p: [f32; 2]) -> bool {
    0.0 < p[0] && 0.0 < p[1] && p[0] < 1.0 && p[1] < 1.0
}

fn bg_color(
    pfr_in: [f32; 2],
    pto_in: [f32; 2],
    reflection: f32,
    from: &Sample<'_>,
    to: &Sample<'_>,
) -> [f32; 4] {
    let mut c = [0.0_f32; 4];
    let pfr = [pfr_in[0] * 1.0, pfr_in[1] * -1.2 + -0.02];
    if in_bounds(pfr) {
        c = add4(
            c,
            mix4(
                [0.0; 4],
                sample(from, pfr),
                reflection * mix1(1.0, 0.0, pfr[1]),
            ),
        );
    }
    let pto = [pto_in[0] * 1.0, pto_in[1] * -1.2 + -0.02];
    if in_bounds(pto) {
        c = add4(
            c,
            mix4(
                [0.0; 4],
                sample(to, pto),
                reflection * mix1(1.0, 0.0, pto[1]),
            ),
        );
    }
    c
}

/// BurnThrough's hash, which uses a different multiplier to the other presets.
fn burn_random(st: [f32; 2]) -> f32 {
    fract((st[0] * 12.9898 + st[1] * 78.233).sin() * 43758.5453123)
}

fn value_noise(st: [f32; 2]) -> f32 {
    let i = [st[0].floor(), st[1].floor()];
    let f = [fract(st[0]), fract(st[1])];

    let a = burn_random(i);
    let b = burn_random([i[0] + 1.0, i[1]]);
    let c = burn_random([i[0], i[1] + 1.0]);
    let d = burn_random([i[0] + 1.0, i[1] + 1.0]);

    let u = [
        f[0] * f[0] * (3.0 - 2.0 * f[0]),
        f[1] * f[1] * (3.0 - 2.0 * f[1]),
    ];

    mix1(a, b, u[0]) + (c - a) * u[1] * (1.0 - u[0]) + (d - b) * u[0] * u[1]
}

fn fbm(st: [f32; 2]) -> f32 {
    let mut value = 0.0;
    let mut amplitude = 0.5;
    let mut st = st;
    for _ in 0..4 {
        value += amplitude * value_noise(st);
        st = [st[0] * 2.0, st[1] * 2.0];
        amplitude *= 0.5;
    }
    value
}
