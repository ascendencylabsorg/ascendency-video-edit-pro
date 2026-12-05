// Ported from GL Transitions VerticalOpen.glsl, author martiniti, MIT

fn transition(uv: vec2f) -> vec4f {
    let regress = 1.0 - u.progress;
    let s = 2.0 - abs((uv.x - 0.5) / (regress - 1.0)) - 2.0 * regress;

    return mix(get_from_color(uv), get_to_color(uv), smoothstep(0.0, 0.5, s));
}
