// stylise v1: straight-alpha, encoded sRGB SDR in and out.
//
// All three effects resample the encoded source directly, so no linear-light
// conversion is needed: mirror and pixelate move the sample point, and rgb
// split takes each channel from a different texel.
struct VertexOutput {
    @builtin(position) position: vec4f,
    @location(0) tex_coord: vec2f,
}

// mode.x selects the effect: 0 mirror, 1 pixelate, 2 rgb split.
// mode.y is the 0..1 amount, mode.z the mirror direction (0 horizontal, 1 vertical).
struct StyliseUniforms {
    resolution: vec4f,
    mode: vec4f,
}

@group(0) @binding(0) var input_texture: texture_2d<f32>;
@group(0) @binding(1) var input_sampler: sampler;
@group(1) @binding(0) var<uniform> uniforms: StyliseUniforms;

@fragment
fn fragment_main(input: VertexOutput) -> @location(0) vec4f {
    let uv = input.tex_coord;
    let texel = vec2f(1.0, 1.0) / uniforms.resolution.xy;
    let mode = uniforms.mode.x;

    // Mirror: reflect one half of the frame onto the other, amount unused.
    if (mode < 0.5) {
        var sampled_uv = vec2f(select(uv.x, 1.0 - uv.x, uv.x > 0.5), uv.y);
        if (uniforms.mode.z > 0.5) {
            sampled_uv = vec2f(uv.x, select(uv.y, 1.0 - uv.y, uv.y > 0.5));
        }
        return textureSample(input_texture, input_sampler, sampled_uv);
    }

    // Pixelate: one sample per square block of 1..64 pixels, taken at its centre.
    if (mode < 1.5) {
        let amount = clamp(uniforms.mode.y, 0.0, 1.0);
        let block = max(1.0, round(mix(1.0, 64.0, amount)));
        let pixel = uv * uniforms.resolution.xy;
        let origin = floor(pixel / block) * block;
        let centre = (origin + vec2f(block * 0.5)) / uniforms.resolution.xy;
        return textureSample(input_texture, input_sampler, centre);
    }

    // RGB split: pull red and blue apart by up to 20 texels horizontally.
    let amount = clamp(uniforms.mode.y, 0.0, 1.0);
    let offset = vec2f(amount * 20.0 * texel.x, 0.0);
    let centre = textureSample(input_texture, input_sampler, uv);
    return vec4f(
        textureSample(input_texture, input_sampler, uv + offset).r,
        centre.g,
        textureSample(input_texture, input_sampler, uv - offset).b,
        centre.a,
    );
}
