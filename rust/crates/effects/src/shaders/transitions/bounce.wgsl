// Ported from GL Transitions Bounce.glsl, author Adrian Purser, MIT

const BOUNCE_PI: f32 = 3.14159265358;

fn transition(uv: vec2f) -> vec4f {
    let shadow_colour = u.p0;
    let shadow_height = u.p1.x;
    let bounces = u.p1.y;
    let time = u.progress;
    let stime = sin(time * BOUNCE_PI / 2.0);
    let phase = time * BOUNCE_PI * bounces;
    let y = abs(cos(phase)) * (1.0 - stime);
    let d = uv.y - y;
    let to = get_to_color(uv);
    return mix(
        mix(
            to,
            vec4f(shadow_colour.rgb, 1.0), // shadow_colour.a is in the amount: the shadow darkens, it does not make the image transparent
            step(d, shadow_height)
                * (1.0
                    - mix(
                        ((d / shadow_height) * shadow_colour.a) + (1.0 - shadow_colour.a),
                        1.0,
                        smoothstep(0.95, 1.0, u.progress),
                    ))
                * to.a, // cast on the incoming image, not on its transparent areas
        ),
        get_from_color(vec2f(uv.x, uv.y + (1.0 - y))),
        step(d, 0.0),
    );
}
