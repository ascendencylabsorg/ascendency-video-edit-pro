// colour-grade v1: straight-alpha, encoded sRGB SDR in and out.
struct VertexOutput {
    @builtin(position) position: vec4f,
    @location(0) tex_coord: vec2f,
}

struct GradeUniforms {
    grade_a: vec4f,
    grade_b: vec4f,
    shadow_tint: vec4f,
    highlight_tint: vec4f,
}

@group(0) @binding(0) var input_texture: texture_2d<f32>;
@group(0) @binding(1) var input_sampler: sampler;
@group(1) @binding(0) var<uniform> uniforms: GradeUniforms;

fn decode_srgb(c: vec3f) -> vec3f {
    return select(pow((c + vec3f(0.055)) / 1.055, vec3f(2.4)), c / 12.92, c <= vec3f(0.04045));
}

fn encode_srgb(c: vec3f) -> vec3f {
    return select(1.055 * pow(max(c, vec3f(0.0)), vec3f(1.0 / 2.4)) - vec3f(0.055),
                  12.92 * c, c <= vec3f(0.0031308));
}

fn luma(c: vec3f) -> f32 {
    return dot(c, vec3f(0.2126, 0.7152, 0.0722));
}

@fragment
fn fragment_main(input: VertexOutput) -> @location(0) vec4f {
    let source = textureSample(input_texture, input_sampler, input.tex_coord);
    let a = uniforms.grade_a;
    let b = uniforms.grade_b;
    var c = decode_srgb(source.rgb) * exp2(a.x);
    let gains = vec3f(1.0 + 0.25 * a.y, 1.0 - 0.18 * a.z, 1.0 - 0.25 * a.y);
    c *= gains / luma(gains);
    c = select(vec3f(0.0), 0.18 * pow(max(c, vec3f(0.0)) / 0.18, vec3f(1.0 + a.w)), c > vec3f(0.0));
    let w = smoothstep(0.0, 1.0, encode_srgb(vec3f(luma(c))).x);
    c *= uniforms.shadow_tint.rgb + (uniforms.highlight_tint.rgb - uniforms.shadow_tint.rgb) * w;
    let y = luma(c);
    c = vec3f(y) + (c - vec3f(y)) * (1.0 + b.x);
    if (b.y > 0.0) {
        c = c * (1.0 + b.y) / (vec3f(1.0) + b.y * c);
    }
    let encoded = encode_srgb(clamp(c, vec3f(0.0), vec3f(1.0)));
    return vec4f(source.rgb + (encoded - source.rgb) * b.z, source.a);
}
