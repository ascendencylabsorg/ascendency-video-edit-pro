// Ported from GL Transitions Squeeze.glsl, author gre, MIT

fn transition(uv: vec2f) -> vec4f {
    let color_separation = u.p0.x;
    let y = 0.5 + (uv.y - 0.5) / (1.0 - u.progress);
    if (y < 0.0 || y > 1.0) {
        return get_to_color(uv);
    }
    let fp = vec2f(uv.x, y);
    let off = u.progress * vec2f(0.0, color_separation);
    let c = get_from_color(fp);
    let cn = get_from_color(fp - off);
    let cp = get_from_color(fp + off);
    return vec4f(cn.r, c.g, cp.b, c.a);
}
