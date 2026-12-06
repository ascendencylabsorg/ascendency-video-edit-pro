// Ported from GL Transitions FadeGrayscale.glsl, author gre, MIT

fn grayscale(color: vec3f) -> vec3f {
    return vec3f(0.2126 * color.r + 0.7152 * color.g + 0.0722 * color.b);
}

fn transition(uv: vec2f) -> vec4f {
    let intensity = u.p0.x;
    let fc = get_from_color(uv);
    let tc = get_to_color(uv);
    return mix(
        mix(vec4f(grayscale(fc.rgb), fc.a), fc, smoothstep(1.0 - intensity, 0.0, u.progress)),
        mix(vec4f(grayscale(tc.rgb), tc.a), tc, smoothstep(intensity, 1.0, u.progress)),
        u.progress
    );
}
