// Ported from GL Transitions DirectionalWipe.glsl, author gre, MIT

const CENTER: vec2f = vec2f(0.5, 0.5);

fn transition(uv: vec2f) -> vec4f {
    let direction = u.p0.xy;
    let smoothness = u.p0.z;
    var v = normalize(direction);
    v /= abs(v.x) + abs(v.y);
    let d = v.x * CENTER.x + v.y * CENTER.y;
    let m =
        // The originals keep this step(progress, 0.0) hack so m is 0.0 at progress 0.0.
        (1.0 - step(u.progress, 0.0)) *
        (1.0 - smoothstep(-smoothness, 0.0, v.x * uv.x + v.y * uv.y - (d - 0.5 + u.progress * (1.0 + smoothness))));
    return mix(get_from_color(uv), get_to_color(uv), m);
}
