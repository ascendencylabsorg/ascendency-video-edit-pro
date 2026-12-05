// Ported from GL Transitions GlitchMemories.glsl, author Gunnar Roth, MIT
// based on work from natewave

fn transition(p: vec2f) -> vec4f {
    let block = floor(p.xy / vec2f(16.0));
    var uv_noise = block / vec2f(64.0);
    uv_noise += floor(vec2f(u.progress) * vec2f(1200.0, 3500.0)) / vec2f(64.0);
    let dist = (fract(uv_noise) - vec2f(0.5)) * 0.3 * (1.0 - u.progress) * smoothstep(0.0, 0.05, u.progress);
    let red = p + dist * 0.2;
    let green = p + dist * 0.3;
    let blue = p + dist * 0.5;

    let center = mix(get_from_color(green), get_to_color(green), u.progress);
    return vec4f(
        mix(get_from_color(red), get_to_color(red), u.progress).r,
        center.g,
        mix(get_from_color(blue), get_to_color(blue), u.progress).b,
        center.a,
    );
}
