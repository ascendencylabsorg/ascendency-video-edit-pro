// Ported from GL Transitions DefocusBlur.glsl, author Sergey Kosarevsky, MIT

// 12-tap Poisson disk plus the centre tap
fn df_blurred(uv: vec2f, d: f32, incoming: bool) -> vec4f {
    let offsets = array<vec2f, 12>(
        vec2f(-0.326, -0.406),
        vec2f(-0.840, -0.074),
        vec2f(-0.696, 0.457),
        vec2f(-0.203, 0.621),
        vec2f(0.962, -0.195),
        vec2f(0.473, -0.480),
        vec2f(0.519, 0.767),
        vec2f(0.185, -0.893),
        vec2f(0.507, 0.064),
        vec2f(0.896, 0.412),
        vec2f(-0.322, -0.933),
        vec2f(-0.792, -0.598),
    );
    var sum = select(get_from_color(uv), get_to_color(uv), incoming);
    for (var i = 0; i < 12; i++) {
        let tap = uv + offsets[i] * d;
        sum += select(get_from_color(tap), get_to_color(tap), incoming);
    }
    return sum / 13.0;
}

fn transition(uv: vec2f) -> vec4f {
    let t = u.progress;
    let half_ = 0.5;
    let d = select(
        mix(u.p0.x, 0.0, (t - half_) / half_),
        mix(0.0, u.p0.x, t / half_),
        t < half_,
    );
    let c0 = df_blurred(uv, d, false);
    let c1 = df_blurred(uv, d, true);
    return mix(c0, c1, t);
}
