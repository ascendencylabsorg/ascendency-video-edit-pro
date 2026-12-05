// Ported from GL Transitions PolkaDotsCurtain.glsl, author bobylito, MIT

fn transition(uv: vec2f) -> vec4f {
    let dots = u.p0.x;
    let center = u.p0.yz;
    let next_image = distance(fract(uv * dots), vec2f(0.5, 0.5))
        < (u.progress / distance(uv, center));
    return select(get_from_color(uv), get_to_color(uv), next_image);
}
