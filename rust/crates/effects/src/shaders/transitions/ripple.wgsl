// Ported from GL Transitions Ripple.glsl, author gre, MIT

fn transition(uv: vec2f) -> vec4f {
    let amplitude = u.p0.x;
    let speed = u.p0.y;
    let dir = uv - vec2f(0.5);
    let dist = length(dir);
    let offset = dir * (sin(u.progress * dist * amplitude - u.progress * speed) + 0.5) / 30.0
        * u.progress;
    return mix(
        get_from_color(uv + offset),
        get_to_color(uv),
        smoothstep(0.2, 1.0, u.progress),
    );
}
