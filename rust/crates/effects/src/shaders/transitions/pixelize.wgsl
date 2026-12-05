// Ported from GL Transitions Pixelize.glsl, author gre, MIT

fn transition(uv: vec2f) -> vec4f {
    // squaresMin is an ivec2 in the original; the uniform carries two floats, so truncate to ints
    // and back, exactly as `vec2(squaresMin)` does.
    let squares_min = vec2f(vec2i(u.p0.xy));
    let steps = u.p0.z;
    let d = min(u.progress, 1.0 - u.progress);
    var dist = d;
    if (steps > 0.0) {
        dist = ceil(d * steps) / steps;
    }
    let square_size = 2.0 * dist / squares_min;
    var p = uv;
    if (dist > 0.0) {
        p = (floor(uv / square_size) + vec2f(0.5)) * square_size;
    }
    return mix(get_from_color(p), get_to_color(p), u.progress);
}
