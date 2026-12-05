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
        "whip-pan" => {
            let direction = v2(param("direction"));
            let blur = f1(param("blur"));
            let d = [sign(direction[0]), sign(direction[1])];
            let p = progress;
            let h = 1.0 - (2.0 * p - 1.0).abs();
            let e = 0.5 * h * (0.1 + 0.9 * h * h);
            let pos = if p < 0.5 { e } else { 1.0 - e };
            let blur_len = blur * h * (0.1 + 2.7 * h * h) / 2.8;
            let q = [uv[0] - d[0] * pos, uv[1] - d[1] * pos];
            let jitter = rand(uv);
            let mut color = [0.0_f32; 3];
            let mut alpha = 0.0_f32;
            for i in 0..24 {
                let t = (i as f32 + jitter) / 24.0 - 0.5;
                let sq = [q[0] + d[0] * t * blur_len, q[1] + d[1] * t * blur_len];
                let c = if (sq[0] - 0.5) * -d[0] + (sq[1] - 0.5) * -d[1]
                    < 0.5 * (d[0] * d[0] + d[1] * d[1])
                {
                    sample(from, sq)
                } else {
                    sample(to, [sq[0] + d[0], sq[1] + d[1]])
                };
                for (channel, value) in color.iter_mut().enumerate() {
                    *value += c[channel] * c[3];
                }
                alpha += c[3];
            }
            let divisor = alpha.max(1e-5);
            [
                color[0] / divisor,
                color[1] / divisor,
                color[2] / divisor,
                alpha / 24.0,
            ]
        }
        "whip-spin" => {
            let turns = f1(param("turns"));
            let blur = f1(param("blur"));
            let chroma = f1(param("chroma"));
            let zoom_uniform = f1(param("zoom"));
            let p = progress;
            let h = 1.0 - (2.0 * p - 1.0).abs();
            let shutter = blur * 0.1 * h;
            let scale = 1.0 + zoom_uniform * h * h * h;
            let q = [(uv[0] - 0.5) * ratio, uv[1] - 0.5];
            let jitter = whip_hash([uv[0] * ratio * 731.0, uv[1] * 731.0]);
            let mut color = [0.0_f32; 3];
            let mut weight = [0.0_f32; 3];
            let mut alpha = 0.0_f32;
            for i in 0..24 {
                let s = (i as f32 + jitter) / 24.0 - 0.5;
                let t = (p + s * shutter).clamp(0.0, 1.0);
                let a = roll_angle(t, turns);
                let (c, sn) = (a.cos(), a.sin());
                let r = [
                    (c * q[0] + sn * q[1]) / scale,
                    (-sn * q[0] + c * q[1]) / scale,
                ];
                let suv = fold_mirror([r[0] / ratio + 0.5, r[1] + 0.5]);
                let col = if t < 0.5 {
                    sample(from, suv)
                } else {
                    sample(to, suv)
                };
                let w = [
                    (1.0 - 4.0 * chroma * s).max(0.0),
                    1.0,
                    (1.0 + 4.0 * chroma * s).max(0.0),
                ];
                for channel in 0..3 {
                    color[channel] += col[channel] * col[3] * w[channel];
                    weight[channel] += col[3] * w[channel];
                }
                alpha += col[3];
            }
            [
                color[0] / weight[0].max(1e-5),
                color[1] / weight[1].max(1e-5),
                color[2] / weight[2].max(1e-5),
                alpha / 24.0,
            ]
        }
        "whip-tilt" => {
            let down = f1(param("down")) != 0.0;
            let blur = f1(param("blur"));
            let chroma = f1(param("chroma"));
            let perspective = f1(param("perspective"));
            let p = progress;
            let h = 1.0 - (2.0 * p - 1.0).abs();
            let shutter = blur * 0.25 * h * h;
            let half_fov = mix1(15.0, 45.0, perspective) * PI / 180.0;
            let dist = 0.5 / half_fov.tan();
            let mut q = [(uv[0] - 0.5) * ratio, uv[1] - 0.5];
            if down {
                q[1] = -q[1];
            }
            let jitter = whip_hash([uv[0] * ratio * 731.0, uv[1] * 731.0]);
            let mut color = [0.0_f32; 3];
            let mut weight = [0.0_f32; 3];
            let mut alpha = 0.0_f32;
            for i in 0..24 {
                let s = (i as f32 + jitter) / 24.0 - 0.5;
                let t = (p + s * shutter).clamp(0.0, 1.0);
                let a = 2.0 * half_fov * tilt(t);
                let denom = (half_fov - a).cos();
                let r = [q[0] * half_fov.cos() / denom, q[1] * half_fov.cos() / denom];
                let c0 = a.cos();
                let s0 = a.sin();
                let d0 = [r[1] * c0 + dist * s0, dist * c0 - r[1] * s0];
                let b = a - 2.0 * half_fov;
                let c1 = b.cos();
                let s1 = b.sin();
                let d1 = [r[1] * c1 + dist * s1, dist * c1 - r[1] * s1];
                let incoming = d1[1] > d0[1];
                let d = if incoming { d1 } else { d0 };
                let mut hit = [dist / d[1] * r[0], dist / d[1] * d[0]];
                if down {
                    hit[1] = -hit[1];
                }
                let suv = fold_mirror([hit[0] / ratio + 0.5, hit[1] + 0.5]);
                let col = if incoming {
                    sample(to, suv)
                } else {
                    sample(from, suv)
                };
                let w = [
                    (1.0 - 4.0 * chroma * s).max(0.0),
                    1.0,
                    (1.0 + 4.0 * chroma * s).max(0.0),
                ];
                for channel in 0..3 {
                    color[channel] += col[channel] * col[3] * w[channel];
                    weight[channel] += col[3] * w[channel];
                }
                alpha += col[3];
            }
            [
                color[0] / weight[0].max(1e-5),
                color[1] / weight[1].max(1e-5),
                color[2] / weight[2].max(1e-5),
                alpha / 24.0,
            ]
        }
        "bounce" => {
            let shadow_colour = v4(param("shadow_colour"));
            let shadow_height = f1(param("shadow_height"));
            let bounces = f1(param("bounces"));
            let time = progress;
            let stime = (time * PI / 2.0).sin();
            let phase = time * PI * bounces;
            let y = phase.cos().abs() * (1.0 - stime);
            let d = uv[1] - y;
            let to_color = sample(to, uv);
            let shadow = step(d, shadow_height)
                * (1.0
                    - mix1(
                        ((d / shadow_height) * shadow_colour[3]) + (1.0 - shadow_colour[3]),
                        1.0,
                        smoothstep(0.95, 1.0, progress),
                    ))
                * to_color[3];
            mix4(
                mix4(
                    to_color,
                    [shadow_colour[0], shadow_colour[1], shadow_colour[2], 1.0],
                    shadow,
                ),
                sample(from, [uv[0], uv[1] + (1.0 - y)]),
                step(d, 0.0),
            )
        }
        "zoom-in-out" => {
            let zoom_from = smoothstep(0.0, 1.0, progress * 2.0);
            let zoom_to = smoothstep(0.0, 1.0, (1.0 - progress) * 2.0);
            let crossfade = smoothstep(0.4, 0.6, progress);
            mix4(
                sample(from, zoom(uv, zoom_from)),
                sample(to, zoom(uv, zoom_to)),
                crossfade,
            )
        }
        "rotate-scale-fade" => {
            let center = v2(param("center"));
            let rotations = f1(param("rotations"));
            let scale = f1(param("scale"));
            let back_color = v4(param("backColor"));
            let difference = [uv[0] - center[0], uv[1] - center[1]];
            let dir = normalize(difference);
            let dist = len2(difference);
            let angle = 2.0 * PI * rotations * progress;
            let (c, s) = (angle.cos(), angle.sin());
            let current_scale = mix1(scale, 1.0, 2.0 * (progress - 0.5).abs());
            let rotated_dir = [dir[0] * c - dir[1] * s, dir[0] * s + dir[1] * c];
            let rotated_uv = [
                center[0] + rotated_dir[0] * dist / current_scale,
                center[1] + rotated_dir[1] * dist / current_scale,
            ];
            if rotated_uv[0] < 0.0
                || rotated_uv[0] > 1.0
                || rotated_uv[1] < 0.0
                || rotated_uv[1] > 1.0
            {
                back_color
            } else {
                mix4(sample(from, rotated_uv), sample(to, rotated_uv), progress)
            }
        }
        "simple-flip" => {
            let x = (uv[0] - 0.5) / (progress - 0.5).abs() * 0.5 + 0.5;
            let a = sample(from, [x, uv[1]]);
            let b = sample(to, [x, uv[1]]);
            let mixed = mix4(a, b, step(0.5, progress));
            scale4(mixed, step((uv[0] - 0.5).abs(), (progress - 0.5).abs()))
        }
        "grid-flip" => {
            let size = v2(param("size"));
            let pause = f1(param("pause"));
            let divider_width = f1(param("dividerWidth"));
            let bgcolor = v4(param("bgcolor"));
            let randomness = f1(param("randomness"));
            // size is an ivec2 in the original, so `vec2(size)` truncates.
            let grid = [
                ((size[0] as i32) as f32).max(1.0),
                ((size[1] as i32) as f32).max(1.0),
            ];
            let frame = [ratio, 1.0];
            let tile_size = [frame[0] / grid[0], frame[1] / grid[1]];
            let cell = [
                (uv[0] * grid[0]).floor().clamp(0.0, grid[0] - 1.0),
                (uv[1] * grid[1]).floor().clamp(0.0, grid[1] - 1.0),
            ];
            let pos = [uv[0] * frame[0], uv[1] * frame[1]];
            let gap_open = gf_gap_amount(progress, pause);
            let min_side = tile_size[0].min(tile_size[1]);
            let gap = divider_width.clamp(0.0, 0.4) * min_side * gap_open;
            let half_tile = [0.5 * tile_size[0] - gap, 0.5 * tile_size[1] - gap];
            let eye = GF_EYE * tile_size[0].max(tile_size[1]);
            let pause_phase = 0.6 * gf_pause_part(pause);
            let qp = ((progress - pause_phase) / (1.0 - 2.0 * pause_phase)).clamp(0.0, 1.0);
            let stagger = if grid[0] * grid[1] > 1.5 {
                GF_STAGGER
            } else {
                0.0
            };

            let mut c1 = [0.0_f32; 4];
            let mut c2 = [0.0_f32; 4];
            let mut m1 = 0.0_f32;
            let mut m2 = 0.0_f32;
            let mut z1 = 1e9_f32;
            let mut z2 = 1e9_f32;
            let mut rest1 = true;
            let mut rest2 = true;
            let mut shadow_bg = 0.0_f32;
            let mut shadow_flip = 0.0_f32;

            for j in -1..=1 {
                for i in -1..=1 {
                    let nc = [cell[0] + i as f32, cell[1] + j as f32];
                    if nc[0] < 0.0 || nc[1] < 0.0 || nc[0] > grid[0] - 1.0 || nc[1] > grid[1] - 1.0
                    {
                        continue;
                    }
                    let t = gf_flip_time(nc, grid, qp, stagger, randomness);
                    let a = PI * t;
                    let mut ca = a.cos();
                    let mut sa = a.sin();
                    let rest = t <= 0.0 || t >= 1.0;
                    if rest {
                        ca = if t <= 0.0 { 1.0 } else { -1.0 };
                        sa = 0.0;
                    }
                    let center = [(nc[0] + 0.5) * tile_size[0], (nc[1] + 0.5) * tile_size[1]];
                    let lq = [pos[0] - center[0], pos[1] - center[1]];

                    let lift = 0.05 * gap_open * min_side + 0.35 * half_tile[0] * sa;
                    let sh_offset = [-GF_LIGHT[0] * lift, -GF_LIGHT[1] * lift];
                    let sh_half = [half_tile[0] * ca.abs() + 0.5 * lift, half_tile[1]];
                    let sh = gf_box_shadow(
                        [lq[0] - sh_offset[0], lq[1] - sh_offset[1]],
                        sh_half,
                        0.01 * min_side + 0.5 * lift,
                    );
                    shadow_bg = 1.0 - (1.0 - shadow_bg) * (1.0 - 0.45 * gap_open * sh);
                    shadow_flip = shadow_flip.max(0.45 * sa * sa * sh);

                    let den = eye * ca - lq[0] * sa;
                    if den.abs() < 1e-6 {
                        continue;
                    }
                    let s = eye * ca / den;
                    if s <= 0.0 {
                        continue;
                    }
                    let hit = [s * lq[0], s * lq[1], eye * (1.0 - s)];
                    let uu = hit[0] * ca - hit[2] * sa;
                    let xa = half_tile[0] * ca * eye / (eye + half_tile[0] * sa);
                    let xb = -half_tile[0] * ca * eye / (eye - half_tile[0] * sa);
                    let dx = (lq[0] - xa.min(xb)).min(xa.max(xb) - lq[0]);
                    let dy = (half_tile[1] - hit[1].abs()) / s;
                    let e = (GF_EDGE.min(gap)).max(GF_EDGE * (8.0 * sa).min(1.0));
                    let m = gf_aa(dx.min(dy), e);
                    if m <= 0.0 {
                        continue;
                    }

                    let front = ca > 0.0;
                    let src = [
                        (center[0] + if front { uu } else { -uu }) / frame[0],
                        (center[1] + hit[1]) / frame[1],
                    ];
                    let mut col = if front {
                        sample(from, src)
                    } else {
                        sample(to, src)
                    };
                    if !rest {
                        let nx = if front { sa } else { -sa };
                        let lit = ca.abs() + nx * GF_LIGHT[0];
                        let shade =
                            mix1(0.35, 1.0, lit.clamp(0.0, 1.0)) + 0.25 * (lit - 1.0).max(0.0);
                        for value in col.iter_mut().take(3) {
                            *value *= shade;
                        }
                        let edge_glow =
                            0.12 * sa * (1.0 - smoothstep(0.0, 3.0 * GF_EDGE, dx.min(dy)));
                        for value in col.iter_mut().take(3) {
                            *value += edge_glow;
                        }
                    }

                    if s < z1 {
                        c2 = c1;
                        m2 = m1;
                        z2 = z1;
                        rest2 = rest1;
                        c1 = col;
                        m1 = m;
                        z1 = s;
                        rest1 = rest;
                    } else if s < z2 {
                        c2 = col;
                        m2 = m;
                        z2 = s;
                        rest2 = rest;
                    }
                }
            }

            let mut color = bgcolor;
            let dark = 1.0 - shadow_bg.max(shadow_flip).clamp(0.0, 1.0);
            for value in color.iter_mut().take(3) {
                *value *= dark;
            }
            if rest2 {
                for value in c2.iter_mut().take(3) {
                    *value *= 1.0 - shadow_flip;
                }
            }
            if rest1 {
                for value in c1.iter_mut().take(3) {
                    *value *= 1.0 - shadow_flip;
                }
            }
            let color = mix4(color, c2, m2);
            mix4(color, c1, m1)
        }
        "page-curl" => {
            let amount = progress * (CURL_MAX_AMOUNT - CURL_MIN_AMOUNT) + CURL_MIN_AMOUNT;
            let cylinder_center = amount;
            let cylinder_angle = 2.0 * PI * amount;

            let angle = 100.0 * PI / 180.0;
            let c = (-angle).cos();
            let s = (-angle).sin();
            let rotation = [[c, s, 0.0], [-s, c, 0.0], [-0.801, 0.8900, 1.0]];
            let c2 = angle.cos();
            let s2 = angle.sin();
            let rrotation = [[c2, s2, 0.0], [-s2, c2, 0.0], [0.98500, 0.985, 1.0]];

            let point = mat3_mul(rotation, [uv[0], uv[1], 1.0]);
            let yc = point[1] - cylinder_center;

            if yc < -CURL_CYLINDER_RADIUS {
                return Some(curl_behind_surface(
                    uv,
                    yc,
                    point,
                    rrotation,
                    amount,
                    cylinder_angle,
                    from,
                    to,
                ));
            }

            if yc > CURL_CYLINDER_RADIUS {
                return Some(sample(from, uv));
            }

            let hit_angle = (clamp_unit(yc / CURL_CYLINDER_RADIUS).acos() + cylinder_angle) - PI;

            let hit_angle_mod = hit_angle - (2.0 * PI) * (hit_angle / (2.0 * PI)).floor();
            if (hit_angle_mod > PI && amount < 0.5) || (hit_angle_mod > PI / 2.0 && amount < 0.0) {
                return Some(curl_see_through(
                    yc,
                    uv,
                    rotation,
                    rrotation,
                    cylinder_angle,
                    from,
                    to,
                ));
            }

            let point2 = curl_hit_point(hit_angle, point, rrotation);

            if point2[0] < 0.0 || point2[1] < 0.0 || point2[0] > 1.0 || point2[1] > 1.0 {
                return Some(curl_see_through_with_shadow(
                    yc,
                    uv,
                    point2,
                    rotation,
                    rrotation,
                    amount,
                    cylinder_angle,
                    from,
                    to,
                ));
            }

            let mut color = curl_backside(yc, point2, from);

            let other_color = if yc < 0.0 {
                let dx = point2[0] - 0.5;
                let dy = point2[1] - 0.5;
                let mut shado = 1.0 - (len2([dx, dy]) / 0.71);
                let nyc = -yc / CURL_CYLINDER_RADIUS;
                shado *= nyc * nyc * nyc;
                shado *= 0.5;
                [0.0, 0.0, 0.0, shado * sample(to, uv)[3]]
            } else {
                sample(from, uv)
            };

            color = curl_anti_alias(color, other_color, CURL_CYLINDER_RADIUS - yc.abs());

            let cl = curl_see_through_with_shadow(
                yc,
                uv,
                point2,
                rotation,
                rrotation,
                amount,
                cylinder_angle,
                from,
                to,
            );
            let dist = curl_distance_to_edge(point2);

            curl_anti_alias(color, cl, dist)
        }
        "window-blinds" => {
            let mut t = progress;
            let stripes = (uv[1] * 100.0 * progress).floor();
            // GLSL mod(stripes, 2.0) = stripes - 2.0 * floor(stripes / 2.0).
            if stripes - 2.0 * (stripes / 2.0).floor() == 0.0 {
                t *= 2.0 - 0.5;
            }
            mix4(
                sample(from, uv),
                sample(to, uv),
                mix1(t, progress, smoothstep(0.8, 1.0, progress)),
            )
        }
        "wind" => {
            let size = f1(param("size"));
            let reversed = f1(param("reversed")) != 0.0;
            let x = if reversed { 1.0 - uv[0] } else { uv[0] };
            let r = rand([0.0, uv[1]]);
            let m = smoothstep(
                0.0,
                -size,
                x * (1.0 - size) + size * r - (progress * (1.0 + size)),
            );
            mix4(sample(from, uv), sample(to, uv), m)
        }
        "clock-wipe" => {
            let starting_angle = f1(param("startingAngle"));
            let offset = starting_angle * PI / 180.0;
            let angle = (uv[1] - 0.5).atan2(uv[0] - 0.5) + offset;
            let mut normalized_angle = (angle + PI) / (2.0 * PI);
            normalized_angle -= normalized_angle.floor();
            mix4(
                sample(from, uv),
                sample(to, uv),
                step(normalized_angle, progress),
            )
        }
        "heart-wipe" => {
            let center = v2(param("center"));
            let smoothness = f1(param("smoothness"));
            let pulse = f1(param("pulse"));
            let glow_color = &param("glowColor")[..3];
            let glow = f1(param("glow"));
            let a = sample(from, uv);
            let b = sample(to, uv);
            let asp = [ratio, 1.0];
            let c = [center[0] * asp[0], center[1] * asp[1]];
            let cx = center[0].clamp(0.0, 1.0) * ratio;
            let full = heart_scale([0.0 - c[0], 0.0 - c[1]])
                .max(heart_scale([ratio - c[0], 0.0 - c[1]]))
                .max(heart_scale([0.0 - c[0], 1.0 - c[1]]))
                .max(heart_scale([ratio - c[0], 1.0 - c[1]]))
                .max(heart_scale([cx - c[0], 1.0 - c[1]]));
            let sm = smoothness.max(0.001);
            let full_margin = full + 4.0 * sm;

            let p = progress;
            let e = p * p * (2.0 - p);
            let env = (HEART_PI * p).sin().max(0.0);
            let beat = (HEART_TAU * 2.0 * p).sin() * env * env;
            let s = full_margin * (e + 0.09 * pulse * beat).clamp(0.0, 1.0);
            if s <= 0.0 {
                return Some(a);
            }

            let q = [uv[0] * asp[0] - c[0], uv[1] * asp[1] - c[1]];
            let d = s * sd_heart([q[0] / s + HEART_O[0], q[1] / s + HEART_O[1]]);
            let m = smoothstep(0.0, sm, -d);
            let col = mix4(a, b, m);
            let light =
                (-(d.max(0.0)) / (0.008 + sm)).exp() * (1.0 - m) * glow * (4.0 * env).min(1.0);
            [
                col[0] + glow_color[0] * light,
                col[1] + glow_color[1] * light,
                col[2] + glow_color[2] * light,
                col[3],
            ]
        }
        "star-wipe" => {
            let border_thickness = f1(param("border_thickness"));
            let star_rotation = f1(param("star_rotation"));
            let border_color = v4(param("border_color"));
            let star_center = v2(param("star_center"));
            let progress_scaled = (2.0 * border_thickness + 1.0) * progress - border_thickness;
            if star_in_star(uv, star_center, progress_scaled, star_rotation) {
                sample(to, uv)
            } else if star_in_star(
                uv,
                star_center,
                progress_scaled + border_thickness,
                star_rotation,
            ) {
                border_color
            } else {
                sample(from, uv)
            }
        }
        "diamond-wipe" => {
            let center = v2(param("center"));
            let smoothness = f1(param("smoothness"));
            let d = [(uv[0] - center[0]).abs() * ratio, (uv[1] - center[1]).abs()];
            let far = [
                center[0].max(1.0 - center[0]) * ratio,
                center[1].max(1.0 - center[1]),
            ];
            let dist = (d[0] + d[1]) / (far[0] + far[1]);
            let s = smoothness.max(0.001);
            let m = smoothstep(0.0, s, progress * (1.0 + s) - dist);
            mix4(sample(from, uv), sample(to, uv), m)
        }
        "hexagonalize" => {
            let steps = f1(param("steps")) as i32;
            let horizontal_hexagons = f1(param("horizontalHexagons"));
            let mut dist = 2.0 * progress.min(1.0 - progress);
            if steps > 0 {
                dist = (dist * steps as f32).ceil() / steps as f32;
            }
            let size = (SQRT_3 / 3.0) * dist / horizontal_hexagons;
            let point = if dist > 0.0 {
                hex_point_from(hex_from_point(uv, size, ratio), size, ratio)
            } else {
                uv
            };
            mix4(sample(from, point), sample(to, point), progress)
        }
        "glitch-memories" => {
            let block = [(uv[0] / 16.0).floor(), (uv[1] / 16.0).floor()];
            let noise_offset = [
                (progress * 1200.0).floor() / 64.0,
                (progress * 3500.0).floor() / 64.0,
            ];
            let noise = [
                block[0] / 64.0 + noise_offset[0],
                block[1] / 64.0 + noise_offset[1],
            ];
            let amount = 0.3 * (1.0 - progress) * smoothstep(0.0, 0.05, progress);
            let dist = [
                (fract(noise[0]) - 0.5) * amount,
                (fract(noise[1]) - 0.5) * amount,
            ];
            let red = [uv[0] + dist[0] * 0.2, uv[1] + dist[1] * 0.2];
            let green = [uv[0] + dist[0] * 0.3, uv[1] + dist[1] * 0.3];
            let blue = [uv[0] + dist[0] * 0.5, uv[1] + dist[1] * 0.5];
            let center = mix4(sample(from, green), sample(to, green), progress);
            [
                mix4(sample(from, red), sample(to, red), progress)[0],
                center[1],
                mix4(sample(from, blue), sample(to, blue), progress)[2],
                center[3],
            ]
        }
        "film-burn" => {
            let seed = f1(param("Seed"));
            let mut p = uv;
            let mut f = [0.0_f32; 3];
            let mut i = 0.0_f32;
            while i < 13.0 {
                let horizontal = ((p[0] * fb_rand1(i, seed) * 6.0 + progress * 8.0)
                    + fb_rand1(i + 1.43, seed))
                .sin();
                let vertical = ((p[1] * fb_rand1(i + 4.4, seed) * 6.0 + progress * 6.0)
                    + fb_rand1(i + 2.4, seed))
                .sin();
                for value in f.iter_mut() {
                    *value += horizontal * vertical;
                }
                let x = p[0]
                    - fb_bilinear(
                        fb_corners([progress * 1.3, progress * 1.3], i + 1.0, seed),
                        [progress * 1.3, progress * 1.3],
                    );
                let sharp = mix1(20.0, 70.0, fb_rand1(i, seed));
                if (x * sharp).abs() < 1.0 {
                    let streak = 1.0
                        - fb_clamps(
                            len2([
                                x,
                                p[1] - fb_smooth_random(
                                    [progress * 0.5, progress * 0.5],
                                    i + 6.25,
                                    seed,
                                ),
                            ]) * sharp,
                        );
                    for value in f.iter_mut() {
                        *value += streak;
                    }
                }
                i += 1.0;
            }
            for value in f.iter_mut() {
                *value += 4.0;
                *value /= 11.0;
            }
            let tint = [1.0, 0.7, 0.6];
            let exponent = [1.0, 2.0 - (progress * PI).sin(), 1.3];
            f = fb_pow3([f[0] * tint[0], f[1] * tint[1], f[2] * tint[2]], exponent);
            let fade = (progress * PI).sin();
            for value in f.iter_mut() {
                *value *= fade;
            }

            p[0] -= 0.5;
            p[1] -= 0.5;
            let stretch = 1.0
                + (fb_smooth_random([progress * 5.0, progress * 5.0], 6.3, seed)
                    * (progress * PI).sin()
                    * 0.05);
            p[0] *= stretch;
            p[1] *= stretch;
            p[0] += 0.5;
            p[1] += 0.5;

            let bluramount = (progress * PI).sin() * 0.03;
            let repeats = 50.0;
            let turned = fb_sigmoid(progress, 10.0);
            let mut blurred = [0.0_f32; 4];
            let mut dir = [1.0_f32, 0.0];
            let turn = [FB_TURN_ANGLE.cos(), FB_TURN_ANGLE.sin()];
            let mut i = 0.0_f32;
            while i < repeats {
                let q = [
                    dir[0] * (fb_rand2([i, p[0] + p[1]]) + bluramount),
                    dir[1] * (fb_rand2([i, p[0] + p[1]]) + bluramount),
                ];
                let uv2 = [p[0] + q[0] * bluramount, p[1] + q[1] * bluramount];
                let c = mix4(sample(from, uv2), sample(to, uv2), turned);
                for (channel, value) in blurred.iter_mut().enumerate() {
                    *value += c[channel];
                }
                dir = [
                    dir[0] * turn[0] - dir[1] * turn[1],
                    dir[0] * turn[1] + dir[1] * turn[0],
                ];
                i += 1.0;
            }
            for value in blurred.iter_mut() {
                *value /= repeats;
            }
            [
                blurred[0] + f[0],
                blurred[1] + f[1],
                blurred[2] + f[2],
                blurred[3],
            ]
        }
        "light-streaks" => {
            let reach = f1(param("reach"));
            let threshold = f1(param("threshold"));
            let intensity = f1(param("intensity"));
            let tint = &param("tint")[..3];
            let blur = f1(param("blur"));
            let vertical = f1(param("vertical")) != 0.0;
            let p = progress;
            let amount = if p < 0.5 {
                smoothstep(0.0, 0.5, p)
            } else {
                (2.0 - 2.0 * p).powf(3.0)
            };
            let peak = amount * amount * amount;
            let m = smoothstep(0.44, 0.56, p);
            let axis = if vertical { [0.0, 1.0] } else { [1.0, 0.0] };
            let jitter =
                ls_hash12([(uv[0] * ratio * 997.0).floor(), (uv[1] * 997.0).floor()]) - 0.5;

            let smear = blur * amount;
            let mut base = [0.0_f32; 3];
            let mut alpha = 0.0_f32;
            let mut total = 0.0_f32;
            for i in 0..6 {
                let t = (i as f32 + 0.5 + jitter) / 6.0 - 0.5;
                let mut w = 1.0 - t.abs();
                total += w;
                let incoming = (i % 2) == 1;
                w *= ls_light_weight(m, incoming);
                let c = ls_light(
                    mirrored([uv[0] + axis[0] * t * smear, uv[1] + axis[1] * t * smear]),
                    m,
                    incoming,
                    from,
                    to,
                );
                for channel in 0..3 {
                    base[channel] += w * c[channel] * c[3];
                }
                alpha += w * c[3];
            }
            for value in base.iter_mut() {
                *value /= total;
            }
            alpha /= total;

            let falloff = 0.25 * reach * amount;
            let knee = mix1(threshold, 0.8 * threshold, peak);
            let mut streak = ls_glow(ls_frame(uv, m, from, to), knee);
            let mut weights = 1.0_f32;
            for k in 1..=11 {
                let d = (0.14 * (k as f32 + 0.8 * jitter)).exp() - 1.0;
                let span = 0.14 * (d + 1.0);
                let hue_mix = smoothstep(0.0, 0.8, d);
                let hue_exp = [(-d * 0.6).exp(), (-d * 0.2).exp(), (-d * -0.15).exp()];
                let w = (-d).exp() * span * 4.0;
                let incoming = (k % 2) == 1;
                let ahead = ls_light(
                    mirrored([uv[0] + axis[0] * d * falloff, uv[1] + axis[1] * d * falloff]),
                    m,
                    incoming,
                    from,
                    to,
                );
                let behind = ls_light(
                    mirrored([uv[0] - axis[0] * d * falloff, uv[1] - axis[1] * d * falloff]),
                    m,
                    !incoming,
                    from,
                    to,
                );
                let ahead_glow = ls_glow(ahead, knee);
                let behind_glow = ls_glow(behind, knee);
                let ahead_weight = ls_light_weight(m, incoming);
                let behind_weight = ls_light_weight(m, !incoming);
                for channel in 0..3 {
                    let hue = mix1(1.0, tint[channel], hue_mix) * hue_exp[channel];
                    streak[channel] += w
                        * hue
                        * (ahead_glow[channel] * ahead_weight
                            + behind_glow[channel] * behind_weight);
                }
                weights += 2.0 * w;
            }
            let compress = intensity * amount * (0.6 + 2.4 * peak) * 2.0 / weights;
            for value in streak.iter_mut() {
                *value = 0.85 * (1.0 - (-(*value * compress)).exp());
            }

            let boost = 1.0 + 0.2 * peak;
            for value in base.iter_mut() {
                *value = (*value * boost).min(alpha);
            }
            let color = [
                base[0] + streak[0] - base[0] * streak[0],
                base[1] + streak[1] - base[1] * streak[1],
                base[2] + streak[2] - base[2] * streak[2],
            ];
            let a = alpha + streak[0].max(streak[1].max(streak[2])) * (1.0 - alpha);
            let divisor = a.max(1e-5);
            [
                (color[0] / divisor).clamp(0.0, 1.0),
                (color[1] / divisor).clamp(0.0, 1.0),
                (color[2] / divisor).clamp(0.0, 1.0),
                a,
            ]
        }
        "tv-off" => {
            let screen_color = v4(param("color"));
            let glow = f1(param("glow"));
            let (t, is_from) = if progress < 0.5 {
                (2.0 * progress, true)
            } else {
                (2.0 - 2.0 * progress, false)
            };
            tv_screen(uv, t, is_from, screen_color, glow, ratio, from, to)
        }
        "camera-shake" => {
            let strength = f1(param("strength"));
            let jolts = f1(param("jolts"));
            let blur = f1(param("blur"));
            let split = f1(param("split"));
            let open = cs_envelope(progress);
            let shutter = 0.8 * blur / jolts * open;
            let lag = 0.2 * split / jolts * open;
            let mut sum_r = [0.0_f32; 2];
            let mut sum_g = [0.0_f32; 2];
            let mut sum_b = [0.0_f32; 2];
            let mut weight_sum = 0.0_f32;
            for i in 0..10 {
                let offset = (i as f32 + 0.5) / 10.0 - 0.5;
                let t = progress + offset * shutter;
                let weight = 1.0 - 1.4 * offset.abs();
                // the cut happens during the exposure: the channels of a tap show the same image
                let incoming = t >= 0.5;
                let r = cs_shot(uv, t + lag, incoming, strength, jolts, ratio, from, to);
                let c = cs_shot(uv, t, incoming, strength, jolts, ratio, from, to);
                let b = cs_shot(uv, t - lag, incoming, strength, jolts, ratio, from, to);
                sum_r[0] += weight * r[0];
                sum_r[1] += weight * r[3];
                sum_g[0] += weight * c[1];
                sum_g[1] += weight * c[3];
                sum_b[0] += weight * b[2];
                sum_b[1] += weight * b[3];
                weight_sum += weight;
            }
            let alpha = (sum_r[1] + sum_g[1] + sum_b[1]) / (3.0 * weight_sum);
            if alpha <= 0.0 {
                return Some([0.0; 4]);
            }
            [
                sum_r[0] / sum_r[1].max(1e-5),
                sum_g[0] / sum_g[1].max(1e-5),
                sum_b[0] / sum_b[1].max(1e-5),
                alpha,
            ]
        }
        "defocus-blur" => {
            let blur_size = f1(param("blurSize"));
            let half = 0.5;
            let d = if progress < half {
                mix1(0.0, blur_size, progress / half)
            } else {
                mix1(blur_size, 0.0, (progress - half) / half)
            };
            let offsets = [
                [-0.326, -0.406],
                [-0.840, -0.074],
                [-0.696, 0.457],
                [-0.203, 0.621],
                [0.962, -0.195],
                [0.473, -0.480],
                [0.519, 0.767],
                [0.185, -0.893],
                [0.507, 0.064],
                [0.896, 0.412],
                [-0.322, -0.933],
                [-0.792, -0.598],
            ];
            let mut c0 = sample(from, uv);
            let mut c1 = sample(to, uv);
            for offset in offsets {
                let tap = [offset[0] * d + uv[0], offset[1] * d + uv[1]];
                c0 = add4(c0, sample(from, tap));
                c1 = add4(c1, sample(to, tap));
            }
            for channel in 0..4 {
                c0[channel] /= 13.0;
                c1[channel] /= 13.0;
            }
            mix4(c0, c1, progress)
        }
        "flash-fade" => {
            let color = &param("color")[..3];
            let mut brightened_from = sample(from, uv);
            let mut brightened_to = sample(to, uv);
            for channel in 0..3 {
                brightened_from[channel] += progress * color[channel];
                brightened_to[channel] += (1.0 - progress) * color[channel];
            }
            mix4(brightened_from, brightened_to, progress)
        }
        "glitch-displace" => {
            let color1 = sample(from, uv);
            let color2 = sample(to, uv);
            let disp = gd_displace(color1, uv, 0.33, 0.7, 1.0 - gd_ease1(progress));
            let disp2 = gd_displace(color2, uv, 0.33, 0.5, gd_ease2(progress));
            let d_color1 = sample(to, disp);
            let d_color2 = sample(from, disp2);
            let val = gd_ease1(progress);
            // the original's own luminance weights, not the grayscale helper's Rec.709 ones
            let grey = 0.299 * d_color2[0].min(d_color1[0])
                + 0.587 * d_color2[1].min(d_color1[1])
                + 0.114 * d_color2[2].min(d_color1[2]);
            let greyed = with_rgb([grey * 2.0, grey * 2.0, grey * 2.0], d_color2[3]);
            let c1 = mix4(color1, greyed, smoothstep(0.0, 0.5, progress));
            let c2 = mix4(color2, d_color1, smoothstep(1.0, 0.5, progress));
            mix4(c1, c2, val)
        }
        "overexposure" => {
            let strength = f1(param("strength"));
            let from_c = sample(from, uv);
            let to_c = sample(to, uv);
            let from_m = 1.0 - progress + (PI * progress).sin() * strength;
            let to_m = progress + (PI * progress).sin() * strength;
            [
                from_c[0] * from_c[3] * from_m + to_c[0] * to_c[3] * to_m,
                from_c[1] * from_c[3] * from_m + to_c[1] * to_c[3] * to_m,
                from_c[2] * from_c[3] * from_m + to_c[2] * to_c[3] * to_m,
                mix1(from_c[3], to_c[3], progress),
            ]
        }
        "shockwave" => {
            let tile_size = f1(param("tileSize"));
            let scatter = f1(param("scatter"));
            let diagonal = f1(param("diagonal"));
            let prism = f1(param("prism"));
            let glow = f1(param("glow"));
            let size = tile_size.max(0.008);
            let grid = [
                (ratio / size).floor().max(1.0),
                (1.0 / size).floor().max(1.0),
            ];
            let cell = [(uv[0] * grid[0]).floor(), (uv[1] * grid[1]).floor()];
            let cell_uv = [fract(uv[0] * grid[0]), fract(uv[1] * grid[1])];
            let center = [(cell[0] + 0.5) / grid[0], (cell[1] + 0.5) / grid[1]];
            let sweep = mix1(
                center[0],
                0.64 * center[0] + 0.36 * (1.0 - center[1]),
                diagonal.clamp(0.0, 1.0),
            );
            let noise = sw_hash(cell);
            let start = 0.62 * sweep + 0.07 * noise;
            let t = ((progress - start) / 0.29).clamp(0.0, 1.0);
            let movement = t * scatter.clamp(0.0, 1.5);
            let wobble = sw_hash([cell[0] + 19.3, cell[1] + 7.7]) * 2.0 - 1.0;
            let drift = [0.65 * wobble * movement, -0.95 * movement];
            let moving = [cell_uv[0] - drift[0], cell_uv[1] - drift[1]];
            let inside = step(0.012, moving[0])
                * step(moving[0], 0.988)
                * step(0.012, moving[1])
                * step(moving[1], 0.988);
            let tile_shape = mix1(1.0, inside, smoothstep(0.0, 0.13, t));
            let old_visibility = 1.0 - smoothstep(0.48, 0.87, t);
            let old_mask = tile_shape * old_visibility;
            let old_uv = [
                (uv[0] - drift[0] / grid[0]).clamp(0.0, 1.0),
                (uv[1] - drift[1] / grid[1]).clamp(0.0, 1.0),
            ];
            let mut old_color = sample(from, old_uv);
            let flare = (SHOCKWAVE_PI * t).sin();
            let shift = [0.006 * prism * flare, -0.002 * prism * flare];
            let offset_color = sample(
                from,
                [
                    (old_uv[0] + shift[0]).clamp(0.0, 1.0),
                    (old_uv[1] + shift[1]).clamp(0.0, 1.0),
                ],
            );
            old_color[0] = offset_color[0];
            let mut result = mix4(sample(to, uv), old_color, old_mask);
            let edge_distance = moving[0]
                .min(1.0 - moving[0])
                .min(moving[1])
                .min(1.0 - moving[1]);
            let edge = (1.0 - smoothstep(0.0, 0.10, edge_distance)) * inside;
            let cyan = [0.12, 0.95, 1.0];
            let pink = [1.0, 0.20, 0.65];
            let rim = sw_hash([cell[0] + 5.4, cell[1] + 28.6]);
            for channel in 0..3 {
                let rim_color = mix1(cyan[channel], pink[channel], rim);
                result[channel] = (result[channel]
                    + rim_color * edge * flare * glow * old_mask * 0.60)
                    .clamp(0.0, 1.0);
            }
            result
        }
        "motion-blur-slide" => {
            let easing_time = mb_key_spline(progress, 0.68, 0.01, 0.17, 0.98);
            let blur =
                (mb_normpdf(easing_time) - (-5.0_f32).exp()).max(0.0) / (1.0 - (-5.0_f32).exp());
            // The original writes 180.0 / 180.0 * 3.14159 (a half turn in radians).
            let rotation = MOTION_BLUR_HALF_TURN;
            let first_angle = if easing_time <= 0.5 {
                rotation * easing_time
            } else {
                -rotation + rotation * easing_time
            };
            let mut current = uv;
            current[1] *= 1.0 / ratio;
            current = mb_rotate_uv(current, first_angle, [1.0, 0.0]);
            current[1] *= ratio;

            // frame timeInterval by fps=30
            let time_interval = 0.0167 * 2.0;
            let next_angle = if easing_time <= 0.5 {
                rotation * (easing_time + time_interval)
            } else {
                -rotation + rotation * (easing_time + time_interval)
            };
            let mut next = uv;
            next[1] *= 1.0 / ratio;
            next = mb_rotate_uv(next, next_angle, [1.0, 0.0]);
            next[1] *= ratio;

            let speed = [
                (next[0] - current[0]) / time_interval * blur * 0.5,
                (next[1] - current[1]) / time_interval * blur * 0.5,
            ];
            mb_blur(current, speed, easing_time > 0.5, from, to)
        }
        "barn-door" => {
            let regress = 1.0 - progress;
            let s = 2.0 - ((uv[0] - 0.5) / (regress - 1.0)).abs() - 2.0 * regress;
            mix4(sample(from, uv), sample(to, uv), smoothstep(0.0, 0.5, s))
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

// ---- Stage 1 order B5 helpers -------------------------------------------------------------

/// The hashed vec3 the newer motion-blur presets use. `fract(vec3(p.xyx) * k)` with the
/// multipliers of each preset folded into the caller.
fn whip_hash(p: [f32; 2]) -> f32 {
    let mut p3 = [
        fract(p[0] * 0.1031),
        fract(p[1] * 0.1030),
        fract(p[0] * 0.0973),
    ];
    let spread = p3[0] * (p3[1] + 33.33) + p3[1] * (p3[2] + 33.33) + p3[2] * (p3[0] + 33.33);
    for value in p3.iter_mut() {
        *value += spread;
    }
    fract((p3[0] + p3[1]) * p3[2])
}

/// LightStreaks' tap hash is the same formula.
fn ls_hash12(v: [f32; 2]) -> f32 {
    whip_hash(v)
}

/// WhipSpin's camera roll at time t.
fn roll_angle(t: f32, turns: f32) -> f32 {
    let half_turn = PI * turns;
    if t < 0.5 {
        let x = 2.0 * t;
        return half_turn * x * x * x;
    }
    let x = 2.0 - 2.0 * t;
    -half_turn * x * x * x
}

/// WhipTilt's tilt at time t: slow start, whip in the middle, slow landing.
fn tilt(t: f32) -> f32 {
    let h = 1.0 - (2.0 * t - 1.0).abs();
    let e = 0.5 * h * h * h * h;
    if t < 0.5 { e } else { 1.0 - e }
}

/// fold the coordinates back into the image: GLSL `mirror` on the whip presets.
fn fold_mirror(v: [f32; 2]) -> [f32; 2] {
    let m = [
        v[0] - 2.0 * (v[0] / 2.0).floor(),
        v[1] - 2.0 * (v[1] / 2.0).floor(),
    ];
    [
        mix1(m[0], 2.0 - m[0], step(1.0, m[0])),
        mix1(m[1], 2.0 - m[1], step(1.0, m[1])),
    ]
}

const GF_EDGE: f32 = 0.0012;
const GF_EYE: f32 = 2.2;
const GF_STAGGER: f32 = 0.55;
const GF_LIGHT: [f32; 2] = [-0.45, 0.3];

fn gf_hash12(v: [f32; 2]) -> f32 {
    let mut v3 = [
        fract(v[0] * 0.1031),
        fract(v[1] * 0.1031),
        fract(v[0] * 0.1031),
    ];
    let spread = v3[0] * (v3[1] + 33.33) + v3[1] * (v3[2] + 33.33) + v3[2] * (v3[0] + 33.33);
    for value in v3.iter_mut() {
        *value += spread;
    }
    fract((v3[0] + v3[1]) * v3[2])
}

fn gf_ease_in_out(t: f32) -> f32 {
    mix1(t, t * t * (3.0 - 2.0 * t), 0.7)
}

fn gf_pause_part(pause: f32) -> f32 {
    pause.clamp(0.05, 0.4)
}

fn gf_flip_time(cell: [f32; 2], grid: [f32; 2], q: f32, stagger: f32, randomness: f32) -> f32 {
    let wave = (cell[0] + (grid[1] - 1.0 - cell[1])) / (grid[0] + grid[1] - 2.0).max(1.0);
    let order = mix1(
        wave,
        gf_hash12([cell[0] + 7.31, cell[1] + 7.31]),
        randomness.clamp(0.0, 1.0),
    );
    gf_ease_in_out(((q - order * stagger) / (1.0 - stagger)).clamp(0.0, 1.0))
}

fn gf_gap_amount(progress: f32, pause: f32) -> f32 {
    let pp = gf_pause_part(pause);
    smoothstep(0.0, pp, progress) * (1.0 - smoothstep(1.0 - pp, 1.0, progress))
}

fn gf_aa(d: f32, e: f32) -> f32 {
    (d / (2.0 * e).max(1e-6) + 0.5).clamp(0.0, 1.0)
}

fn gf_box_shadow(p: [f32; 2], half_size: [f32; 2], blur: f32) -> f32 {
    let d = [p[0].abs() - half_size[0], p[1].abs() - half_size[1]];
    let dist = len2([d[0].max(0.0), d[1].max(0.0)]) + d[0].max(d[1]).min(0.0);
    1.0 - smoothstep(-blur, blur, dist)
}

const CURL_MIN_AMOUNT: f32 = -0.4;
const CURL_MAX_AMOUNT: f32 = 1.5;
const CURL_SCALE: f32 = 512.0;
const CURL_SHARPNESS: f32 = 3.0;
const CURL_CYLINDER_RADIUS: f32 = 1.0 / PI / 2.0;

type Mat3 = [[f32; 3]; 3];

/// Column-major, like the GLSL `mat3 * vec3`.
fn mat3_mul(m: Mat3, v: [f32; 3]) -> [f32; 3] {
    [
        m[0][0] * v[0] + m[1][0] * v[1] + m[2][0] * v[2],
        m[0][1] * v[0] + m[1][1] * v[1] + m[2][1] * v[2],
        m[0][2] * v[0] + m[1][2] * v[1] + m[2][2] * v[2],
    ]
}

fn curl_radius() -> f32 {
    1.0 / PI / 2.0
}

fn clamp_unit(x: f32) -> f32 {
    x.clamp(-1.0, 1.0)
}

fn curl_hit_point(hit_angle: f32, point: [f32; 3], rrotation: Mat3) -> [f32; 3] {
    mat3_mul(rrotation, [point[0], hit_angle / (2.0 * PI), point[2]])
}

fn curl_anti_alias(color1: [f32; 4], color2: [f32; 4], distanc: f32) -> [f32; 4] {
    let scaled = distanc * CURL_SCALE;
    if scaled < 0.0 {
        return color2;
    }
    if scaled > 2.0 {
        return color1;
    }
    let dd = (1.0 - scaled / 2.0).powf(CURL_SHARPNESS);
    [
        (color2[0] - color1[0]) * dd + color1[0],
        (color2[1] - color1[1]) * dd + color1[1],
        (color2[2] - color1[2]) * dd + color1[2],
        (color2[3] - color1[3]) * dd + color1[3],
    ]
}

fn curl_distance_to_edge(point: [f32; 3]) -> f32 {
    let mut dx = (if point[0] > 0.5 {
        1.0 - point[0]
    } else {
        point[0]
    })
    .abs();
    let mut dy = (if point[1] > 0.5 {
        1.0 - point[1]
    } else {
        point[1]
    })
    .abs();
    if point[0] < 0.0 {
        dx = -point[0];
    }
    if point[0] > 1.0 {
        dx = point[0] - 1.0;
    }
    if point[1] < 0.0 {
        dy = -point[1];
    }
    if point[1] > 1.0 {
        dy = point[1] - 1.0;
    }
    if (point[0] < 0.0 || point[0] > 1.0) && (point[1] < 0.0 || point[1] > 1.0) {
        return len2([dx, dy]);
    }
    dx.min(dy)
}

fn curl_see_through(
    yc: f32,
    p: [f32; 2],
    rotation: Mat3,
    rrotation: Mat3,
    cylinder_angle: f32,
    from: &Sample<'_>,
    to: &Sample<'_>,
) -> [f32; 4] {
    let radius = curl_radius();
    let hit_angle = PI - (clamp_unit(yc / radius).acos() - cylinder_angle);
    let point = curl_hit_point(hit_angle, mat3_mul(rotation, [p[0], p[1], 1.0]), rrotation);
    if yc <= 0.0 && (point[0] < 0.0 || point[1] < 0.0 || point[0] > 1.0 || point[1] > 1.0) {
        return sample(to, p);
    }
    if yc > 0.0 {
        return sample(from, p);
    }
    let color = sample(from, [point[0], point[1]]);
    curl_anti_alias(color, [0.0; 4], curl_distance_to_edge(point))
}

#[allow(clippy::too_many_arguments)]
fn curl_see_through_with_shadow(
    yc: f32,
    p: [f32; 2],
    point: [f32; 3],
    rotation: Mat3,
    rrotation: Mat3,
    amount: f32,
    cylinder_angle: f32,
    from: &Sample<'_>,
    to: &Sample<'_>,
) -> [f32; 4] {
    let mut shadow = curl_distance_to_edge(point) * 30.0;
    shadow = (1.0 - shadow) / 3.0;
    if shadow < 0.0 {
        shadow = 0.0;
    } else {
        shadow *= amount;
    }
    let shadow_color = curl_see_through(yc, p, rotation, rrotation, cylinder_angle, from, to);
    [
        shadow_color[0] - shadow,
        shadow_color[1] - shadow,
        shadow_color[2] - shadow,
        shadow_color[3],
    ]
}

fn curl_backside(yc: f32, point: [f32; 3], from: &Sample<'_>) -> [f32; 4] {
    let color = sample(from, [point[0], point[1]]);
    let radius = curl_radius();
    let mut gray = (color[0] + color[2] + color[1]) / 15.0;
    gray +=
        (8.0 / 10.0) * ((1.0 - (yc / radius).abs()).max(0.0).powf(2.0 / 10.0) / 2.0 + (5.0 / 10.0));
    [gray, gray, gray, color[3]]
}

#[allow(clippy::too_many_arguments)]
#[allow(unused_assignments)]
fn curl_behind_surface(
    p: [f32; 2],
    yc_in: f32,
    point_in: [f32; 3],
    rrotation: Mat3,
    amount: f32,
    cylinder_angle: f32,
    _from: &Sample<'_>,
    to: &Sample<'_>,
) -> [f32; 4] {
    let radius = curl_radius();
    let safe_amount = if amount >= 0.0 {
        amount.max(1e-4)
    } else {
        amount.min(-1e-4)
    };
    let mut shado = (1.0 - ((-radius - yc_in) / safe_amount * 7.0)) / 6.0;
    shado *= 1.0 - (point_in[0] - 0.5).abs();

    let yc = -radius - radius - yc_in;

    let hit_angle = (clamp_unit(yc / radius).acos() + cylinder_angle) - PI;
    let point = curl_hit_point(hit_angle, point_in, rrotation);

    if yc < 0.0
        && point[0] >= 0.0
        && point[1] >= 0.0
        && point[0] <= 1.0
        && point[1] <= 1.0
        && (hit_angle < PI || amount > 0.5)
    {
        let dx = point[0] - 0.5;
        let dy = point[1] - 0.5;
        shado = 1.0 - (len2([dx, dy]) / (71.0 / 100.0));
        let nyc = -yc / radius;
        shado *= nyc * nyc * nyc;
        shado *= 0.5;
    } else {
        shado = 0.0;
    }
    let to_color = sample(to, p);
    [
        to_color[0] - shado,
        to_color[1] - shado,
        to_color[2] - shado,
        to_color[3],
    ]
}

/// HeartWipe's phase and beat are the literals 3.14159265 and 6.28318531 in the original GLSL,
/// not PI and TAU; kept exact so the port matches.
#[allow(clippy::approx_constant)]
const HEART_PI: f32 = 3.14159265;
#[allow(clippy::approx_constant)]
const HEART_TAU: f32 = 6.28318531;

const HEART_O: [f32; 2] = [0.0, 0.55];
const LOBE: [f32; 2] = [0.25, 0.75];
const LOBE_R: f32 = 0.35355339;

fn dot2(v: [f32; 2]) -> f32 {
    v[0] * v[0] + v[1] * v[1]
}

fn sd_heart(p_in: [f32; 2]) -> f32 {
    let p = [p_in[0].abs(), p_in[1]];
    if p[0] + p[1] > 1.0 {
        return len2([p[0] - LOBE[0], p[1] - LOBE[1]]) - LOBE_R;
    }
    let half = 0.5 * (p[0] + p[1]).max(0.0);
    let to_notch = dot2([p[0] - 0.0, p[1] - 1.0]);
    let to_side = dot2([p[0] - half, p[1] - half]);
    to_notch.min(to_side).sqrt() * sign(p[0] - p[1])
}

fn heart_scale(p: [f32; 2]) -> f32 {
    let l = len2(p);
    if l < 1e-6 {
        return 0.0;
    }
    let d = [p[0].abs() / l, p[1] / l];
    let m = [HEART_O[0] - LOBE[0], HEART_O[1] - LOBE[1]];
    let b = m[0] * d[0] + m[1] * d[1];
    let t_disk = -b + (b * b - dot2(m) + LOBE_R * LOBE_R).sqrt();
    let t_side = if d[0] > d[1] {
        HEART_O[1] / (d[0] - d[1])
    } else {
        1e6
    };
    let t_top = if d[0] + d[1] > 0.0 {
        (1.0 - HEART_O[1]) / (d[0] + d[1])
    } else {
        1e6
    };
    l / t_disk.max(t_side.min(t_top))
}

const STAR_ANGLE: f32 = 1.2566370614359172;

fn star_rotate(v: [f32; 2], theta: f32) -> [f32; 2] {
    let (c, s) = (theta.cos(), theta.sin());
    [c * v[0] - s * v[1], s * v[0] + c * v[1]]
}

fn star_in_star(uv: [f32; 2], center: [f32; 2], radius: f32, star_rotation: f32) -> bool {
    let mut uv_centered = [uv[0] - center[0], uv[1] - center[1]];
    uv_centered = star_rotate(uv_centered, star_rotation * STAR_ANGLE);
    let theta = uv_centered[1].atan2(uv_centered[0]) + PI;
    let uv_rotated = star_rotate(
        uv_centered,
        -STAR_ANGLE * ((theta / STAR_ANGLE).floor() + 0.5),
    );
    let slope = 0.3;
    if uv_rotated[1] > 0.0 {
        radius + uv_rotated[0] * slope > uv_rotated[1]
    } else {
        -radius - uv_rotated[0] * slope < uv_rotated[1]
    }
}

const SQRT_3: f32 = 1.7320508075688772;

#[derive(Clone, Copy)]
struct Hex {
    q: f32,
    r: f32,
    s: f32,
}

fn hex_create(q: f32, r: f32) -> Hex {
    Hex { q, r, s: -q - r }
}

fn hex_round(hex: Hex) -> Hex {
    let mut q = (hex.q + 0.5).floor();
    let mut r = (hex.r + 0.5).floor();
    // The third branch only rewrites `s`, which hex_create recomputes as -q - r.
    let s = (hex.s + 0.5).floor();
    let delta_q = (q - hex.q).abs();
    let delta_r = (r - hex.r).abs();
    let delta_s = (s - hex.s).abs();
    if delta_q > delta_r && delta_q > delta_s {
        q = -r - s;
    } else if delta_r > delta_s {
        r = -q - s;
    }
    hex_create(q, r)
}

fn hex_from_point(point_in: [f32; 2], size: f32, ratio: f32) -> Hex {
    let point = [
        (point_in[0] - 0.5) / size,
        (point_in[1] / ratio - 0.5) / size,
    ];
    let q = (SQRT_3 / 3.0) * point[0] + (-1.0 / 3.0) * point[1];
    let r = 0.0 * point[0] + (2.0 / 3.0) * point[1];
    hex_round(hex_create(q, r))
}

fn hex_point_from(hex: Hex, size: f32, ratio: f32) -> [f32; 2] {
    let x = (SQRT_3 * hex.q + (SQRT_3 / 2.0) * hex.r) * size + 0.5;
    let y = (0.0 * hex.q + (3.0 / 2.0) * hex.r) * size + 0.5;
    [x, y * ratio]
}

/// FilmBurn turns its taps by degrees(360 / 50) radians, written out in the original.
#[allow(clippy::excessive_precision)]
const FB_TURN_ANGLE: f32 = 412.5296125;

fn fb_sigmoid(x: f32, a: f32) -> f32 {
    let mut b = (x * 2.0).powf(a) / 2.0;
    if x > 0.5 {
        b = 1.0 - (2.0 - (x * 2.0)).powf(a) / 2.0;
    }
    b
}

fn fb_rand1(co: f32, seed: f32) -> f32 {
    fract(((co * 24.9898) + seed).sin() * 43758.5453)
}

fn fb_rand2(co: [f32; 2]) -> f32 {
    fract((co[0] * 12.9898 + co[1] * 78.233).sin() * 43758.5453)
}

fn fb_apow(a: f32, b: f32) -> f32 {
    a.abs().powf(b) * sign(b)
}

fn fb_pow3(a: [f32; 3], b: [f32; 3]) -> [f32; 3] {
    [
        fb_apow(a[0], b[0]),
        fb_apow(a[1], b[1]),
        fb_apow(a[2], b[2]),
    ]
}

fn fb_ease(x: f32) -> f32 {
    if x > 0.5 {
        1.0 - 2.0 * (1.0 - x) * (1.0 - x)
    } else {
        2.0 * x * x
    }
}

fn fb_random(co: [f32; 2], k: f32, seed: f32) -> f32 {
    fract(
        (((co[0] + 10.0) * (12.9898 + (k * 0.5))) + ((co[1] + 10.0) * (78.233 + seed))).sin()
            * 43758.5453,
    )
}

fn fb_corners(co: [f32; 2], k: f32, seed: f32) -> [f32; 4] {
    let c = [co[0].floor(), co[1].floor()];
    [
        fb_random(c, k, seed),
        fb_random([c[0] + 1.0, c[1]], k, seed),
        fb_random([c[0], c[1] + 1.0], k, seed),
        fb_random([c[0] + 1.0, c[1] + 1.0], k, seed),
    ]
}

fn fb_bilinear(v: [f32; 4], co: [f32; 2]) -> f32 {
    let x = fb_ease(fract(co[0]));
    mix1(
        mix1(v[0], v[1], x),
        mix1(v[2], v[3], x),
        fb_ease(fract(co[1])),
    )
}

fn fb_smooth_random(co: [f32; 2], shft: f32, seed: f32) -> f32 {
    let lower = fb_corners(co, shft.floor(), seed);
    let upper = fb_corners(co, (shft + 1.0).floor(), seed);
    let mixed = [
        mix1(lower[0], upper[0], fb_ease(fract(shft))),
        mix1(lower[1], upper[1], fb_ease(fract(shft))),
        mix1(lower[2], upper[2], fb_ease(fract(shft))),
        mix1(lower[3], upper[3], fb_ease(fract(shft))),
    ];
    fb_bilinear(mixed, co)
}

fn fb_clamps(x: f32) -> f32 {
    x.clamp(0.0, 1.0)
}

fn ls_frame(st: [f32; 2], m: f32, from: &Sample<'_>, to: &Sample<'_>) -> [f32; 4] {
    if m <= 0.0 {
        return sample(from, st);
    }
    if m >= 1.0 {
        return sample(to, st);
    }
    mix4(sample(from, st), sample(to, st), m)
}

fn ls_glow(c: [f32; 4], knee: f32) -> [f32; 3] {
    let lum = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
    let amount = smoothstep(knee, knee + 0.2, lum);
    [
        c[0] * c[3] * amount,
        c[1] * c[3] * amount,
        c[2] * c[3] * amount,
    ]
}

fn ls_light(st: [f32; 2], m: f32, incoming: bool, from: &Sample<'_>, to: &Sample<'_>) -> [f32; 4] {
    if m <= 0.0 {
        return sample(from, st);
    }
    if m >= 1.0 {
        return sample(to, st);
    }
    if incoming {
        sample(to, st)
    } else {
        sample(from, st)
    }
}

fn ls_light_weight(m: f32, incoming: bool) -> f32 {
    if m <= 0.0 || m >= 1.0 {
        return 1.0;
    }
    if incoming { 2.0 * m } else { 2.0 * (1.0 - m) }
}

fn tv_get_color(uv: [f32; 2], is_from: bool, from: &Sample<'_>, to: &Sample<'_>) -> [f32; 4] {
    if is_from {
        sample(from, uv)
    } else {
        sample(to, uv)
    }
}

#[allow(clippy::too_many_arguments)]
fn tv_screen(
    uv: [f32; 2],
    t: f32,
    is_from: bool,
    screen_color: [f32; 4],
    glow: f32,
    ratio: f32,
    from: &Sample<'_>,
    to: &Sample<'_>,
) -> [f32; 4] {
    let collapse = smoothstep(0.0, 0.4, t);
    let shrink = smoothstep(0.3, 0.65, t);
    let fade = 0.4 * smoothstep(0.75, 1.0, t);
    let radius = 0.01 * (1.0 - fade);
    let size = [
        mix1(0.5 * ratio, radius, shrink),
        mix1(0.5, radius, collapse),
    ];
    let p = [(uv[0] - 0.5) * ratio, uv[1] - 0.5];
    let q = [
        (0.5 + 0.5 * p[0] / size[0]).clamp(0.0, 1.0),
        (0.5 + 0.5 * p[1] / size[1]).clamp(0.0, 1.0),
    ];
    let c = tv_get_color(q, is_from, from, to);
    let white = smoothstep(0.4, 1.0, collapse);
    let light = [
        mix1((c[0] * (1.0 + 2.0 * collapse)).min(1.0), 1.0, white),
        mix1((c[1] * (1.0 + 2.0 * collapse)).min(1.0), 1.0, white),
        mix1((c[2] * (1.0 + 2.0 * collapse)).min(1.0), 1.0, white),
        c[3],
    ];
    let d = [p[0].abs() - size[0], p[1].abs() - size[1]];
    let dist = len2([d[0].max(0.0), d[1].max(0.0)]) + d[0].max(d[1]).min(0.0);
    let inside = (1.0 - dist / 0.004).clamp(0.0, 1.0);
    let mid = tv_get_color([0.5, 0.5], is_from, from, to);
    let halo = [
        mix1(mix1(mid[0], 1.0, 0.7), 1.0, shrink),
        mix1(mix1(mid[1], 1.0, 0.7), 0.92, shrink),
        mix1(mix1(mid[2], 1.0, 0.7), 0.8, shrink),
        mid[3],
    ];
    let h = 1.0 - (-2.0 * glow * white * (-(dist.max(0.0)) / (0.02 + 0.04 * shrink)).exp()).exp();
    let col = mix4(screen_color, halo, h * (1.0 - fade));
    mix4(col, light, inside * (1.0 - fade))
}

// ---- Stage 1 order B6 helpers -------------------------------------------------------------

/// CameraShake's `hash12`: the same formula as `gf_hash12`, kept under its own name.
fn cs_hash12(v: [f32; 2]) -> f32 {
    let mut v3 = [
        fract(v[0] * 0.1031),
        fract(v[1] * 0.1031),
        fract(v[0] * 0.1031),
    ];
    let spread = v3[0] * (v3[1] + 33.33) + v3[1] * (v3[2] + 33.33) + v3[2] * (v3[0] + 33.33);
    for value in v3.iter_mut() {
        *value += spread;
    }
    fract((v3[0] + v3[1]) * v3[2])
}

/// GLSL `mirror(v) = 1 - abs(1 - mod(v, 2))`, per component.
fn cs_mirror(v: [f32; 2]) -> [f32; 2] {
    let m = [
        v[0] - 2.0 * (v[0] / 2.0).floor(),
        v[1] - 2.0 * (v[1] / 2.0).floor(),
    ];
    [1.0 - (1.0 - m[0]).abs(), 1.0 - (1.0 - m[1]).abs()]
}

/// the camera position at jolt key k: offset (x, y) and roll, each in -1..1
fn cs_jolt(k: f32) -> [f32; 3] {
    let a = 2.4 * k + 1.2 * cs_hash12([k, 11.0]);
    let m = 0.55 + 0.45 * cs_hash12([k, 23.0]);
    [m * a.cos(), m * a.sin(), 2.0 * cs_hash12([k, 37.0]) - 1.0]
}

fn cs_envelope(t: f32) -> f32 {
    let h = (1.6 * (1.0 - (2.0 * t - 1.0).abs())).clamp(0.0, 1.0);
    h * h * (3.0 - 2.0 * h)
}

/// the image seen by the camera at time t (in progress units), premultiplied
#[allow(clippy::too_many_arguments)]
fn cs_shot(
    uv: [f32; 2],
    t: f32,
    incoming: bool,
    strength: f32,
    jolts: f32,
    ratio: f32,
    from: &Sample<'_>,
    to: &Sample<'_>,
) -> [f32; 4] {
    let env = cs_envelope(t);
    // a key every 1/jolts, one of them exactly at the cut
    let s = (t - 0.5) * jolts;
    let k = s.floor();
    let g = 1.0 - (s - k);
    let e = 1.0 - g * g * g;
    let from_jolt = cs_jolt(k);
    let to_jolt = cs_jolt(k + 1.0);
    let j = [
        mix1(from_jolt[0], to_jolt[0], e) * env,
        mix1(from_jolt[1], to_jolt[1], e) * env,
        mix1(from_jolt[2], to_jolt[2], e) * env,
    ];
    let omax = 0.14 * strength * env;
    let rmax = 0.07 * strength * env;
    let off = [j[0] * omax, j[1] * omax];
    let roll = j[2] * rmax;
    // zoom in just enough that the frame edges never show, for any offset and roll up to these
    let zoom = (rmax.cos() + rmax.sin() * ratio.max(1.0 / ratio)) / (1.0 - 2.0 * omax);
    let qx = (uv[0] - 0.5) * ratio;
    let qy = uv[1] - 0.5;
    // GLSL mat2(cos, sin, -sin, cos) is column-major: (c*x - s*y, s*x + c*y)
    let (c, s) = (roll.cos(), roll.sin());
    let r = [(c * qx - s * qy) / zoom, (s * qx + c * qy) / zoom];
    let p = cs_mirror([r[0] / ratio + 0.5 + off[0], r[1] + 0.5 + off[1]]);
    let color = if incoming {
        sample(to, p)
    } else {
        sample(from, p)
    };
    [
        color[0] * color[3],
        color[1] * color[3],
        color[2] * color[3],
        color[3],
    ]
}

/// GlitchDisplace's random() wraps by the literal 3.14 in the original GLSL; kept exactly.
#[allow(clippy::approx_constant)]
const GLITCH_DISPLACE_MOD: f32 = 3.14;

fn gd_random(co: [f32; 2]) -> f32 {
    let dt = co[0] * 12.9898 + co[1] * 78.233;
    // GLSL mod(dt, 3.14)
    let sn = dt - GLITCH_DISPLACE_MOD * (dt / GLITCH_DISPLACE_MOD).floor();
    fract(sn.sin() * 43758.5453)
}

fn gd_voronoi(x: [f32; 2]) -> f32 {
    let p = [x[0].floor(), x[1].floor()];
    let f = [fract(x[0]), fract(x[1])];
    let mut res = 8.0_f32;
    for j in -1..=1 {
        for i in -1..=1 {
            let b = [i as f32, j as f32];
            let rnd = gd_random([p[0] + b[0], p[1] + b[1]]);
            let r = [b[0] - f[0] + rnd, b[1] - f[1] + rnd];
            res = res.min(r[0] * r[0] + r[1] * r[1]);
        }
    }
    res.sqrt()
}

fn gd_displace(
    tex: [f32; 4],
    tex_coord: [f32; 2],
    dot_depth: f32,
    texture_depth: f32,
    strength: f32,
) -> [f32; 2] {
    // the original computes these three and never uses them
    let _b = gd_voronoi([0.003 * tex_coord[0] + 2.0, 0.003 * tex_coord[1] + 2.0]);
    let _g = gd_voronoi([0.2 * tex_coord[0], 0.2 * tex_coord[1]]);
    let _r = gd_voronoi([tex_coord[0] - 1.0, tex_coord[1] - 1.0]);
    let mut dis = [0.0_f32; 4];
    for channel in 0..4 {
        dis[channel] = tex[channel] * dot_depth + 1.0 - tex[channel] * texture_depth;
    }

    dis[0] = dis[0] - 1.0 + texture_depth * dot_depth;
    dis[1] = dis[1] - 1.0 + texture_depth * dot_depth;
    dis[0] *= strength;
    dis[1] *= strength;
    [tex_coord[0] + dis[0] - 0.0, tex_coord[1] + dis[1]]
}

fn gd_ease1(t: f32) -> f32 {
    if t == 0.0 || t == 1.0 {
        return t;
    }
    if t < 0.5 {
        return 0.5 * 2.0_f32.powf((20.0 * t) - 10.0);
    }
    -0.5 * 2.0_f32.powf(10.0 - (t * 20.0)) + 1.0
}

fn gd_ease2(t: f32) -> f32 {
    if t == 1.0 {
        return t;
    }
    1.0 - 2.0_f32.powf(-10.0 * t)
}

fn sw_hash(p: [f32; 2]) -> f32 {
    fract((p[0] * 127.1 + p[1] * 311.7).sin() * 43758.5453123)
}

fn mb_rand(co: [f32; 2]) -> f32 {
    fract((co[0] * 12.9898 + co[1] * 78.233).sin() * 43758.5453)
}

/// Premultiplied sums, so that transparent samples do not darken the blur.
fn mb_blur(
    st: [f32; 2],
    speed: [f32; 2],
    incoming: bool,
    from: &Sample<'_>,
    to: &Sample<'_>,
) -> [f32; 4] {
    let tex_coord = st;
    let mut color = [0.0_f32; 3];
    let mut alpha = 0.0_f32;
    let mut total = 0.0_f32;
    let offset = mb_rand(st);
    for i in 0..=20 {
        let percent = (i as f32 + offset) / 20.0;
        let weight = 4.0 * (percent - percent * percent);
        let new_uv = [
            fract(tex_coord[0] + speed[0] * percent),
            fract(tex_coord[1] + speed[1] * percent),
        ];
        let c = if incoming {
            sample(to, new_uv)
        } else {
            sample(from, new_uv)
        };
        for (channel, value) in color.iter_mut().enumerate() {
            *value += c[channel] * c[3] * weight;
        }
        alpha += c[3] * weight;
        total += weight;
    }
    let divisor = alpha.max(1e-5);
    [
        color[0] / divisor,
        color[1] / divisor,
        color[2] / divisor,
        alpha / total,
    ]
}

fn mb_a(a1: f32, a2: f32) -> f32 {
    1.0 - 3.0 * a2 + 3.0 * a1
}

fn mb_b(a1: f32, a2: f32) -> f32 {
    3.0 * a2 - 6.0 * a1
}

fn mb_c(a1: f32) -> f32 {
    3.0 * a1
}

fn mb_slope(t: f32, a1: f32, a2: f32) -> f32 {
    3.0 * mb_a(a1, a2) * t * t + 2.0 * mb_b(a1, a2) * t + mb_c(a1)
}

fn mb_calc_bezier(t: f32, a1: f32, a2: f32) -> f32 {
    ((mb_a(a1, a2) * t + mb_b(a1, a2)) * t + mb_c(a1)) * t
}

fn mb_t_for_x(x: f32, m1: f32, m2: f32) -> f32 {
    let mut guess = x;
    for _ in 0..4 {
        let slope = mb_slope(guess, m1, m2);
        if slope == 0.0 {
            return guess;
        }
        let current_x = mb_calc_bezier(guess, m1, m2) - x;
        guess -= current_x / slope;
    }
    guess
}

fn mb_key_spline(x: f32, m1: f32, y1: f32, m2: f32, y2: f32) -> f32 {
    if m1 == y1 && m2 == y2 {
        return x;
    }
    // x to t, t to y
    mb_calc_bezier(mb_t_for_x(x, m1, m2), y1, y2)
}

fn mb_normpdf(x: f32) -> f32 {
    let d = x - 0.5;
    (-20.0 * d * d).exp()
}

/// GLSL mat2(c, -s, s, c) is column-major: (c*x - s*y, s*x + c*y).
fn mb_rotate_uv(uv: [f32; 2], angle: f32, anchor: [f32; 2]) -> [f32; 2] {
    let p = [uv[0] - anchor[0], uv[1] - anchor[1]];
    let (s, c) = (angle.sin(), angle.cos());
    [
        c * p[0] + s * p[1] + anchor[0],
        -s * p[0] + c * p[1] + anchor[1],
    ]
}

/// Shockwave's flare uses the literal 3.14159265 from the original GLSL.
#[allow(clippy::approx_constant)]
const SHOCKWAVE_PI: f32 = 3.14159265;

/// TangentMotionBlur's rotation: the original's 180.0 / 180.0 * 3.14159, kept exactly.
#[allow(clippy::approx_constant)]
const MOTION_BLUR_HALF_TURN: f32 = 3.14159;
