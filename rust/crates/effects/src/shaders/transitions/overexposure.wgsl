// Ported from GL Transitions Overexposure.glsl, author Ben Zhang, MIT

const OE_PI: f32 = 3.141592653589793;

fn transition(uv: vec2f) -> vec4f {
    let from_color = get_from_color(uv);
    let to_color = get_to_color(uv);

    let from_m = 1.0 - u.progress + sin(OE_PI * u.progress) * u.p0.x;
    let to_m = u.progress + sin(OE_PI * u.progress) * u.p0.x;

    return vec4f(
        from_color.r * from_color.a * from_m + to_color.r * to_color.a * to_m,
        from_color.g * from_color.a * from_m + to_color.g * to_color.a * to_m,
        from_color.b * from_color.a * from_m + to_color.b * to_color.a * to_m,
        mix(from_color.a, to_color.a, u.progress),
    );
}
