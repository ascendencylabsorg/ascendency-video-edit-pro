// Ported from GL Transitions WhipPan.glsl, author gre, MIT

const WP_SAMPLES: i32 = 24;

// The panned strip: the outgoing image, then the incoming one behind it
fn wp_strip(q: vec2f, d: vec2f) -> vec4f {
    let qt = q + d;
    // which side of the seam between the two images (works for diagonals too)
    if (dot(q - vec2f(0.5), -d) < 0.5 * dot(d, d)) {
        return get_from_color(clamp(q, vec2f(0.0), vec2f(1.0)));
    }
    return get_to_color(clamp(qt, vec2f(0.0), vec2f(1.0)));
}

fn wp_rand(co: vec2f) -> f32 {
    return fract(sin(dot(co, vec2f(12.9898, 78.233))) * 43758.5453);
}

fn transition(uv: vec2f) -> vec4f {
    let direction = u.p0.xy;
    let blur_amount = u.p0.z;
    let d = sign(direction);
    let p = u.progress;
    let h = 1.0 - abs(2.0 * p - 1.0); // 0 at both ends, 1 in the middle
    // mostly cubic, with a bit of linear so that it starts moving at once
    let e = 0.5 * h * (0.1 + 0.9 * h * h);
    let pos = select(1.0 - e, e, p < 0.5);
    let blur_len = blur_amount * h * (0.1 + 2.7 * h * h) / 2.8; // follows the speed

    let q = uv - d * pos;
    // average along the motion, jittered to hide the sample steps
    let jitter = wp_rand(uv);
    var color = vec3f(0.0);
    var alpha = 0.0;
    for (var i = 0; i < WP_SAMPLES; i++) {
        let t = (f32(i) + jitter) / f32(WP_SAMPLES) - 0.5;
        let c = wp_strip(q + d * t * blur_len, d);
        color += c.rgb * c.a;
        alpha += c.a;
    }
    return vec4f(color / max(alpha, 1e-5), alpha / f32(WP_SAMPLES));
}
