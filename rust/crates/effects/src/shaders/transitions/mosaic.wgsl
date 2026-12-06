// Ported from GL Transitions Mosaic.glsl, author Xaychru, MIT
// ported by gre from https://gist.github.com/Xaychru/130bb7b7affedbda9df5

const PI: f32 = 3.14159265358979323;

fn rand(v: vec2f) -> f32 {
    return fract(sin(dot(v.xy, vec2f(12.9898, 78.233))) * 43758.5453);
}

fn rotate(v: vec2f, a: f32) -> vec2f {
    // GLSL mat2(cos, -sin, sin, cos) is column-major, so the product is (c*x + s*y, -s*x + c*y).
    let c = cos(a);
    let s = sin(a);
    return vec2f(c * v.x + s * v.y, -s * v.x + c * v.y);
}

fn cos_interpolation(x: f32) -> f32 {
    return -cos(x * PI) / 2.0 + 0.5;
}

fn transition(uv: vec2f) -> vec4f {
    let endx = i32(round(u.p0.x));
    let endy = i32(round(u.p0.y));
    let p = uv.xy / vec2f(1.0).xy - vec2f(0.5);
    var rp = p;
    let rpr = (u.progress * 2.0 - 1.0);
    let z = -(rpr * rpr * 2.0) + 3.0;
    let az = abs(z);
    rp *= az;
    let blend = cos_interpolation(u.progress);
    rp += mix(
        vec2f(0.5, 0.5),
        vec2f(f32(endx) + 0.5, f32(endy) + 0.5),
        blend * blend,
    );
    var mrp = fract(rp);
    let crp = rp;
    let on_end = i32(floor(crp.x)) == endx && i32(floor(crp.y)) == endy;
    if (!on_end) {
        let ang = f32(i32(rand(floor(crp)) * 4.0)) * 0.5 * PI;
        mrp = vec2f(0.5) + rotate(mrp - vec2f(0.5), ang);
    }
    if (on_end || rand(floor(crp)) > 0.5) {
        return get_to_color(mrp);
    }
    return get_from_color(mrp);
}
