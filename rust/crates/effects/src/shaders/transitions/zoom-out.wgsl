// Ported from GL Transitions SimpleZoomOut.glsl, author Tianshuo, MIT

fn zoom(uv: vec2f, amount: f32) -> vec2f {
    return 0.5 + ((uv - 0.5) * (1.0 - amount));
}

fn transition(uv: vec2f) -> vec4f {
    let zoom_quickness = u.p0.x;
    let fade = u.p0.y > 0.5;
    let n_quick = clamp(zoom_quickness, 0.2, 1.0);
    let blend = select(
        select(0.0, 1.0, u.progress >= 1.0 - n_quick),
        smoothstep(1.0 - n_quick, 1.0, u.progress),
        fade,
    );
    return mix(
        get_from_color(uv),
        get_to_color(zoom(uv, 1.0 - smoothstep(1.0 - n_quick, 1.0, u.progress))),
        blend,
    );
}
