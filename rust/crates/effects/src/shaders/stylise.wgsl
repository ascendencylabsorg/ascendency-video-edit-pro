// stylise v1: straight-alpha, encoded sRGB SDR in and out.
//
// Every effect resamples or transforms the encoded source directly, so no
// linear-light conversion is needed: mirror, pixelate and kaleidoscope move the
// sample point, rgb split takes each channel from a different texel, and invert,
// posterize, threshold, sepia, scanlines and emboss transform the sampled colour
// in place.
struct VertexOutput {
    @builtin(position) position: vec4f,
    @location(0) tex_coord: vec2f,
}

// mode.x selects the effect: 0 mirror, 1 pixelate, 2 rgb split, 3 invert,
// 4 posterize, 5 threshold, 6 kaleidoscope, 7 sepia, 8 scanlines, 9 emboss.
// mode.y is the 0..1 amount for pixelate, rgb split and sepia, the 2..16 level
// count for posterize, the 0..100 cutoff for threshold, the 2..12 segment count
// for kaleidoscope, the 1..4 line height for scanlines and the 0..100 strength
// for emboss. mode.z is the mirror direction (0 horizontal, 1 vertical) and the
// 0..100 darkness for scanlines.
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
    if (mode < 2.5) {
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

    // Invert: flip every channel; alpha is untouched.
    if (mode < 3.5) {
        let source = textureSample(input_texture, input_sampler, uv);
        return vec4f(1.0 - source.rgb, source.a);
    }

    // Posterize: squeeze each channel into 2..16 flat levels.
    if (mode < 4.5) {
        let source = textureSample(input_texture, input_sampler, uv);
        let levels = clamp(round(uniforms.mode.y), 2.0, 16.0);
        let steps = vec3f(levels - 1.0);
        let quantised = min(floor(source.rgb * levels), steps) / steps;
        return vec4f(quantised, source.a);
    }

    // Threshold: luma above the 0..100 cutoff turns white, everything else black.
    if (mode < 5.5) {
        let source = textureSample(input_texture, input_sampler, uv);
        let cutoff = clamp(uniforms.mode.y, 0.0, 100.0) / 100.0;
        let luma = dot(source.rgb, vec3f(0.2126, 0.7152, 0.0722));
        let level = select(0.0, 1.0, luma >= cutoff);
        return vec4f(vec3f(level), source.a);
    }

    // Kaleidoscope: fold the polar angle around the frame centre into one
    // mirrored segment of 2*pi/S and sample the source at the folded position.
    if (mode < 6.5) {
        let segments = clamp(round(uniforms.mode.y), 2.0, 12.0);
        let aspect = uniforms.resolution.x / uniforms.resolution.y;
        let centred = (uv - vec2f(0.5)) * vec2f(aspect, 1.0);
        let radius = length(centred);
        let segment_angle = 6.28318530718 / segments;
        let turns = atan2(centred.y, centred.x) / segment_angle;
        let index = floor(turns);
        let fraction = turns - index;
        // Mirror every other segment so the wedges meet edge to edge.
        let mirrored = (index - 2.0 * floor(index * 0.5)) > 0.5;
        let folded = select(fraction, 1.0 - fraction, mirrored) * segment_angle;
        let folded_uv = vec2f(0.5) + vec2f(cos(folded), sin(folded)) * radius / vec2f(aspect, 1.0);
        return textureSample(input_texture, input_sampler, folded_uv);
    }

    // Sepia: blend the sampled colour towards the classic warm brown tint.
    if (mode < 7.5) {
        let amount = clamp(uniforms.mode.y, 0.0, 1.0);
        let source = textureSample(input_texture, input_sampler, uv);
        let tint = clamp(
            vec3f(
                dot(source.rgb, vec3f(0.393, 0.769, 0.189)),
                dot(source.rgb, vec3f(0.349, 0.686, 0.168)),
                dot(source.rgb, vec3f(0.272, 0.534, 0.131)),
            ),
            vec3f(0.0),
            vec3f(1.0),
        );
        return vec4f(mix(source.rgb, tint, amount), source.a);
    }

    // Scanlines: darken every odd row so the frame reads like a CRT.
    if (mode < 8.5) {
        let height = clamp(round(uniforms.mode.y), 1.0, 4.0);
        let darkness = clamp(uniforms.mode.z, 0.0, 100.0) / 100.0;
        let row = floor(uv.y * uniforms.resolution.y / height);
        let odd = (row - 2.0 * floor(row * 0.5)) > 0.5;
        let scale = select(1.0, 1.0 - darkness, odd);
        let source = textureSample(input_texture, input_sampler, uv);
        return vec4f(source.rgb * scale, source.a);
    }

    // Emboss: a grey relief built from the luma difference across one texel, so
    // flat areas land on mid-grey and edges stand out light or dark.
    let strength = clamp(uniforms.mode.y, 0.0, 100.0) / 50.0;
    let left = textureSample(input_texture, input_sampler, uv - texel);
    let right = textureSample(input_texture, input_sampler, uv + texel);
    let difference = dot(left.rgb, vec3f(0.2126, 0.7152, 0.0722))
        - dot(right.rgb, vec3f(0.2126, 0.7152, 0.0722));
    let level = clamp(0.5 + difference * strength, 0.0, 1.0);
    let source = textureSample(input_texture, input_sampler, uv);
    return vec4f(vec3f(level), source.a);
}
