// Ported from GL Transitions Fade.glsl, author gre, MIT

fn transition(uv: vec2f) -> vec4f {
    return mix(
        get_from_color(uv),
        get_to_color(uv),
        u.progress
    );
}
