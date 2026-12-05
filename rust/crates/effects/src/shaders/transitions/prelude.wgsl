// Shared prelude for the GL Transitions ports in this directory.
// Transition shaders are ported from GL Transitions (https://github.com/gl-transitions/gl-transitions),
// MIT licence, see LICENSES/gl-transitions-MIT.txt.

struct VertexOutput {
    @builtin(position) position: vec4f,
    @location(0) tex_coord: vec2f,
}

struct TransitionUniforms {
    resolution: vec2f,
    progress: f32,
    ratio: f32,
    p0: vec4f,
    p1: vec4f,
    p2: vec4f,
    p3: vec4f,
}

@group(0) @binding(0) var from_texture: texture_2d<f32>;
@group(0) @binding(1) var to_texture: texture_2d<f32>;
@group(0) @binding(2) var frame_sampler: sampler;
@group(1) @binding(0) var<uniform> u: TransitionUniforms;

// The vertex stage gives (0,0) at the top-left; the GLSL origin is bottom-left, so the y axis is
// flipped on the way in and on the way out, keeping every ported formula in its original direction.
fn get_from_color(uv: vec2f) -> vec4f {
    return textureSampleLevel(from_texture, frame_sampler, vec2f(uv.x, 1.0 - uv.y), 0.0);
}

fn get_to_color(uv: vec2f) -> vec4f {
    return textureSampleLevel(to_texture, frame_sampler, vec2f(uv.x, 1.0 - uv.y), 0.0);
}

@fragment
fn fragment_main(input: VertexOutput) -> @location(0) vec4f {
    return transition(vec2f(input.tex_coord.x, 1.0 - input.tex_coord.y));
}
