// Ported from GL Transitions LightStreaks.glsl, author gre, MIT

const LS_BLUR_TAPS: i32 = 6;
// taps on each side of a streak, spaced further and further apart along its falloff
const LS_STREAK_TAPS: i32 = 11;

fn ls_hash12(v: vec2f) -> f32 {
    var v3 = fract(vec3f(v.x, v.y, v.x) * vec3f(0.1031, 0.1030, 0.0973));
    v3 += vec3f(dot(v3, v3.yzx + vec3f(33.33)));
    return fract((v3.x + v3.y) * v3.z);
}

fn ls_mirror(v: vec2f) -> vec2f {
    return vec2f(1.0) - abs(vec2f(1.0) - (v - 2.0 * floor(v / vec2f(2.0))));
}

fn ls_frame(st: vec2f, m: f32) -> vec4f {
    if (m <= 0.0) {
        return get_from_color(st);
    }
    if (m >= 1.0) {
        return get_to_color(st);
    }
    return mix(get_from_color(st), get_to_color(st), m);
}

fn ls_glow(c: vec4f, knee: f32) -> vec3f {
    let lum = dot(c.rgb, vec3f(0.2126, 0.7152, 0.0722));
    return c.rgb * c.a * smoothstep(knee, knee + 0.2, lum);
}

// one image only, for the blur and streak taps: during the switch, every other tap reads each image
fn ls_light(st: vec2f, m: f32, incoming: bool) -> vec4f {
    if (m <= 0.0) {
        return get_from_color(st);
    }
    if (m >= 1.0) {
        return get_to_color(st);
    }
    return select(get_from_color(st), get_to_color(st), incoming);
}

fn ls_light_weight(m: f32, incoming: bool) -> f32 {
    if (m <= 0.0 || m >= 1.0) {
        return 1.0;
    }
    return select(2.0 * (1.0 - m), 2.0 * m, incoming);
}

fn transition(uv: vec2f) -> vec4f {
    let reach = u.p0.x;
    let threshold = u.p0.y;
    let intensity = u.p0.z;
    let tint = u.p1.xyz;
    let blur = u.p1.w;
    let vertical = u.p2.x != 0.0;
    let p = u.progress;
    // eased in on the outgoing side, and quickly out after the switch so the incoming image lands sharp
    let amount = select(pow(2.0 - 2.0 * p, 3.0), smoothstep(0.0, 0.5, p), p < 0.5);
    let peak = amount * amount * amount;
    let m = smoothstep(0.44, 0.56, p);
    let axis = select(vec2f(1.0, 0.0), vec2f(0.0, 1.0), vertical);
    // a small shift of the taps, under their spacing, blends their copies into a smooth smear;
    // hashed by integer cell so that every GPU computes the same shift
    let jitter = ls_hash12(floor(uv * vec2f(u.ratio, 1.0) * 997.0)) - 0.5;

    let smear = blur * amount;
    var base = vec3f(0.0);
    var alpha = 0.0;
    var total = 0.0;
    for (var i = 0; i < LS_BLUR_TAPS; i++) {
        let t = (f32(i) + 0.5 + jitter) / f32(LS_BLUR_TAPS) - 0.5;
        var w = 1.0 - abs(t);
        total += w;
        let incoming = (f32(i) - 2.0 * floor(f32(i) / 2.0)) > 0.5;
        w *= ls_light_weight(m, incoming);
        let c = ls_light(ls_mirror(uv + axis * t * smear), m, incoming);
        base += w * c.rgb * c.a;
        alpha += w * c.a;
    }
    base /= total;
    alpha /= total;

    let falloff = 0.25 * reach * amount;
    let knee = mix(threshold, 0.8 * threshold, peak);
    var streak = ls_glow(ls_frame(uv, m), knee);
    var weights = 1.0;
    for (var k = 1; k <= LS_STREAK_TAPS; k++) {
        let d = exp(0.14 * (f32(k) + 0.8 * jitter)) - 1.0;
        let span = 0.14 * (d + 1.0);
        var hue = mix(vec3f(1.0), tint, smoothstep(0.0, 0.8, d));
        hue *= exp(-d * vec3f(0.6, 0.2, -0.15));
        let w = exp(-d) * span * 4.0;
        let incoming = (f32(k) - 2.0 * floor(f32(k) / 2.0)) > 0.5;
        let ahead = ls_light(ls_mirror(uv + axis * d * falloff), m, incoming);
        let behind = ls_light(ls_mirror(uv - axis * d * falloff), m, !incoming);
        streak += w
            * hue
            * (ls_glow(ahead, knee) * ls_light_weight(m, incoming)
                + ls_glow(behind, knee) * ls_light_weight(m, !incoming));
        weights += 2.0 * w;
    }
    streak *= intensity * amount * (0.6 + 2.4 * peak) * 2.0 / weights;
    // compressed, so that bright skies never flatten into white
    streak = 0.85 * (vec3f(1.0) - exp(-streak));

    base = min(base * (1.0 + 0.2 * peak), vec3f(alpha));
    let color = base + streak - base * streak;
    let a = alpha + max(streak.r, max(streak.g, streak.b)) * (1.0 - alpha);
    return vec4f(clamp(color / max(a, 1e-5), vec3f(0.0), vec3f(1.0)), a);
}
