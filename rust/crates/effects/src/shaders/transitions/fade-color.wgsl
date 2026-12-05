// Ported from GL Transitions FadeColor.glsl, author gre, MIT

fn transition(uv: vec2f) -> vec4f {
    let color = u.p0;
    let color_phase = u.p1.x;
    return mix(
        mix(color, get_from_color(uv), smoothstep(1.0 - color_phase, 0.0, u.progress)),
        mix(color, get_to_color(uv), smoothstep(color_phase, 1.0, u.progress)),
        u.progress
    );
}
