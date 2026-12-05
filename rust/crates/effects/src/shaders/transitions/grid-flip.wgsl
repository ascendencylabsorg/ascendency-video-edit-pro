// Ported from GL Transitions GridFlip.glsl, author TimDonselaar, MIT
// ported by gre from https://gist.github.com/TimDonselaar/9bcd1c4b5934ba60087bdb55c2ea92e5

const GF_PI: f32 = 3.141592653589793;
const GF_EDGE: f32 = 0.0012;
// distance of the eye from each tile, in tile sizes
const GF_EYE: f32 = 2.2;
// part of the flips during which the last tile waits for its turn
const GF_STAGGER: f32 = 0.55;
// light direction (x, y over z): from the upper left, in front of the frame
const GF_LIGHT: vec2f = vec2f(-0.45, 0.3);

fn gf_hash12(v: vec2f) -> f32 {
    var v3 = fract(vec3f(v.x, v.y, v.x) * vec3f(0.1031, 0.1031, 0.1031));
    v3 += vec3f(dot(v3, v3.yzx + vec3f(33.33)));
    return fract((v3.x + v3.y) * v3.z);
}

fn gf_ease_in_out(t: f32) -> f32 {
    return mix(t, t * t * (3.0 - 2.0 * t), 0.7);
}

fn gf_pause_part(pause: f32) -> f32 {
    return clamp(pause, 0.05, 0.4);
}

// the turn of a tile, 0 showing the outgoing image to 1 showing the incoming one,
// at q the progress of the flips and with stagger the delay of the last tile
fn gf_flip_time(cell: vec2f, grid: vec2f, q: f32, stagger: f32, randomness: f32) -> f32 {
    let wave = (cell.x + (grid.y - 1.0 - cell.y)) / max(grid.x + grid.y - 2.0, 1.0);
    let order = mix(wave, gf_hash12(cell + vec2f(7.31)), clamp(randomness, 0.0, 1.0));
    return gf_ease_in_out(clamp((q - order * stagger) / (1.0 - stagger), 0.0, 1.0));
}

fn gf_gap_amount(progress: f32, pause: f32) -> f32 {
    let pp = gf_pause_part(pause);
    return smoothstep(0.0, pp, progress) * (1.0 - smoothstep(1.0 - pp, 1.0, progress));
}

fn gf_aa(d: f32, e: f32) -> f32 {
    return clamp(d / max(2.0 * e, 1e-6) + 0.5, 0.0, 1.0);
}

fn gf_box_shadow(p: vec2f, half_size: vec2f, blur_amount: f32) -> f32 {
    let d = abs(p) - half_size;
    let dist = length(max(d, vec2f(0.0))) + min(max(d.x, d.y), 0.0);
    return 1.0 - smoothstep(-blur_amount, blur_amount, dist);
}

