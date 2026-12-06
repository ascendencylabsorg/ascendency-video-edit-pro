// Ported from GL Transitions RadialWipe.glsl, author Xaychru, MIT

const PI: f32 = 3.141592653589;

fn transition(p: vec2f) -> vec4f {
    let smoothness = u.p0.x;
    let rp = p * 2.0 - 1.0;
    return mix(
        get_to_color(p),
        get_from_color(p),
        smoothstep(0.0, smoothness, atan2(rp.y, rp.x) + PI + smoothness - u.progress * (2.0 * PI + smoothness))
    );
}
