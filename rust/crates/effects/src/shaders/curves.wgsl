// curves v1: straight-alpha, encoded sRGB SDR in and out.
struct VertexOutput {
    @builtin(position) position: vec4f,
    @location(0) tex_coord: vec2f,
}

// Each curve is five output values sampled at inputs 0, 0.25, 0.5, 0.75, 1.
struct CurvesUniforms {
    master_a: vec4f,
    master_b: vec4f,
    red_a: vec4f,
    red_b: vec4f,
    green_a: vec4f,
    green_b: vec4f,
    blue_a: vec4f,
    blue_b: vec4f,
}

@group(0) @binding(0) var input_texture: texture_2d<f32>;
@group(0) @binding(1) var input_sampler: sampler;
@group(1) @binding(0) var<uniform> uniforms: CurvesUniforms;

const CURVE_SPACING = 0.25;

// Monotone piecewise-cubic Hermite (Fritsch-Carlson) through five evenly spaced points.
fn eval_curve(points_in: array<f32, 5>, x_in: f32) -> f32 {
    var points = points_in;
    let x = clamp(x_in, 0.0, 1.0);

    var slopes = array<f32, 4>(0.0, 0.0, 0.0, 0.0);
    for (var i = 0; i < 4; i = i + 1) {
        slopes[i] = (points[i + 1] - points[i]) / CURVE_SPACING;
    }

    var tangents = array<f32, 5>(0.0, 0.0, 0.0, 0.0, 0.0);
    tangents[0] = slopes[0];
    tangents[4] = slopes[3];
    for (var i = 1; i < 4; i = i + 1) {
        tangents[i] = (slopes[i - 1] + slopes[i]) * 0.5;
    }

    // Fritsch-Carlson filter: keep the interpolant monotone on every segment.
    for (var i = 0; i < 4; i = i + 1) {
        let slope = slopes[i];
        if (slope == 0.0) {
            tangents[i] = 0.0;
            tangents[i + 1] = 0.0;
        } else {
            let alpha = tangents[i] / slope;
            let beta = tangents[i + 1] / slope;
            let norm = alpha * alpha + beta * beta;
            if (norm > 9.0) {
                let scale = 3.0 / sqrt(norm);
                tangents[i] = scale * alpha * slope;
                tangents[i + 1] = scale * beta * slope;
            }
        }
    }

    let segment = min(i32(floor(x / CURVE_SPACING)), 3);
    let t = (x - f32(segment) * CURVE_SPACING) / CURVE_SPACING;
    let t2 = t * t;
    let t3 = t2 * t;
    let h00 = 2.0 * t3 - 3.0 * t2 + 1.0;
    let h10 = t3 - 2.0 * t2 + t;
    let h01 = -2.0 * t3 + 3.0 * t2;
    let h11 = t3 - t2;
    let value = h00 * points[segment]
        + h10 * CURVE_SPACING * tangents[segment]
        + h01 * points[segment + 1]
        + h11 * CURVE_SPACING * tangents[segment + 1];
    return clamp(value, 0.0, 1.0);
}

@fragment
fn fragment_main(input: VertexOutput) -> @location(0) vec4f {
    let source = textureSample(input_texture, input_sampler, input.tex_coord);

    let master = array<f32, 5>(
        uniforms.master_a.x, uniforms.master_a.y, uniforms.master_a.z, uniforms.master_a.w,
        uniforms.master_b.x,
    );
    let red = array<f32, 5>(
        uniforms.red_a.x, uniforms.red_a.y, uniforms.red_a.z, uniforms.red_a.w,
        uniforms.red_b.x,
    );
    let green = array<f32, 5>(
        uniforms.green_a.x, uniforms.green_a.y, uniforms.green_a.z, uniforms.green_a.w,
        uniforms.green_b.x,
    );
    let blue = array<f32, 5>(
        uniforms.blue_a.x, uniforms.blue_a.y, uniforms.blue_a.z, uniforms.blue_a.w,
        uniforms.blue_b.x,
    );

    // Master tone curve over the luma-agnostic channels, then per-channel curves.
    let toned = vec3f(
        eval_curve(master, source.r),
        eval_curve(master, source.g),
        eval_curve(master, source.b),
    );
    let graded = vec3f(
        eval_curve(red, toned.r),
        eval_curve(green, toned.g),
        eval_curve(blue, toned.b),
    );

    return vec4f(graded, source.a);
}
