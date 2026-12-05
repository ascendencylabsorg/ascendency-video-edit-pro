// Ported from GL Transitions DiamondWipe.glsl, author gre, MIT

fn transition(uv: vec2f) -> vec4f {
    let center = u.p0.xy;
    let smoothness = u.p0.z;
    // Measured in square pixels, so the diamond is not stretched
    let d = abs(uv - center) * vec2f(u.ratio, 1.0);
    let far = max(center, vec2f(1.0) - center) * vec2f(u.ratio, 1.0);
    let dist = (d.x + d.y) / (far.x + far.y);
    let s = max(smoothness, 0.001);
    let m = smoothstep(0.0, s, u.progress * (1.0 + s) - dist);
    return mix(get_from_color(uv), get_to_color(uv), m);
}
