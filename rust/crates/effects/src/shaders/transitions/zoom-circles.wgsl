// Ported from GL Transitions ZoomInCircles.glsl, author dycm8009 (ported by gre), MIT

fn zoom(uv: vec2f, amount: f32) -> vec2f {
    return 0.5 + ((uv - 0.5) * amount);
}

fn transition(uv_in: vec2f) -> vec4f {
    let ratio2 = vec2f(1.0, 1.0 / u.ratio);
    let r = 2.0 * ((vec2f(uv_in.xy) - 0.5) * ratio2);
    let pro = u.progress / 0.8;
    var z = pro * 0.2;
    var t = 0.0;
    if (pro > 1.0) {
        z = 0.2 + (pro - 1.0) * 5.0;
        t = clamp((u.progress - 0.8) / 0.07, 0.0, 1.0);
    }
    var uv = uv_in;
    // The first band of the original is an empty branch; it is folded into the condition.
    if (length(r) >= 0.5 + z) {
        if (length(r) < 0.8 + z * 1.5) {
            uv = zoom(uv, 1.0 - 0.15 * pro);
            t = t * 0.5;
        } else if (length(r) < 1.2 + z * 2.5) {
            uv = zoom(uv, 1.0 - 0.2 * pro);
            t = t * 0.2;
        } else {
            uv = zoom(uv, 1.0 - 0.25 * pro);
        }
    }
    return mix(get_from_color(uv), get_to_color(uv), t);
}
