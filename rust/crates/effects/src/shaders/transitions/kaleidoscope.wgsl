// Ported from GL Transitions Kaleidoscope.glsl, author nwoeanhinnogaehr, MIT

fn transition(uv: vec2f) -> vec4f {
    let speed = u.p0.x;
    let angle = u.p0.y;
    let power = u.p0.z;
    let p = uv.xy / vec2f(1.0).xy;
    let q = p;
    var t = pow(u.progress, power) * speed;
    var folded = p - vec2f(0.5);
    for (var i = 0; i < 7; i++) {
        folded = vec2f(
            sin(t) * folded.x + cos(t) * folded.y,
            sin(t) * folded.y - cos(t) * folded.x,
        );
        t += angle;
        // GLSL mod(folded, 2.0) = folded - 2.0 * floor(folded / 2.0).
        folded = abs(folded - 2.0 * floor(folded / 2.0) - vec2f(1.0));
    }
    // The original's trailing `abs(mod(p, 1.0));` is a discarded expression, which WGSL has no
    // statement form for, and it has no effect on the result.
    return mix(
        mix(get_from_color(q), get_to_color(q), u.progress),
        mix(get_from_color(folded), get_to_color(folded), u.progress),
        1.0 - 2.0 * abs(u.progress - 0.5),
    );
}
