// Ported from GL Transitions StarWipe.glsl, author Ben Lucas, MIT

const SW_PI: f32 = 3.141592653589793;
const SW_STAR_ANGLE: f32 = 1.2566370614359172;

fn sw_rotate(v: vec2f, theta: f32) -> vec2f {
    let cos_theta = cos(theta);
    let sin_theta = sin(theta);

    return vec2f(
        cos_theta * v.x - sin_theta * v.y,
        sin_theta * v.x + cos_theta * v.y,
    );
}

fn sw_in_star(uv: vec2f, center: vec2f, radius: f32, star_rotation: f32) -> bool {
    var uv_centered = uv - center;
    uv_centered = sw_rotate(uv_centered, star_rotation * SW_STAR_ANGLE);
    let theta = atan2(uv_centered.y, uv_centered.x) + SW_PI;

    let uv_rotated = sw_rotate(uv_centered, -SW_STAR_ANGLE * (floor(theta / SW_STAR_ANGLE) + 0.5));

    let slope = 0.3;
    if (uv_rotated.y > 0.0) {
        return (radius + uv_rotated.x * slope > uv_rotated.y);
    } else {
        return (-radius - uv_rotated.x * slope < uv_rotated.y);
    }
}

fn transition(uv: vec2f) -> vec4f {
    let border_thickness = u.p0.x;
    let star_rotation = u.p0.y;
    let border_color = u.p1;
    let star_center = u.p2.xy;
    let progress_scaled = (2.0 * border_thickness + 1.0) * u.progress - border_thickness;
    if (sw_in_star(uv, star_center, progress_scaled, star_rotation)) {
        return get_to_color(uv);
    } else if (sw_in_star(uv, star_center, progress_scaled + border_thickness, star_rotation)) {
        return border_color;
    } else {
        return get_from_color(uv);
    }
}
