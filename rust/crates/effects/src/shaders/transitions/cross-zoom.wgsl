// Ported from GL Transitions CrossZoom.glsl, author rectalogic, MIT

const PI: f32 = 3.141592653589793;

fn linear_ease(begin: f32, change: f32, duration: f32, time: f32) -> f32 {
    return change * time / duration + begin;
}

fn exponential_ease_in_out(begin: f32, change: f32, duration: f32, time: f32) -> f32 {
    if (time == 0.0) {
        return begin;
    } else if (time == duration) {
        return begin + change;
    }
    let t = time / (duration / 2.0);
    if (t < 1.0) {
        return change / 2.0 * pow(2.0, 10.0 * (t - 1.0)) + begin;
    }
    return change / 2.0 * (-pow(2.0, -10.0 * (t - 1.0)) + 2.0) + begin;
}

fn sinusoidal_ease_in_out(begin: f32, change: f32, duration: f32, time: f32) -> f32 {
    return -change / 2.0 * (cos(PI * time / duration) - 1.0) + begin;
}

fn rand(co: vec2f) -> f32 {
    return fract(sin(dot(co.xy, vec2f(12.9898, 78.233))) * 43758.5453);
}

fn cross_fade(uv: vec2f, dissolve: f32) -> vec4f {
    return mix(get_from_color(uv), get_to_color(uv), dissolve);
}

fn transition(uv: vec2f) -> vec4f {
    let tex_coord = uv.xy / vec2f(1.0).xy;

    let center = vec2f(linear_ease(0.25, 0.5, 1.0, u.progress), 0.5);
    let dissolve = exponential_ease_in_out(0.0, 1.0, 1.0, u.progress);

    // Mirrored sinusoidal loop. 0->strength then strength->0.
    // The original shadows its `strength` uniform here, so the slot is read directly.
    let strength = sinusoidal_ease_in_out(0.0, u.p0.x, 0.5, u.progress);

    var color = vec4f(0.0);
    var total = 0.0;
    let to_center = center - tex_coord;

    // Randomize the lookup values to hide the fixed number of samples.
    let offset = rand(uv);

    for (var t = 0.0; t <= 40.0; t = t + 1.0) {
        let percent = (t + offset) / 40.0;
        let weight = 4.0 * (percent - percent * percent);
        color += cross_fade(tex_coord + to_center * percent * strength, dissolve) * weight;
        total += weight;
    }
    return color / total;
}