fn transition(uv: vec2f) -> vec4f {
    let size = u.p0.xy;
    let pause = u.p0.z;
    let divider_width = u.p0.w;
    let bgcolor = u.p1;
    let randomness = u.p2.x;
    // size is an ivec2 in the original, so `vec2(size)` truncates.
    let grid = max(vec2f(f32(i32(size.x)), f32(i32(size.y))), vec2f(1.0));
    let frame = vec2f(u.ratio, 1.0);
    let tile_size = frame / grid;
    let cell = clamp(floor(uv * grid), vec2f(0.0), grid - vec2f(1.0));
    let pos = uv * frame;
    let gap_open = gf_gap_amount(u.progress, pause);
    let min_side = min(tile_size.x, tile_size.y);
    let gap = clamp(divider_width, 0.0, 0.4) * min_side * gap_open;
    let half_tile = 0.5 * tile_size - vec2f(gap);
    let eye = GF_EYE * max(tile_size.x, tile_size.y);
    // the flips start while the gaps finish opening, and end while they start closing
    let pp = 0.6 * gf_pause_part(pause);
    let qp = clamp((u.progress - pp) / (1.0 - 2.0 * pp), 0.0, 1.0);
    // a single tile takes all the time to turn
    let stagger = select(0.0, GF_STAGGER, grid.x * grid.y > 1.5);

    var c1 = vec4f(0.0);
    var c2 = vec4f(0.0);
    var m1 = 0.0;
    var m2 = 0.0;
    var z1 = 1e9;
    var z2 = 1e9;
    var rest1 = true;
    var rest2 = true;
    var shadow_bg = 0.0;
    var shadow_flip = 0.0;

    for (var j = -1; j <= 1; j++) {
        for (var i = -1; i <= 1; i++) {
            let nc = cell + vec2f(f32(i), f32(j));
            if (nc.x < 0.0 || nc.y < 0.0 || nc.x > grid.x - 1.0 || nc.y > grid.y - 1.0) {
                continue;
            }
            let t = gf_flip_time(nc, grid, qp, stagger, randomness);
            let a = GF_PI * t;
            var ca = cos(a);
            var sa = sin(a);
            let rest = t <= 0.0 || t >= 1.0;
            if (rest) {
                ca = select(-1.0, 1.0, t <= 0.0);
                sa = 0.0;
            }
            let center = (nc + vec2f(0.5)) * tile_size;
            let lq = pos - center;

            let lift = 0.05 * gap_open * min_side + 0.35 * half_tile.x * sa;
            let sh_offset = -GF_LIGHT * lift;
            let sh_half = vec2f(half_tile.x * abs(ca) + 0.5 * lift, half_tile.y);
            let sh = gf_box_shadow(lq - sh_offset, sh_half, 0.01 * min_side + 0.5 * lift);
            shadow_bg = 1.0 - (1.0 - shadow_bg) * (1.0 - 0.45 * gap_open * sh);
            shadow_flip = max(shadow_flip, 0.45 * sa * sa * sh);

            // ray from the eye in front of the tile's center to the tile turned around its vertical axis: local x (ca, 0, -sa), normal (sa, 0, ca)
            let den = eye * ca - lq.x * sa;
            if (abs(den) < 1e-6) {
                continue;
            }
            let s = eye * ca / den;
            if (s <= 0.0) {
                continue;
            }
            let hit = vec3f(s * lq.x, s * lq.y, eye * (1.0 - s));
            let uu = hit.x * ca - hit.z * sa;
            let xa = half_tile.x * ca * eye / (eye + half_tile.x * sa);
            let xb = -half_tile.x * ca * eye / (eye - half_tile.x * sa);
            let dx = min(lq.x - min(xa, xb), max(xa, xb) - lq.x);
            let dy = (half_tile.y - abs(hit.y)) / s;
            // soft edges, except where the tiles touch each other
            let e = max(min(GF_EDGE, gap), GF_EDGE * min(8.0 * sa, 1.0));
            let m = gf_aa(min(dx, dy), e);
            if (m <= 0.0) {
                continue;
            }

            let front = ca > 0.0;
            let src = (center + vec2f(select(-uu, uu, front), hit.y)) / frame;
            var col = select(get_to_color(src), get_from_color(src), front);
            if (!rest) {
                let nx = select(-sa, sa, front);
                let lit = abs(ca) + nx * GF_LIGHT.x;
                col = vec4f(
                    col.rgb * (mix(0.35, 1.0, clamp(lit, 0.0, 1.0)) + 0.25 * max(lit - 1.0, 0.0)),
                    col.a,
                );
                col += vec4f(0.12 * sa * (1.0 - smoothstep(0.0, 3.0 * GF_EDGE, min(dx, dy))));
            }

            if (s < z1) {
                c2 = c1;
                m2 = m1;
                z2 = z1;
                rest2 = rest1;
                c1 = col;
                m1 = m;
                z1 = s;
                rest1 = rest;
            } else if (s < z2) {
                c2 = col;
                m2 = m;
                z2 = s;
                rest2 = rest;
            }
        }
    }

    var color = bgcolor;
    color = vec4f(
        color.rgb * (1.0 - clamp(max(shadow_bg, shadow_flip), 0.0, 1.0)),
        color.a,
    );
    if (rest2) {
        c2 = vec4f(c2.rgb * (1.0 - shadow_flip), c2.a);
    }
    if (rest1) {
        c1 = vec4f(c1.rgb * (1.0 - shadow_flip), c1.a);
    }
    color = mix(color, c2, m2);
    color = mix(color, c1, m1);
    return color;
}
