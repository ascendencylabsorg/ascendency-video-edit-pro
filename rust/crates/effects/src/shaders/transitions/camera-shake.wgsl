// Ported from GL Transitions CameraShake.glsl, author gre, MIT

const CS_TAPS: i32 = 10;

fn cs_hash12(v: vec2f) -> f32 {
    var v3 = fract(vec3f(v.x, v.y, v.x) * 0.1031);
    v3 += dot(v3, v3.yzx + 33.33);
    return fract((v3.x + v3.y) * v3.z);
}

fn cs_mirror(v: vec2f) -> vec2f {
    // GLSL mod(v, 2.0)
    return vec2f(1.0) - abs(vec2f(1.0) - (v - 2.0 * floor(v / 2.0)));
}

// the camera position at jolt key k: offset (x, y) and roll, each in -1..1
fn cs_jolt(k: f32) -> vec3f {
    let a = 2.4 * k + 1.2 * cs_hash12(vec2f(k, 11.0));
    let m = 0.55 + 0.45 * cs_hash12(vec2f(k, 23.0));
    return vec3f(m * cos(a), m * sin(a), 2.0 * cs_hash12(vec2f(k, 37.0)) - 1.0);
}

fn cs_envelope(t: f32) -> f32 {
    let h = clamp(1.6 * (1.0 - abs(2.0 * t - 1.0)), 0.0, 1.0);
    return h * h * (3.0 - 2.0 * h);
}

// the image seen by the camera at time t (in progress units), premultiplied
fn cs_shot(uv: vec2f, t: f32, incoming: bool) -> vec4f {
    let env = cs_envelope(t);
    // a key every 1/jolts, one of them exactly at the cut
    let s = (t - 0.5) * u.p0.y;
    let k = floor(s);
    let g = 1.0 - (s - k);
    let e = 1.0 - g * g * g;
    let j = mix(cs_jolt(k), cs_jolt(k + 1.0), e) * env;
    let omax = 0.14 * u.p0.x * env;
    let rmax = 0.07 * u.p0.x * env;
    let off = j.xy * omax;
    let roll = j.z * rmax;
    // zoom in just enough that the frame edges never show, for any offset and roll up to these
    let zoom = (cos(rmax) + sin(rmax) * max(u.ratio, 1.0 / u.ratio)) / (1.0 - 2.0 * omax);
    let q = (uv - 0.5) * vec2f(u.ratio, 1.0);
    // GLSL mat2(cos, sin, -sin, cos) is column-major
    let rc = cos(roll);
    let rs = sin(roll);
    let r = vec2f(rc * q.x - rs * q.y, rs * q.x + rc * q.y) / zoom;
    let p = cs_mirror(r / vec2f(u.ratio, 1.0) + 0.5 + off);
    let c = select(get_from_color(p), get_to_color(p), incoming);
    return vec4f(c.rgb * c.a, c.a);
}

fn transition(uv: vec2f) -> vec4f {
    let open = cs_envelope(u.progress);
    let shutter = 0.8 * u.p0.z / u.p0.y * open;
    let lag = 0.2 * u.p0.w / u.p0.y * open;
    var sum_r = vec2f(0.0);
    var sum_g = vec2f(0.0);
    var sum_b = vec2f(0.0);
    var weight_sum = 0.0;
    for (var i = 0; i < CS_TAPS; i++) {
        let uu = (f32(i) + 0.5) / f32(CS_TAPS) - 0.5;
        let t = u.progress + uu * shutter;
        let w = 1.0 - 1.4 * abs(uu);
        // the cut happens during the exposure: the channels of a tap show the same image
        let incoming = t >= 0.5;
        let r = cs_shot(uv, t + lag, incoming);
        let c = cs_shot(uv, t, incoming);
        let b = cs_shot(uv, t - lag, incoming);
        sum_r += w * r.ra;
        sum_g += w * c.ga;
        sum_b += w * b.ba;
        weight_sum += w;
    }
    let alpha = (sum_r.y + sum_g.y + sum_b.y) / (3.0 * weight_sum);
    if (alpha <= 0.0) {
        return vec4f(0.0);
    }
    return vec4f(
        sum_r.x / max(sum_r.y, 1e-5),
        sum_g.x / max(sum_g.y, 1e-5),
        sum_b.x / max(sum_b.y, 1e-5),
        alpha,
    );
}
