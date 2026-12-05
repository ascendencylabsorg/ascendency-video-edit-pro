// Ported from GL Transitions RandomSquares.glsl, author gre, MIT

fn rand(co: vec2f) -> f32 {
    return fract(sin(dot(co.xy, vec2f(12.9898, 78.233))) * 43758.5453);
}

fn transition(p: vec2f) -> vec4f {
    // size is an ivec2 in the original; the uniform carries two whole floats.
    let size = vec2f(vec2i(round(u.p0.xy)));
    let smoothness = u.p0.z;
    let r = rand(floor(size * p));
    let m = smoothstep(0.0, -smoothness, r - (u.progress * (1.0 + smoothness)));
    return mix(get_from_color(p), get_to_color(p), m);
}
