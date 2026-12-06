// Ported from GL Transitions ZoomInOut.glsl, author OllyOllyOlly, MIT

fn zio_zoom(uv: vec2f, amount: f32) -> vec2f {
    return vec2f(0.5) + ((uv - vec2f(0.5)) * (1.0 - amount));
}

fn transition(uv: vec2f) -> vec4f {
    let zoom_from = smoothstep(0.0, 1.0, u.progress * 2.0);
    let zoom_to = smoothstep(0.0, 1.0, (1.0 - u.progress) * 2.0);
    let crossfade = smoothstep(0.4, 0.6, u.progress);
    return mix(
        get_from_color(zio_zoom(uv, zoom_from)),
        get_to_color(zio_zoom(uv, zoom_to)),
        crossfade,
    );
}
