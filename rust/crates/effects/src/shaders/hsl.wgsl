// hsl v1: straight-alpha, encoded sRGB SDR in and out.
struct VertexOutput {
    @builtin(position) position: vec4f,
    @location(0) tex_coord: vec2f,
}

struct HslUniforms {
    hue_a: vec4f,
    hue_b: vec4f,
    sat_a: vec4f,
    sat_b: vec4f,
    light_a: vec4f,
    light_b: vec4f,
}

@group(0) @binding(0) var input_texture: texture_2d<f32>;
@group(0) @binding(1) var input_sampler: sampler;
@group(1) @binding(0) var<uniform> uniforms: HslUniforms;

// Hue centres in degrees, band order: red, orange, yellow, green, cyan, blue, purple, magenta.
const HUE_CENTRES = array<f32, 8>(0.0, 30.0, 60.0, 120.0, 180.0, 240.0, 270.0, 300.0);

fn positive_mod(x: f32, m: f32) -> f32 {
    return x - m * floor(x / m);
}

fn rgb_to_hsl(c: vec3f) -> vec3f {
    let max_c = max(c.r, max(c.g, c.b));
    let min_c = min(c.r, min(c.g, c.b));
    let chroma = max_c - min_c;
    let l = (max_c + min_c) * 0.5;
    var h = 0.0;
    var s = 0.0;
    if (chroma > 0.0) {
        s = chroma / max(1.0 - abs(2.0 * l - 1.0), 1e-6);
        if (max_c == c.r) {
            h = (c.g - c.b) / chroma;
        } else if (max_c == c.g) {
            h = (c.b - c.r) / chroma + 2.0;
        } else {
            h = (c.r - c.g) / chroma + 4.0;
        }
        h = positive_mod(h * 60.0, 360.0);
    }
    return vec3f(h, clamp(s, 0.0, 1.0), l);
}

fn hue_channel(p: f32, q: f32, t_in: f32) -> f32 {
    var t = t_in;
    if (t < 0.0) {
        t = t + 1.0;
    }
    if (t > 1.0) {
        t = t - 1.0;
    }
    if (t < 1.0 / 6.0) {
        return p + (q - p) * 6.0 * t;
    }
    if (t < 0.5) {
        return q;
    }
    if (t < 2.0 / 3.0) {
        return p + (q - p) * (2.0 / 3.0 - t) * 6.0;
    }
    return p;
}

fn hsl_to_rgb(hsl: vec3f) -> vec3f {
    let h = positive_mod(hsl.x, 360.0) / 360.0;
    let s = clamp(hsl.y, 0.0, 1.0);
    let l = clamp(hsl.z, 0.0, 1.0);
    if (s <= 0.0) {
        return vec3f(l);
    }
    let q = select(l + s - l * s, l * (1.0 + s), l < 0.5);
    let p = 2.0 * l - q;
    return vec3f(
        hue_channel(p, q, h + 1.0 / 3.0),
        hue_channel(p, q, h),
        hue_channel(p, q, h - 1.0 / 3.0),
    );
}

// Piecewise-linear tent on the hue circle: 1 at the band centre, 0 at its neighbours.
fn hue_weight(h_deg: f32, centre: f32, prev: f32, next: f32) -> f32 {
    let to_next = positive_mod(next - centre, 360.0);
    let to_prev = positive_mod(centre - prev, 360.0);
    let forward = positive_mod(h_deg - centre, 360.0);
    let backward = positive_mod(centre - h_deg, 360.0);
    if (forward <= to_next) {
        return max(0.0, 1.0 - forward / max(to_next, 1e-6));
    }
    if (backward <= to_prev) {
        return max(0.0, 1.0 - backward / max(to_prev, 1e-6));
    }
    return 0.0;
}

fn band_weight(h_deg: f32, band: i32) -> f32 {
    let centre = HUE_CENTRES[band];
    let prev = HUE_CENTRES[(band + 7) % 8];
    let next = HUE_CENTRES[(band + 1) % 8];
    return hue_weight(h_deg, centre, prev, next);
}

@fragment
fn fragment_main(input: VertexOutput) -> @location(0) vec4f {
    let source = textureSample(input_texture, input_sampler, input.tex_coord);
    let hsl = rgb_to_hsl(source.rgb);

    var hue_values = array<f32, 8>(
        uniforms.hue_a.x, uniforms.hue_a.y, uniforms.hue_a.z, uniforms.hue_a.w,
        uniforms.hue_b.x, uniforms.hue_b.y, uniforms.hue_b.z, uniforms.hue_b.w,
    );
    var sat_values = array<f32, 8>(
        uniforms.sat_a.x, uniforms.sat_a.y, uniforms.sat_a.z, uniforms.sat_a.w,
        uniforms.sat_b.x, uniforms.sat_b.y, uniforms.sat_b.z, uniforms.sat_b.w,
    );
    var light_values = array<f32, 8>(
        uniforms.light_a.x, uniforms.light_a.y, uniforms.light_a.z, uniforms.light_a.w,
        uniforms.light_b.x, uniforms.light_b.y, uniforms.light_b.z, uniforms.light_b.w,
    );

    var dh = 0.0;
    var ds = 0.0;
    var dl = 0.0;
    for (var i = 0; i < 8; i = i + 1) {
        let w = band_weight(hsl.x, i);
        dh = dh + w * hue_values[i];
        ds = ds + w * sat_values[i];
        dl = dl + w * light_values[i];
    }

    // Chroma guard: greys and near-greys are not touched.
    let g = smoothstep(0.02, 0.15, hsl.y);
    let h = positive_mod(hsl.x + g * dh * 30.0, 360.0);
    let s = clamp(hsl.y * (1.0 + g * ds), 0.0, 1.0);
    let l = clamp(
        hsl.z + g * dl * 0.5 * (1.0 - abs(2.0 * hsl.z - 1.0)),
        0.0,
        1.0,
    );

    return vec4f(hsl_to_rgb(vec3f(h, s, l)), source.a);
}
