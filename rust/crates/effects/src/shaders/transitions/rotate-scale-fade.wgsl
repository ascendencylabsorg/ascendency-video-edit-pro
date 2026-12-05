// Ported from GL Transitions RotateScaleFade.glsl, author Fernando Kuteken, MIT

const RSF_PI: f32 = 3.14159265359;

fn transition(uv: vec2f) -> vec4f {
    let center = u.p0.xy;
    let rotations = u.p0.z;
    let scale = u.p0.w;
    let back_color = u.p1;

    let difference = uv - center;
    let dir = normalize(difference);
    let dist = length(difference);

    let angle = 2.0 * RSF_PI * rotations * u.progress;

    let c = cos(angle);
    let s = sin(angle);

    let current_scale = mix(scale, 1.0, 2.0 * abs(u.progress - 0.5));

    let rotated_dir = vec2f(dir.x * c - dir.y * s, dir.x * s + dir.y * c);
    let rotated_uv = center + rotated_dir * dist / current_scale;

    if (rotated_uv.x < 0.0 || rotated_uv.x > 1.0 || rotated_uv.y < 0.0 || rotated_uv.y > 1.0) {
        return back_color;
    }

    return mix(get_from_color(rotated_uv), get_to_color(rotated_uv), u.progress);
}
