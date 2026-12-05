// Ported from GL Transitions FlyEye.glsl, author gre, MIT

fn transition(p: vec2f) -> vec4f {
    let size = u.p0.x;
    let zoom = u.p0.y;
    let color_separation = u.p0.z;
    let inv = 1.0 - u.progress;
    let disp = size * vec2f(cos(zoom * p.x), sin(zoom * p.y));
    let tex_to = get_to_color(p + inv * disp);
    let from_center = get_from_color(p + u.progress * disp);
    let tex_from = vec4f(
        get_from_color(p + u.progress * disp * (1.0 - color_separation)).r,
        from_center.g,
        get_from_color(p + u.progress * disp * (1.0 + color_separation)).b,
        from_center.a,
    );
    return tex_to * u.progress + tex_from * inv;
}
