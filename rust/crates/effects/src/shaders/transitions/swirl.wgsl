// Ported from GL Transitions Swirl.glsl, author Sergey Kosarevsky, MIT
// ( http://www.linderdaum.com )
// ported by gre from https://gist.github.com/corporateshark/cacfedb8cca0f5ce3f7c

const PI: f32 = 3.141592653589793;
const TAU: f32 = 6.283185307179586;
const ZOOM: f32 = 0.12;
// Spread of the motion blur, as a fraction of the swirl's speed.
const BLUR: f32 = 0.05;
const TAPS: i32 = 12;

// Fold the coordinates back into the frame, so the image stays filled without smearing its border.
fn mirrored(v: vec2f) -> vec2f {
    // GLSL mod(v, 2.0) = v - 2.0 * floor(v / 2.0).
    let m = v - 2.0 * floor(v / 2.0);
    return mix(m, 2.0 - m, step(vec2f(1.0), m));
}

fn transition(uv: vec2f) -> vec4f {
    let strength = u.p0.x;
    let radius = u.p0.y;
    let center = u.p0.zw;
    // The swirl eases in and out, and is exactly 0 at both ends.
    let s = sin(PI * u.progress);
    let amount = s * s;
    // Its speed, used for the motion blur, also 0 at both ends.
    let speed = PI * sin(TAU * u.progress);
    let reveal = smoothstep(0.3, 0.7, u.progress);

    let aspect = vec2f(u.ratio, 1.0);
    var d = (uv - center) * aspect;
    let x = clamp(length(d) / max(radius, 1e-3), 0.0, 1.0);
    let falloff = (1.0 - x) * (1.0 - x);
    let twist = strength * TAU * falloff;
    let angle = twist * amount;
    // Capped so the blur taps never spread apart into visible streaks.
    let spread = clamp(twist * speed * BLUR, -1.2, 1.2);
    d *= 1.0 - ZOOM * amount * falloff;

    var col = vec4f(0.0);
    var total = 0.0;
    for (var i = 0; i < TAPS; i++) {
        let k = f32(i) / f32(TAPS - 1) - 0.5;
        let w = 1.0 - abs(k);
        let a = angle + spread * k;
        let c = cos(a);
        let sn = sin(a);
        let q = mirrored(center + vec2f(c * d.x - sn * d.y, sn * d.x + c * d.y) / aspect);
        col += mix(get_from_color(q), get_to_color(q), reveal) * w;
        total += w;
    }
    return col / total;
}
