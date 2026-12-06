// Ported from GL Transitions FlashFade.glsl, author gre, MIT

fn transition(uv: vec2f) -> vec4f {
    let color = u.p0.xyz;
    return mix(
        get_from_color(uv) + vec4f(u.progress * color, 0.0),
        get_to_color(uv) + vec4f((1.0 - u.progress) * color, 0.0),
        u.progress,
    );
}
