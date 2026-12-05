// finishing v1: straight-alpha, encoded sRGB SDR in and out.
struct VertexOutput {
    @builtin(position) position: vec4f,
    @location(0) tex_coord: vec2f,
}

struct FinishingUniforms {
    resolution: vec4f,
    amounts: vec4f,
}

@group(0) @binding(0) var input_texture: texture_2d<f32>;
@group(0) @binding(1) var input_sampler: sampler;
@group(1) @binding(0) var<uniform> uniforms: FinishingUniforms;

fn decode_srgb(c: vec3f) -> vec3f {
    return select(pow((c + vec3f(0.055)) / 1.055, vec3f(2.4)), c / 12.92, c <= vec3f(0.04045));
}

fn encode_srgb(c: vec3f) -> vec3f {
    return select(1.055 * pow(max(c, vec3f(0.0)), vec3f(1.0 / 2.4)) - vec3f(0.055),
                  12.92 * c, c <= vec3f(0.0031308));
}

fn sample_linear(uv: vec2f) -> vec3f {
    return decode_srgb(textureSample(input_texture, input_sampler, uv).rgb);
}

@fragment
fn fragment_main(input: VertexOutput) -> @location(0) vec4f {
    let source = textureSample(input_texture, input_sampler, input.tex_coord);
    let uv = input.tex_coord;
    let texel = vec2f(1.0, 1.0) / uniforms.resolution.xy;
    var c = decode_srgb(source.rgb);

    // Sharpen: unsharp mask against the four-neighbour average.
    let s = uniforms.amounts.x;
    let avg4 = (sample_linear(uv + vec2f(-texel.x, 0.0)) +
                sample_linear(uv + vec2f(texel.x, 0.0)) +
                sample_linear(uv + vec2f(0.0, -texel.y)) +
                sample_linear(uv + vec2f(0.0, texel.y))) * 0.25;
    c = c + (2.0 * s) * (c - avg4);

    // Fade: lift blacks while softening whites.
    let f = uniforms.amounts.z;
    c = c * (1.0 - 0.2 * f) + vec3f(0.2 * f * 0.18);

    // Vignette: positive darkens corners, negative lifts them.
    let v = uniforms.amounts.y;
    let aspect = uniforms.resolution.x / uniforms.resolution.y;
    let p = (uv - 0.5) * vec2f(aspect, 1.0);
    let d = length(p) / length(vec2f(aspect, 1.0) * 0.5);
    let w = smoothstep(0.35, 1.0, d);
    if (v > 0.0) {
        c = c * (1.0 - 0.8 * v * w);
    }
    if (v < 0.0) {
        c = mix(c, vec3f(1.0), -0.6 * v * w);
    }

    // Grain: deterministic per-pixel noise.
    let g = uniforms.amounts.w;
    let px = floor(uv * uniforms.resolution.xy);
    let n = fract(sin(dot(px, vec2f(12.9898, 78.233))) * 43758.5453) - 0.5;
    c = c + vec3f(0.15 * g * n);

    return vec4f(encode_srgb(clamp(c, vec3f(0.0), vec3f(1.0))), source.a);
}
