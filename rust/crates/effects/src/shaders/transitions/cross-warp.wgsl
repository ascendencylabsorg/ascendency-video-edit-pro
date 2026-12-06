// Ported from GL Transitions CrossWarp.glsl, author Eke Péter, MIT

fn transition(p: vec2f) -> vec4f {
    var x = u.progress;
    x = smoothstep(0.0, 1.0, (x * 2.0 + p.x - 1.0));
    return mix(
        get_from_color((p - vec2f(0.5)) * (1.0 - x) + vec2f(0.5)),
        get_to_color((p - vec2f(0.5)) * x + vec2f(0.5)),
        x,
    );
}
