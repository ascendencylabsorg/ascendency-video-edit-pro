// Ported from GL Transitions TvTurnOff.glsl, author gre, MIT

fn tv_get_color(uv: vec2f, is_from: bool) -> vec4f {
    return select(get_to_color(uv), get_from_color(uv), is_from);
}

// The screen at a time t of its power-off: 0 is the full image, 1 is off
fn tv_screen(uv: vec2f, t: f32, is_from: bool, screen_color: vec4f, glow: f32) -> vec4f {
    let ratio = u.ratio;
    let collapse = smoothstep(0.0, 0.4, t); // the image squeezes into a line
    let shrink = smoothstep(0.3, 0.65, t); // the line shrinks into a dot
    let fade = 0.4 * smoothstep(0.75, 1.0, t); // the dot dims
    let radius = 0.01 * (1.0 - fade);
    // half size of the picture, in height units (x is scaled by ratio)
    let size = vec2f(mix(0.5 * ratio, radius, shrink), mix(0.5, radius, collapse));
    let p = (uv - vec2f(0.5)) * vec2f(ratio, 1.0);
    let q = clamp(vec2f(0.5) + 0.5 * p / size, vec2f(0.0), vec2f(1.0));
    let c = tv_get_color(q, is_from);
    let white = smoothstep(0.4, 1.0, collapse);
    let light = vec4f(mix(min(c.rgb * (1.0 + 2.0 * collapse), vec3f(1.0)), vec3f(1.0), white), c.a);
    // soft edges, outside the picture so that t = 0 is the exact image
    let d = abs(p) - size;
    let dist = length(max(d, vec2f(0.0))) + min(max(d.x, d.y), 0.0);
    let inside = clamp(1.0 - dist / 0.004, 0.0, 1.0);
    let mid = tv_get_color(vec2f(0.5), is_from);
    let halo = vec4f(
        mix(mix(mid.rgb, vec3f(1.0), 0.7), vec3f(1.0, 0.92, 0.8), shrink),
        mid.a,
    );
    let h = 1.0
        - exp(-2.0 * glow * white * exp(-max(dist, 0.0) / (0.02 + 0.04 * shrink)));
    let col = mix(screen_color, halo, h * (1.0 - fade));
    return mix(col, light, inside * (1.0 - fade));
}

fn transition(uv: vec2f) -> vec4f {
    let screen_color = u.p0;
    let glow = u.p1.x;
    if (u.progress < 0.5) {
        return tv_screen(uv, 2.0 * u.progress, true, screen_color, glow);
    }
    return tv_screen(uv, 2.0 - 2.0 * u.progress, false, screen_color, glow);
}
