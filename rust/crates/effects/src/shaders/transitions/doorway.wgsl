// Ported from GL Transitions Doorway.glsl, author gre, MIT

const PI: f32 = 3.141592653589793;

// Cast the view ray of screen point x (aspect units, the frame is 0..w) onto a leaf of width w/2
// hinged on the left edge and turned toward the viewer by angle a. The eye is at (w/2, 0.5, -eye)
// and the frame at z = 0; returns (t, distance along the leaf) where t scales the ray so that
// t = 1 is the frame plane.
fn leaf_hit(x: f32, w: f32, eye: f32, a: f32) -> vec2f {
    let c = cos(a);
    let s = sin(a);
    let t = (eye * c - 0.5 * w * s) / (s * (x - 0.5 * w) + eye * c);
    let hit = vec2f(0.5 * w + t * (x - 0.5 * w), eye * (t - 1.0));
    return vec2f(t, hit.x * c - hit.y * s);
}

fn project(p: vec2f, w: f32, eye: f32) -> f32 {
    return 0.5 * w + (p.x - 0.5 * w) * eye / (eye + p.y);
}

fn ease_in_out(t: f32) -> f32 {
    return select(
        1.0 - 4.0 * (1.0 - t) * (1.0 - t) * (1.0 - t),
        4.0 * t * t * t,
        t < 0.5,
    );
}

fn room(
    uv: vec2f,
    x: f32,
    edge_l: f32,
    edge_r: f32,
    close: f32,
    dolly: f32,
    reflection: f32,
    depth: f32,
) -> vec4f {
    let size = mix(max(depth, 1.0), 1.0, dolly);
    let p = (uv - 0.5) * size + 0.5;
    // Soft border while it is far, exactly sharp once it fills the frame.
    let soft = 0.004 * (size - 1.0) + 1e-6;
    let m = smoothstep(vec2f(-soft), vec2f(soft), p)
        * smoothstep(vec2f(-soft), vec2f(soft), vec2f(1.0) - p);
    var c = get_to_color(clamp(p, vec2f(0.0), vec2f(1.0))) * (m.x * m.y);
    if (p.y < 0.0) {
        let r = vec2f(p.x, -1.2 * p.y - 0.02);
        let f = reflection * (1.0 - r.y) * m.x * smoothstep(0.0, 0.01, r.y);
        c += get_to_color(clamp(r, vec2f(0.0), vec2f(1.0))) * f * (1.0 - m.y);
    }
    let wl = 0.03 + 0.12 * close;
    let shadow = (1.0 - smoothstep(0.0, wl, x - edge_l))
        + (1.0 - smoothstep(0.0, wl, edge_r - x));
    let light = (1.0 + 0.6 * close * close) * (1.0 - 0.7 * close * min(shadow, 1.0));
    return vec4f(min(c.rgb * light, vec3f(c.a)), c.a);
}

fn transition(uv: vec2f) -> vec4f {
    let reflection = u.p0.x;
    let perspective = u.p0.y;
    let depth = u.p0.z;
    let w = u.ratio;
    let x = uv.x * w;
    // Camera distance: the leaves always stay in front of it.
    let eye = max(w, 1.0) * (0.5 + 0.2 / max(perspective, 0.01));
    let swing = u.progress * u.progress * (3.0 - 2.0 * u.progress);
    let a = min(atan(2.0 * eye / w) + 0.1, 0.5 * PI) * swing;
    let dolly = mix(ease_in_out(u.progress), u.progress, 0.3);
    let hw = 0.5 * w;
    let front = hw * vec2f(cos(a), -sin(a));
    let thick = 0.02 * w * (1.0 - smoothstep(0.8, 1.0, swing));
    let edge_l = project(front, w, eye);
    let back_l = project(front + thick * vec2f(sin(a), cos(a)), w, eye);
    let close = 1.0 - swing;
    let back = room(uv, x, back_l, w - back_l, close, dolly, reflection, depth);
    // The leaf on this side of the frame (each one stays in its own half).
    let left = x < hw;
    let lx = select(w - x, x, left);
    let hit = leaf_hit(lx, w, eye, a);
    let s = clamp(hit.y, 0.0, hw);
    let v = 0.5 + (uv.y - 0.5) * hit.x;
    let leaf_uv = vec2f(select(1.0 - s / w, s / w, left), v);
    let leaf = get_from_color(clamp(leaf_uv, vec2f(0.0), vec2f(1.0)));
    let shaded = leaf.rgb
        * (1.0 - 0.5 * (1.0 - cos(a)) - 0.25 * sin(a) * (s / hw));
    let side_uv = clamp(vec2f(select(0.501, 0.499, left), v), vec2f(0.0), vec2f(1.0));
    let side = get_from_color(side_uv);
    let side_rgb = min(side.rgb * 1.5, vec3f(side.a));
    // Sharp at both ends, so that nothing of the doors is left at the start and the end.
    let aa = 0.003 * min(1.0, 20.0 * min(a, close)) + 1e-6;
    let c = mix(back, vec4f(side_rgb, side.a), smoothstep(-aa, aa, back_l - lx));
    return mix(c, vec4f(shaded, leaf.a), smoothstep(-aa, aa, edge_l - lx));
}
