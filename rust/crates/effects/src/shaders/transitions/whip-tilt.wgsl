// Ported from GL Transitions WhipTilt.glsl, author gre, MIT

const WT_PI: f32 = 3.141592653589793;
const WT_SAMPLES: i32 = 24;

fn wt_hash(p: vec2f) -> f32 {
    var p3 = fract(vec3f(p.x, p.y, p.x) * vec3f(0.1031, 0.1030, 0.0973));
    p3 += vec3f(dot(p3, p3.yzx + vec3f(33.33)));
    return fract((p3.x + p3.y) * p3.z);
}

// fold the coordinates back into the image, only a safety at the far edges
fn wt_mirror(v: vec2f) -> vec2f {
    let m = v - 2.0 * floor(v / vec2f(2.0));
    return mix(m, vec2f(2.0) - m, step(vec2f(1.0), m));
}

// how far the camera has tilted at time t, from 0 to 1: slow start, whip in the middle, slow landing
fn wt_tilt(t: f32) -> f32 {
    let h = 1.0 - abs(2.0 * t - 1.0);
    let e = 0.5 * h * h * h * h;
    return select(1.0 - e, e, t < 0.5);
}

fn transition(uv: vec2f) -> vec4f {
    let down = u.p0.x != 0.0;
    let blur = u.p0.y;
    let chroma = u.p0.z;
    let perspective = u.p0.w;
    let p = u.progress;
    let h = 1.0 - abs(2.0 * p - 1.0); // 0 at both ends, 1 in the middle
    let shutter = blur * 0.25 * h * h;
    // the images are two faces of a drum around the camera, each filling the frame from the
    // middle: they meet edge to edge at the angle of the field of view, which the camera turns by
    let half_fov = mix(15.0, 45.0, perspective) * WT_PI / 180.0;
    let dist = 0.5 / tan(half_fov);
    var q = (uv - vec2f(0.5)) * vec2f(u.ratio, 1.0);
    if (down) {
        q.y = -q.y;
    }
    let jitter = wt_hash(uv * vec2f(u.ratio, 1.0) * 731.0);
    var color = vec3f(0.0);
    var weight = vec3f(0.0);
    var alpha = 0.0;
    for (var i = 0; i < WT_SAMPLES; i++) {
        let s = (f32(i) + jitter) / f32(WT_SAMPLES) - 0.5;
        let t = clamp(p + s * shutter, 0.0, 1.0);
        let a = 2.0 * half_fov * wt_tilt(t);
        // zoom in just enough that the faces always cover the frame, wherever their edge is
        let r = q * cos(half_fov) / cos(half_fov - a);
        let c0 = cos(a);
        let s0 = sin(a);
        let d0 = vec2f(r.y * c0 + dist * s0, dist * c0 - r.y * s0);
        let b = a - 2.0 * half_fov;
        let c1 = cos(b);
        let s1 = sin(b);
        let d1 = vec2f(r.y * c1 + dist * s1, dist * c1 - r.y * s1);
        // the ray leaves the drum through the nearest face
        let incoming = d1.y > d0.y;
        let d = select(d0, d1, incoming);
        var hit = dist / d.y * vec2f(r.x, d.x);
        if (down) {
            hit.y = -hit.y;
        }
        let suv = wt_mirror(hit / vec2f(u.ratio, 1.0) + vec2f(0.5));
        let col = select(get_from_color(suv), get_to_color(suv), incoming);
        // red trails behind and blue leads along the motion: the channels split with the speed
        let w = max(vec3f(1.0 - 4.0 * chroma * s, 1.0, 1.0 + 4.0 * chroma * s), vec3f(0.0));
        color += col.rgb * col.a * w;
        weight += col.a * w;
        alpha += col.a;
    }
    return vec4f(color / max(weight, vec3f(1e-5)), alpha / f32(WT_SAMPLES));
}
