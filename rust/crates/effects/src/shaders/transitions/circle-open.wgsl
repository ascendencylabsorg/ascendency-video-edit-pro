// Ported from GL Transitions CircleOpen.glsl, author gre, MIT

const CENTER: vec2f = vec2f(0.5, 0.5);
const SQRT_2: f32 = 1.414213562373;

fn transition(uv: vec2f) -> vec4f {
    let smoothness = u.p0.x;
    let opening = u.p0.y != 0.0;
    let x = select(1.0 - u.progress, u.progress, opening);
    let m = smoothstep(-smoothness, 0.0, SQRT_2 * distance(CENTER, uv) - x * (1.0 + smoothness));
    return mix(get_from_color(uv), get_to_color(uv), select(m, 1.0 - m, opening));
}
