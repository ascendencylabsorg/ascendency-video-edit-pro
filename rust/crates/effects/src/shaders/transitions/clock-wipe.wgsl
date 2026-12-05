// Ported from GL Transitions ClockWipe.glsl, author Fernando Kuteken, MIT

const CW_PI: f32 = 3.141592653589;

fn transition(uv: vec2f) -> vec4f {
    let starting_angle = u.p0.x;
    let offset = starting_angle * CW_PI / 180.0;
    let angle = atan2(uv.y - 0.5, uv.x - 0.5) + offset;
    var normalized_angle = (angle + CW_PI) / (2.0 * CW_PI);
    normalized_angle = normalized_angle - floor(normalized_angle);

    return mix(
        get_from_color(uv),
        get_to_color(uv),
        step(normalized_angle, u.progress),
    );
}
