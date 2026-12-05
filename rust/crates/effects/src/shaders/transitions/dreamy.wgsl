// Ported from GL Transitions Dreamy.glsl, author mikolalysenko, MIT

fn offset(progress: f32, x: f32, theta: f32) -> vec2f {
    let phase = progress * progress + progress + theta;
    let shifty = 0.03 * progress * cos(10.0 * (progress + x));
    return vec2f(0.0, shifty);
}

fn transition(p: vec2f) -> vec4f {
    return mix(
        get_from_color(p + offset(u.progress, p.x, 0.0)),
        get_to_color(p + offset(1.0 - u.progress, p.x, 3.14)),
        u.progress
    );
}
