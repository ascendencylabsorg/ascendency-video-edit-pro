// denoise v1: straight-alpha, encoded sRGB SDR in and out.
struct VertexOutput {
    @builtin(position) position: vec4f,
    @location(0) tex_coord: vec2f,
}

// amount.x = strength in 0..1, remaining lanes unused.
struct DenoiseUniforms {
    resolution: vec4f,
    amount: vec4f,
}

@group(0) @binding(0) var input_texture: texture_2d<f32>;
@group(0) @binding(1) var input_sampler: sampler;
@group(1) @binding(0) var<uniform> uniforms: DenoiseUniforms;

fn decode_srgb(c: vec3f) -> vec3f {
    return select(pow((c + vec3f(0.055)) / 1.055, vec3f(2.4)), c / 12.92, c <= vec3f(0.04045));
}

fn encode_srgb(c: vec3f) -> vec3f {
    return select(1.055 * pow(max(c, vec3f(0.0)), vec3f(1.0 / 2.4)) - vec3f(0.055),
                  12.92 * c, c <= vec3f(0.0031308));
}

@fragment
fn fragment_main(input: VertexOutput) -> @location(0) vec4f {
    let source = textureSample(input_texture, input_sampler, input.tex_coord);
    let strength = clamp(uniforms.amount.x, 0.0, 1.0);
    if (strength <= 0.0) {
        return source;
    }

    let uv = input.tex_coord;
    let texel = vec2f(1.0, 1.0) / uniforms.resolution.xy;
    let centre = decode_srgb(source.rgb);
    // Range sigma in linear light. The falloff is driven by the squared norm of the
    // three-channel difference, so a full 0..1 luma step contributes 3.0 (not 1.0) to
    // the exponent; the top of the range is sized so that a strong but realisable
    // outlier is smoothed while a 0|1 edge still gets a ~1e-5 weight and stays put.
    let sigma_r = mix(0.02, 0.35, strength);

    // 5x5 edge-preserving bilateral: spatial falloff times range falloff.
    var total = 0.0;
    var sum = vec3f(0.0);
    for (var dy = -2; dy <= 2; dy = dy + 1) {
        for (var dx = -2; dx <= 2; dx = dx + 1) {
            let offset = vec2f(f32(dx), f32(dy));
            let neighbour = decode_srgb(textureSample(input_texture, input_sampler, uv + offset * texel).rgb);
            let delta = neighbour - centre;
            let spatial = exp(-f32(dx * dx + dy * dy) / (2.0 * 1.5 * 1.5));
            let range = exp(-dot(delta, delta) / (2.0 * sigma_r * sigma_r));
            let w = spatial * range;
            total = total + w;
            sum = sum + w * neighbour;
        }
    }

    let filtered = sum / total;
    let c = mix(centre, filtered, strength);
    return vec4f(encode_srgb(clamp(c, vec3f(0.0), vec3f(1.0))), source.a);
}
