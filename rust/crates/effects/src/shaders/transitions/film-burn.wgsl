// Ported from GL Transitions FilmBurn.glsl, author Anastasia Dunbar, MIT

const FB_PI: f32 = 3.14159265358979323;

fn fb_sigmoid(x: f32, a: f32) -> f32 {
    var b = pow(x * 2.0, a) / 2.0;
    if (x > 0.5) {
        b = 1.0 - pow(2.0 - (x * 2.0), a) / 2.0;
    }
    return b;
}

fn fb_rand1(co: f32, seed: f32) -> f32 {
    return fract(sin((co * 24.9898) + seed) * 43758.5453);
}

fn fb_rand2(co: vec2f) -> f32 {
    return fract(sin(dot(co.xy, vec2f(12.9898, 78.233))) * 43758.5453);
}

fn fb_apow(a: f32, b: f32) -> f32 {
    return pow(abs(a), b) * sign(b);
}

fn fb_pow3(a: vec3f, b: vec3f) -> vec3f {
    return vec3f(fb_apow(a.r, b.r), fb_apow(a.g, b.g), fb_apow(a.b, b.b));
}

fn fb_ease(x: f32) -> f32 {
    return select(2.0 * x * x, 1.0 - 2.0 * (1.0 - x) * (1.0 - x), x > 0.5);
}

fn fb_random(co: vec2f, k: f32, seed: f32) -> f32 {
    return fract(sin(dot(co + vec2f(10.0), vec2f(12.9898 + (k * 0.5), 78.233 + seed))) * 43758.5453);
}

fn fb_corners(co: vec2f, k: f32, seed: f32) -> vec4f {
    let c = floor(co);
    return vec4f(
        fb_random(c, k, seed),
        fb_random(c + vec2f(1.0, 0.0), k, seed),
        fb_random(c + vec2f(0.0, 1.0), k, seed),
        fb_random(c + vec2f(1.0, 1.0), k, seed),
    );
}

fn fb_bilinear(v: vec4f, co: vec2f) -> f32 {
    let x = fb_ease(fract(co.x));
    return mix(mix(v.x, v.y, x), mix(v.z, v.w, x), fb_ease(fract(co.y)));
}

fn fb_smooth_random(co: vec2f, shft: f32, seed: f32) -> f32 {
    let lower = fb_corners(co, floor(shft), seed);
    let upper = fb_corners(co, floor(shft + 1.0), seed);
    return fb_bilinear(mix(lower, upper, fb_ease(fract(shft))), co);
}

fn fb_clamps(x: f32) -> f32 {
    return clamp(x, 0.0, 1.0);
}

fn transition(p_in: vec2f) -> vec4f {
    let seed = u.p0.x;
    var p = p_in;
    var f = vec3f(0.0);
    for (var i = 0.0; i < 13.0; i += 1.0) {
        f += vec3f(
            sin(((p.x * fb_rand1(i, seed) * 6.0) + (u.progress * 8.0)) + fb_rand1(i + 1.43, seed))
                * sin(((p.y * fb_rand1(i + 4.4, seed) * 6.0) + (u.progress * 6.0)) + fb_rand1(i + 2.4, seed)),
        );
        let x = p.x
            - fb_bilinear(
                fb_corners(vec2f(u.progress * 1.3), i + 1.0, seed),
                vec2f(u.progress * 1.3),
            );
        let sharp = mix(20.0, 70.0, fb_rand1(i, seed));
        if (abs(x) * sharp < 1.0) {
            f += vec3f(
                1.0
                    - fb_clamps(
                        length(vec2f(
                            x,
                            p.y - fb_smooth_random(vec2f(u.progress * 0.5), i + 6.25, seed),
                        )) * sharp,
                    ),
            );
        }
    }
    f += vec3f(4.0);
    f /= 11.0;
    f = fb_pow3(f * vec3f(1.0, 0.7, 0.6), vec3f(1.0, 2.0 - sin(u.progress * FB_PI), 1.3));
    f *= sin(u.progress * FB_PI);

    p -= vec2f(0.5);
    p *= 1.0
        + (fb_smooth_random(vec2f(u.progress * 5.0), 6.3, seed) * sin(u.progress * FB_PI) * 0.05);
    p += vec2f(0.5);

    let bluramount = sin(u.progress * FB_PI) * 0.03;
    let repeats = 50.0;
    let turned = fb_sigmoid(u.progress, 10.0);
    var blurred_image = vec4f(0.0);
    var dir = vec2f(1.0, 0.0);
    // from one tap to the next, degrees(360./repeats)
    let turn = vec2f(cos(412.5296125), sin(412.5296125));
    for (var i = 0.0; i < repeats; i += 1.0) {
        let q = dir * (fb_rand2(vec2f(i, p.x + p.y)) + bluramount);
        let uv2 = p + (q * bluramount);
        blurred_image += mix(get_from_color(uv2), get_to_color(uv2), turned);
        dir = vec2f(dir.x * turn.x - dir.y * turn.y, dir.x * turn.y + dir.y * turn.x);
    }
    blurred_image /= repeats;

    return blurred_image + vec4f(f, 0.0);
}
