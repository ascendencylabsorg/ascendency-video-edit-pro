// Ported from GL Transitions DirectionalScaled.glsl, author Thibaut Foussard, MIT
// based on Directional transition by Gaëtan Renaudeau

const PI: f32 = 3.141592653589793;

fn parabola(x: f32) -> f32 {
    // The original is pow(sin(x * PI), 1.); WGSL's pow returns NaN for the tiny negative
    // sin(PI) at x = 1, so the identity is written out.
    return sin(x * PI);
}

fn transition(uv: vec2f) -> vec4f {
    let direction = u.p0.xy;
    let scale = u.p0.z;
    let eased_progress = pow(sin(u.progress * PI / 2.0), 3.0);
    let p = uv + eased_progress * sign(direction);
    var f = fract(p);

    let s = 1.0 - (1.0 - (1.0 / scale)) * parabola(u.progress);
    f = (f - vec2f(0.5)) * s + vec2f(0.5);

    let mixer = step(0.0, p.y) * step(p.y, 1.0) * step(0.0, p.x) * step(p.x, 1.0);
    var col = mix(get_to_color(f), get_from_color(f), mixer);

    let border = step(0.0, f.x) * step(0.0, 1.0 - f.x) * step(0.0, f.y) * step(0.0, 1.0 - f.y);
    col *= border;

    return col;
}
