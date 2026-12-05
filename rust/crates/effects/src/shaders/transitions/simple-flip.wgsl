// Ported from GL Transitions SimpleFlip.glsl, author nwoeanhinnogaehr, MIT
// Ported from https://gist.github.com/nwoeanhinnogaehr/408045772d255df97520

fn transition(uv: vec2f) -> vec4f {
    let q = uv;
    let x = (uv.x - 0.5) / abs(u.progress - 0.5) * 0.5 + 0.5;
    let a = get_from_color(vec2f(x, uv.y));
    let b = get_to_color(vec2f(x, uv.y));
    // Transparent beside the flipping image
    return mix(a, b, step(0.5, u.progress)) * step(abs(q.x - 0.5), abs(u.progress - 0.5));
}
