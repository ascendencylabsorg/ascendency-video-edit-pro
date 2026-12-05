// Ported from GL Transitions DirectionalWarp.glsl, author pschroen, MIT

const CENTER: vec2f = vec2f(0.5, 0.5);

fn transition(uv: vec2f) -> vec4f {
    let smoothness = u.p0.x;
    let direction = u.p0.yz;
    var v = normalize(direction);
    v /= abs(v.x) + abs(v.y);
    let d = v.x * CENTER.x + v.y * CENTER.y;
    let m = 1.0
        - smoothstep(
            -smoothness,
            0.0,
            v.x * uv.x + v.y * uv.y - (d - 0.5 + u.progress * (1.0 + smoothness)),
        );
    return mix(
        get_from_color((uv - vec2f(0.5)) * (1.0 - m) + vec2f(0.5)),
        get_to_color((uv - vec2f(0.5)) * m + vec2f(0.5)),
        m,
    );
}
