// chroma-key v1: straight-alpha, encoded sRGB SDR in and out.
//
// The key is compared against the pixel in YCbCr chroma space, so brightness
// variation across a green or blue screen does not change the decision. Pixels
// close to the key become transparent; everything else keeps its alpha.
struct VertexOutput {
    @builtin(position) position: vec4f,
    @location(0) tex_coord: vec2f,
}

// key = (key r, key g, key b, similarity), edge = (softness, spill, 0, 0).
struct ChromaKeyUniforms {
    key: vec4f,
    edge: vec4f,
}

@group(0) @binding(0) var input_texture: texture_2d<f32>;
@group(0) @binding(1) var input_sampler: sampler;
@group(1) @binding(0) var<uniform> uniforms: ChromaKeyUniforms;

fn chroma_cb(c: vec3f) -> f32 {
    return -0.168736 * c.r - 0.331264 * c.g + 0.5 * c.b;
}

fn chroma_cr(c: vec3f) -> f32 {
    return 0.5 * c.r - 0.418688 * c.g - 0.081312 * c.b;
}

fn luma(c: vec3f) -> f32 {
    return dot(c, vec3f(0.2126, 0.7152, 0.0722));
}

@fragment
fn fragment_main(input: VertexOutput) -> @location(0) vec4f {
    let px = textureSample(input_texture, input_sampler, input.tex_coord);

    let key = uniforms.key.rgb;
    let similarity = uniforms.key.w;
    let softness = uniforms.edge.x;
    let spill = uniforms.edge.y;

    let d = distance(
        vec2f(chroma_cb(px.rgb), chroma_cr(px.rgb)),
        vec2f(chroma_cb(key), chroma_cr(key)),
    );

    // Inside the similarity radius is fully keyed; the softness band fades out.
    var a = step(similarity, d);
    if (softness > 0.0001) {
        a = smoothstep(similarity, similarity + softness, d);
    }

    // Pull the key colour out of whatever survives, weighted by how much was
    // removed, so the subject does not keep a green rim.
    let rgb = mix(px.rgb, vec3f(luma(px.rgb)), spill * (1.0 - a));

    return vec4f(rgb, px.a * a);
}
