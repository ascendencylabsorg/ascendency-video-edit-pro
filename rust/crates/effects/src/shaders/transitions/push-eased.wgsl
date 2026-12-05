// Ported from GL Transitions DirectionalEased.glsl, author Max Plotnikov, MIT

fn transition(uv: vec2f) -> vec4f {
    let direction = u.p0.xy;
    let easing = sqrt((2.0 - u.progress) * u.progress);
    let p = uv + easing * sign(direction);
    let f = fract(p);
    return mix(
        get_to_color(f),
        get_from_color(f),
        step(0.0, p.y) * step(p.y, 1.0) * step(0.0, p.x) * step(p.x, 1.0)
    );
}
