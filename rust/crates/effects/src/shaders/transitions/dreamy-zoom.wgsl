// Ported from GL Transitions DreamyZoom.glsl, author Zeh Fernando, MIT

// In degrees
const DEG2RAD: f32 = 0.03926990816987241548078304229099;

fn transition(uv: vec2f) -> vec4f {
    // In degrees
    let rotation = u.p0.x;
    // Multiplier
    let scale = u.p0.y;
    let first_half = u.progress < 0.5;
    let phase = select((u.progress - 0.5) * 2.0, u.progress * 2.0, first_half);
    let angle_offset = select(
        mix(-rotation * DEG2RAD, 0.0, phase),
        mix(0.0, rotation * DEG2RAD, phase),
        first_half,
    );
    let new_scale = select(mix(scale, 1.0, phase), mix(1.0, scale, phase), first_half);

    let center = vec2f(0.0, 0.0);
    let p = (uv.xy - vec2f(0.5, 0.5)) / new_scale * vec2f(u.ratio, 1.0);

    let angle = atan2(p.y, p.x) + angle_offset;
    let dist = distance(center, p);
    let q = vec2f(cos(angle) * dist / u.ratio + 0.5, sin(angle) * dist + 0.5);
    let c = select(get_to_color(q), get_from_color(q), first_half);

    // The flash lights up the image, not the transparent areas around it.
    let flash = select(mix(1.0, 0.0, phase), mix(0.0, 1.0, phase), first_half);
    return vec4f(c.rgb + flash, c.a);
}
