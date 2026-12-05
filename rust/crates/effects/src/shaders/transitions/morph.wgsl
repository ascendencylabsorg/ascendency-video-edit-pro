// Ported from GL Transitions Morph.glsl, author paniq, MIT

fn transition(p: vec2f) -> vec4f {
    let strength = u.p0.x;
    let ca = get_from_color(p);
    let cb = get_to_color(p);

    let oa = (((ca.rg + ca.b) * 0.5) * 2.0 - 1.0);
    let ob = (((cb.rg + cb.b) * 0.5) * 2.0 - 1.0);
    let oc = mix(oa, ob, 0.5) * strength;

    let w0 = u.progress;
    let w1 = 1.0 - w0;
    return mix(
        get_from_color(p + oc * w0),
        get_to_color(p - oc * w1),
        u.progress,
    );
}
