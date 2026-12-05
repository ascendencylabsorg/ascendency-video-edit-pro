// colour-adjust v1: straight-alpha, encoded sRGB SDR in and out.
struct VertexOutput {
    @builtin(position) position: vec4f,
    @location(0) tex_coord: vec2f,
}

// a = (brightness, contrast, shine, highlight), b = (shadow, saturation, temperature, hue).
// Every value arrives already divided by 50, so each lands in -1..1.
struct ColourAdjustUniforms {
    a: vec4f,
    b: vec4f,
}

@group(0) @binding(0) var input_texture: texture_2d<f32>;
@group(0) @binding(1) var input_sampler: sampler;
@group(1) @binding(0) var<uniform> uniforms: ColourAdjustUniforms;

fn luma(c: vec3f) -> f32 {
    return dot(c, vec3f(0.2126, 0.7152, 0.0722));
}

@fragment
fn fragment_main(input: VertexOutput) -> @location(0) vec4f {
    let source = textureSample(input_texture, input_sampler, input.tex_coord);

    let brightness = uniforms.a.x;
    let contrast = uniforms.a.y;
    let shine = uniforms.a.z;
    let highlight = uniforms.a.w;
    let shadow = uniforms.b.x;
    let saturation = uniforms.b.y;
    let temperature = uniforms.b.z;
    let hue = uniforms.b.w;

    var c = source.rgb;
    c = c + 0.2 * brightness;
    c = (c - vec3f(0.5)) * (1.0 + 0.6 * contrast) + vec3f(0.5);

    let l = luma(c);
    c = c + 0.25 * highlight * smoothstep(0.5, 1.0, l);
    c = c + 0.25 * shadow * (1.0 - smoothstep(0.0, 0.5, l));
    c = c + 0.15 * shine * smoothstep(0.4, 0.9, l) * (1.0 - smoothstep(0.9, 1.0, l));

    c.r = c.r + 0.08 * temperature;
    c.b = c.b - 0.08 * temperature;

    c = mix(vec3f(luma(c)), c, 1.0 + saturation);

    // Rotate about the grey axis with Rodrigues' formula.
    let angle = hue * radians(30.0);
    let k = normalize(vec3f(1.0));
    c = c * cos(angle) + cross(k, c) * sin(angle) + k * dot(k, c) * (1.0 - cos(angle));

    return vec4f(clamp(c, vec3f(0.0), vec3f(1.0)), source.a);
}
