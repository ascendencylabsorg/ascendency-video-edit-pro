// Ported from GL Transitions WindowSlices.glsl, author gre, MIT

fn transition(p: vec2f) -> vec4f {
    let count = u.p0.x;
    let smoothness = u.p0.y;
    let pr = smoothstep(-smoothness, 0.0, p.x - u.progress * (1.0 + smoothness));
    let s = step(pr, fract(count * p.x));
    return mix(get_from_color(p), get_to_color(p), s);
}
