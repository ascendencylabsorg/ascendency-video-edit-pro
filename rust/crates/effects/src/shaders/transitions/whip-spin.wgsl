// Ported from GL Transitions WhipSpin.glsl, author gre, MIT

const WS_PI: f32 = 3.141592653589793;
const WS_SAMPLES: i32 = 24;

fn ws_hash(p: vec2f) -> f32 {
    var p3 = fract(vec3f(p.x, p.y, p.x) * vec3f(0.1031, 0.1030, 0.0973));
    p3 += vec3f(dot(p3, p3.yzx + vec3f(33.33)));
    return fract((p3.x + p3.y) * p3.z);
}

fn ws_mirror(v: vec2f) -> vec2f {
    // GLSL mod(v, 2.0) = v - 2.0 * floor(v / 2.0).
    let m = v - 2.0 * floor(v / vec2f(2.0));
    return mix(m, vec2f(2.0) - m, step(vec2f(1.0), m));
}

// the camera's roll angle at time t: the outgoing image speeds up until the middle,
// then the incoming one, already turning, slows down to rest
fn ws_roll_angle(t: f32, turns: f32) -> f32 {
    let half_turn = WS_PI * turns;
    if (t < 0.5) {
        let x = 2.0 * t;
        return half_turn * x * x * x;
    }
    let x = 2.0 - 2.0 * t;
    return -half_turn * x * x * x;
}

fn transition(uv: vec2f) -> vec4f {
    let turns = u.p0.x;
    let blur = u.p0.y;
    let chroma = u.p0.z;
    let zoom = u.p0.w;
    let p = u.progress;
    let h = 1.0 - abs(2.0 * p - 1.0); // 0 at both ends, 1 at the cut
    let shutter = blur * 0.1 * h;
    let scale = 1.0 + zoom * h * h * h;
    let q = (uv - vec2f(0.5)) * vec2f(u.ratio, 1.0);
    let jitter = ws_hash(uv * vec2f(u.ratio, 1.0) * 731.0);
    var color = vec3f(0.0);
    var weight = vec3f(0.0);
    var alpha = 0.0;
    for (var i = 0; i < WS_SAMPLES; i++) {
        let s = (f32(i) + jitter) / f32(WS_SAMPLES) - 0.5;
        let t = clamp(p + s * shutter, 0.0, 1.0);
        let a = ws_roll_angle(t, turns);
        let c = cos(a);
        let sn = sin(a);
        let r = vec2f(c * q.x + sn * q.y, -sn * q.x + c * q.y) / scale;
        let suv = ws_mirror(r / vec2f(u.ratio, 1.0) + vec2f(0.5));
        let col = select(get_from_color(suv), get_to_color(suv), t >= 0.5);
        // red trails behind and blue leads along the arc: the channels split with the speed
        let w = max(vec3f(1.0 - 4.0 * chroma * s, 1.0, 1.0 + 4.0 * chroma * s), vec3f(0.0));
        color += col.rgb * col.a * w;
        weight += col.a * w;
        alpha += col.a;
    }
    return vec4f(color / max(weight, vec3f(1e-5)), alpha / f32(WS_SAMPLES));
}
