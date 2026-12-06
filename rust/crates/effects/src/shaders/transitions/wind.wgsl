// Ported from GL Transitions Wind.glsl, author gre, MIT

fn wind_rand(co: vec2f) -> f32 {
    return fract(sin(dot(co.xy, vec2f(12.9898, 78.233))) * 43758.5453);
}

fn transition(uv: vec2f) -> vec4f {
    let size = u.p0.x;
    let reversed = u.p0.y != 0.0;
    let x = select(uv.x, 1.0 - uv.x, reversed);
    let r = wind_rand(vec2f(0.0, uv.y));
    let m = smoothstep(0.0, -size, x * (1.0 - size) + size * r - (u.progress * (1.0 + size)));
    return mix(get_from_color(uv), get_to_color(uv), m);
}
