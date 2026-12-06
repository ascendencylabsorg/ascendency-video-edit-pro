// Ported from GL Transitions HeartWipe.glsl, author gre, MIT

// The heart shape: tip at (0, 0), notch at (0, 1), lobes are circles of radius sqrt(2)/4
// centered at (+-0.25, 0.75), tangent to the lines y = |x|. HEART_O is its center.
const HEART_O: vec2f = vec2f(0.0, 0.55);
const LOBE: vec2f = vec2f(0.25, 0.75);
const LOBE_R: f32 = 0.35355339;

fn dot2(v: vec2f) -> f32 {
    return dot(v, v);
}

fn sd_heart(p_in: vec2f) -> f32 {
    let p = vec2f(abs(p_in.x), p_in.y);
    if (p.x + p.y > 1.0) {
        return sqrt(dot2(p - LOBE)) - LOBE_R;
    }
    return sqrt(min(dot2(p - vec2f(0.0, 1.0)), dot2(p - vec2f(0.5 * max(p.x + p.y, 0.0)))))
        * sign(p.x - p.y);
}

// Scale of the smallest heart (centered on HEART_O) that contains p: the heart is the union of a
// lobe disk and the triangle |x| <= y, |x| + y <= 1, both convex around HEART_O, so the boundary
// along a ray is the farthest of their exits.
fn heart_scale(p: vec2f) -> f32 {
    let l = length(p);
    if (l < 1e-6) {
        return 0.0;
    }
    let d = vec2f(abs(p.x), p.y) / l;
    let m = HEART_O - LOBE;
    let b = dot(m, d);
    let t_disk = -b + sqrt(b * b - dot2(m) + LOBE_R * LOBE_R);
    let t_side = select(1e6, HEART_O.y / (d.x - d.y), d.x > d.y);
    let t_top = select(1e6, (1.0 - HEART_O.y) / (d.x + d.y), d.x + d.y > 0.0);
    return l / max(t_disk, min(t_side, t_top));
}

fn transition(uv: vec2f) -> vec4f {
    let center = u.p0.xy;
    let smoothness = u.p0.z;
    let pulse = u.p0.w;
    let glow_color = u.p1.xyz;
    let glow = u.p1.w;
    let a = get_from_color(uv);
    let b = get_to_color(uv);
    let asp = vec2f(u.ratio, 1.0);
    let c = center * asp;
    // Scale at which the heart covers the whole frame: the corners, plus the point of the top edge
    // in line with the notch (the only concave part of the heart)
    let cx = clamp(center.x, 0.0, 1.0) * u.ratio;
    let full = max(
        max(
            max(heart_scale(vec2f(0.0, 0.0) - c), heart_scale(vec2f(u.ratio, 0.0) - c)),
            max(heart_scale(vec2f(0.0, 1.0) - c), heart_scale(vec2f(u.ratio, 1.0) - c)),
        ),
        heart_scale(vec2f(cx, 1.0) - c),
    );
    let sm = max(smoothness, 0.001);
    // Margin so the soft edge is past the frame at progress = 1
    let full_margin = full + 4.0 * sm;

    let p = u.progress;
    let e = p * p * (2.0 - p);
    let env = max(sin(3.14159265 * p), 0.0);
    let beat = sin(6.28318531 * 2.0 * p) * env * env;
    let s = full_margin * clamp(e + 0.09 * pulse * beat, 0.0, 1.0);
    if (s <= 0.0) {
        return a;
    }

    let q = uv * asp - c;
    let d = s * sd_heart(q / s + HEART_O);
    let m = smoothstep(0.0, sm, -d);
    let col = mix(a, b, m);
    // Soft light just outside the edge, faded in and out with the transition (adds no alpha)
    let light = exp(-max(d, 0.0) / (0.008 + sm)) * (1.0 - m) * glow * min(1.0, 4.0 * env);
    return col + vec4f(glow_color * light, 0.0);
}
