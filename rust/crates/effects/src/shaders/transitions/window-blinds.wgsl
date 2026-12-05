// Ported from GL Transitions WindowBlinds.glsl, author Fabien Benetou, MIT

fn transition(uv: vec2f) -> vec4f {
    var t = u.progress;
    let stripes = floor(uv.y * 100.0 * u.progress);
    // GLSL mod(stripes, 2.0) = stripes - 2.0 * floor(stripes / 2.0).
    if (stripes - 2.0 * floor(stripes / 2.0) == 0.0) {
        t = t * (2.0 - 0.5);
    }

    return mix(
        get_from_color(uv),
        get_to_color(uv),
        mix(t, u.progress, smoothstep(0.8, 1.0, u.progress)),
    );
}
