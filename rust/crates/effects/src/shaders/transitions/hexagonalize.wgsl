// Ported from GL Transitions Hexagonalize.glsl, author Fernando Kuteken, MIT
// Hexagonal math from: http://www.redblobgames.com/grids/hexagons/

struct Hexagon {
    q: f32,
    r: f32,
    s: f32,
}

fn hex_create(q: f32, r: f32) -> Hexagon {
    let hex = Hexagon(q, r, -q - r);
    return hex;
}

fn hex_round(hex: Hexagon) -> Hexagon {
    var q = floor(hex.q + 0.5);
    var r = floor(hex.r + 0.5);
    var s = floor(hex.s + 0.5);

    let delta_q = abs(q - hex.q);
    let delta_r = abs(r - hex.r);
    let delta_s = abs(s - hex.s);

    if (delta_q > delta_r && delta_q > delta_s) {
        q = -r - s;
    } else if (delta_r > delta_s) {
        r = -q - s;
    } else {
        s = -q - r;
    }

    return hex_create(q, r);
}

fn hexagon_from_point(point_in: vec2f, size: f32, ratio: f32) -> Hexagon {
    var point = point_in;
    point.y /= ratio;
    point = (point - vec2f(0.5)) / size;

    let q = (sqrt(3.0) / 3.0) * point.x + (-1.0 / 3.0) * point.y;
    let r = 0.0 * point.x + 2.0 / 3.0 * point.y;

    return hex_round(hex_create(q, r));
}

fn point_from_hexagon(hex: Hexagon, size: f32, ratio: f32) -> vec2f {
    let x = (sqrt(3.0) * hex.q + (sqrt(3.0) / 2.0) * hex.r) * size + 0.5;
    let y = (0.0 * hex.q + (3.0 / 2.0) * hex.r) * size + 0.5;

    return vec2f(x, y * ratio);
}

fn transition(uv: vec2f) -> vec4f {
    let steps = i32(u.p0.x);
    let horizontal_hexagons = u.p0.y;

    var dist = 2.0 * min(u.progress, 1.0 - u.progress);
    if (steps > 0) {
        dist = ceil(dist * f32(steps)) / f32(steps);
    }

    let size = (sqrt(3.0) / 3.0) * dist / horizontal_hexagons;

    var point = uv;
    if (dist > 0.0) {
        point = point_from_hexagon(hexagon_from_point(uv, size, u.ratio), size, u.ratio);
    }

    return mix(get_from_color(point), get_to_color(point), u.progress);
}
