// Ported from GL Transitions TangentMotionBlur.glsl, author chenkai, MIT

fn mb_rand(co: vec2f) -> f32 {
    return fract(sin(dot(co.xy, vec2f(12.9898, 78.233))) * 43758.5453);
}

// Premultiplied sums, so that transparent samples do not darken the blur
fn mb_blur(st: vec2f, speed: vec2f, incoming: bool) -> vec4f {
    let tex_coord = st.xy / vec2f(1.0).xy;
    var color = vec3f(0.0);
    var alpha = 0.0;
    var total = 0.0;
    let offset = mb_rand(st);
    for (var i = 0; i <= 20; i++) {
        let percent = (f32(i) + offset) / 20.0;
        let weight = 4.0 * (percent - percent * percent);
        let new_uv = fract(tex_coord + speed * percent);
        let c = select(get_from_color(new_uv), get_to_color(new_uv), incoming);
        color += c.rgb * c.a * weight;
        alpha += c.a * weight;
        total += weight;
    }
    return vec4f(color / max(alpha, 1e-5), alpha / total);
}

fn mb_a(a1: f32, a2: f32) -> f32 {
    return 1.0 - 3.0 * a2 + 3.0 * a1;
}

fn mb_b(a1: f32, a2: f32) -> f32 {
    return 3.0 * a2 - 6.0 * a1;
}

fn mb_c(a1: f32) -> f32 {
    return 3.0 * a1;
}

fn mb_slope(t: f32, a1: f32, a2: f32) -> f32 {
    return 3.0 * mb_a(a1, a2) * t * t + 2.0 * mb_b(a1, a2) * t + mb_c(a1);
}

fn mb_calc_bezier(t: f32, a1: f32, a2: f32) -> f32 {
    return ((mb_a(a1, a2) * t + mb_b(a1, a2)) * t + mb_c(a1)) * t;
}

fn mb_t_for_x(x: f32, m1: f32, m2: f32) -> f32 {
    var guess = x;
    for (var i = 0; i < 4; i++) {
        let slope = mb_slope(guess, m1, m2);
        if (slope == 0.0) {
            return guess;
        }
        let current_x = mb_calc_bezier(guess, m1, m2) - x;
        guess -= current_x / slope;
    }
    return guess;
}

fn mb_key_spline(x: f32, m1: f32, y1: f32, m2: f32, y2: f32) -> f32 {
    if (m1 == y1 && m2 == y2) {
        return x;
    }
    // x to t, t to y
    return mb_calc_bezier(mb_t_for_x(x, m1, m2), y1, y2);
}

fn mb_normpdf(x: f32) -> f32 {
    let d = x - 0.5;
    return exp(-20.0 * d * d);
}

fn mb_rotate_uv(uv: vec2f, angle: f32, anchor: vec2f) -> vec2f {
    let p = uv - anchor;
    let s = sin(angle);
    let c = cos(angle);
    // GLSL mat2(c, -s, s, c) is column-major
    let r = vec2f(c * p.x + s * p.y, -s * p.x + c * p.y);
    return r + anchor;
}

fn transition(uv: vec2f) -> vec4f {
    let myst = uv;
    let animation_time = u.progress;
    let easing_time = mb_key_spline(animation_time, 0.68, 0.01, 0.17, 0.98);
    let blur = max(mb_normpdf(easing_time) - exp(-5.0), 0.0) / (1.0 - exp(-5.0));
    let rotation = 180.0 / 180.0 * 3.14159;
    var r: f32;
    if (easing_time <= 0.5) {
        r = rotation * easing_time;
    } else {
        r = -rotation + rotation * easing_time;
    }

    var current = myst;
    current.y *= 1.0 / u.ratio;
    current = mb_rotate_uv(current, r, vec2f(1.0, 0.0));
    current.y *= u.ratio;

    // frame timeInterval by fps=30
    let time_interval = 0.0167 * 2.0;
    if (easing_time <= 0.5) {
        r = rotation * (easing_time + time_interval);
    } else {
        r = -rotation + rotation * (easing_time + time_interval);
    }

    var next = myst;
    next.y *= 1.0 / u.ratio;
    next = mb_rotate_uv(next, r, vec2f(1.0, 0.0));
    next.y *= u.ratio;

    let speed = (next - current) / time_interval * blur * 0.5;
    return mb_blur(current, speed, easing_time > 0.5);
}
