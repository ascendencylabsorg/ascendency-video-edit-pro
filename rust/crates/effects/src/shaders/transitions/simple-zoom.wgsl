// Ported from GL Transitions SimpleZoom.glsl, author 0gust1, MIT

fn zoom(uv: vec2f, amount: f32) -> vec2f {
    return 0.5 + ((uv - 0.5) * (1.0 - amount));
}

fn transition(uv: vec2f) -> vec4f {
    let zoom_quickness = u.p0.x;
    let n_quick = clamp(zoom_quickness, 0.2, 1.0);
    return mix(
        get_from_color(zoom(uv, smoothstep(0.0, n_quick, u.progress))),
        get_to_color(uv),
        smoothstep(n_quick - 0.2, 1.0, u.progress)
    );
}
