// Ported from GL Transitions BurnThrough.glsl, author liubailin2020@gmail.com, MIT

const OCTAVES: i32 = 4;

fn random(st: vec2f) -> f32 {
    return fract(sin(dot(st.xy, vec2f(12.9898, 78.233))) * 43758.5453123);
}

// Based on Morgan McGuire @morgan3d
// https://www.shadertoy.com/view/4dS3Wd
fn value_noise(st: vec2f) -> f32 {
    let i = floor(st);
    let f = fract(st);

    let a = random(i);
    let b = random(i + vec2f(1.0, 0.0));
    let c = random(i + vec2f(0.0, 1.0));
    let d = random(i + vec2f(1.0, 1.0));

    let u = f * f * (3.0 - 2.0 * f);

    return mix(a, b, u.x) + (c - a) * u.y * (1.0 - u.x) + (d - b) * u.x * u.y;
}

fn fbm(st_in: vec2f) -> f32 {
    var value = 0.0;
    var amplitude = 0.5;
    var st = st_in;
    for (var i = 0; i < OCTAVES; i++) {
        value += amplitude * value_noise(st);
        st *= 2.0;
        amplitude *= 0.5;
    }
    return value;
}

fn transition(uv: vec2f) -> vec4f {
    let burn_color = u.p0.xyz;
    let from_color = get_from_color(uv);
    let to_color = get_to_color(uv);
    let n = fbm(uv * 4.0);
    let e = u.progress * 1.05 - 0.05;
    let l = smoothstep(e, e + 0.05, n);
    let edge = (1.0 - l) * l * 5.0;
    return mix(to_color, from_color, l) + vec4f(burn_color, 0.0) * edge;
}
