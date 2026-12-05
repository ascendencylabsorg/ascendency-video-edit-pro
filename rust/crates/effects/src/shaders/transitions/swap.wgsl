// Ported from GL Transitions Swap.glsl, author gre, MIT

// Where no image is drawn: transparent.
const BLACK: vec4f = vec4f(0.0);
const BOUND_MIN: vec2f = vec2f(0.0, 0.0);
const BOUND_MAX: vec2f = vec2f(1.0, 1.0);

fn in_bounds(p: vec2f) -> bool {
    return all(BOUND_MIN < p) && all(p < BOUND_MAX);
}

fn project(p: vec2f) -> vec2f {
    return p * vec2f(1.0, -1.2) + vec2f(0.0, -0.02);
}

// The original also passes the screen point p, which it never reads.
fn bg_color(pfr_in: vec2f, pto_in: vec2f) -> vec4f {
    let reflection = u.p0.x;
    var c = BLACK;
    let pfr = project(pfr_in);
    if (in_bounds(pfr)) {
        c += mix(BLACK, get_from_color(pfr), reflection * mix(1.0, 0.0, pfr.y));
    }
    let pto = project(pto_in);
    if (in_bounds(pto)) {
        c += mix(BLACK, get_to_color(pto), reflection * mix(1.0, 0.0, pto.y));
    }
    return c;
}

fn transition(p: vec2f) -> vec4f {
    let reflection = u.p0.x;
    let perspective = u.p0.y;
    let depth = u.p0.z;

    var size = mix(1.0, depth, u.progress);
    var persp = perspective * u.progress;
    let pfr = (p + vec2f(-0.0, -0.5))
        * vec2f(
            size / (1.0 - perspective * u.progress),
            size / (1.0 - size * persp * p.x),
        )
        + vec2f(0.0, 0.5);

    size = mix(1.0, depth, 1.0 - u.progress);
    persp = perspective * (1.0 - u.progress);
    let pto = (p + vec2f(-1.0, -0.5))
        * vec2f(
            size / (1.0 - perspective * (1.0 - u.progress)),
            size / (1.0 - size * persp * (0.5 - p.x)),
        )
        + vec2f(1.0, 0.5);

    if (u.progress < 0.5) {
        if (in_bounds(pfr)) {
            return get_from_color(pfr);
        }
        if (in_bounds(pto)) {
            return get_to_color(pto);
        }
    }
    if (in_bounds(pto)) {
        return get_to_color(pto);
    }
    if (in_bounds(pfr)) {
        return get_from_color(pfr);
    }
    return bg_color(pfr, pto);
}
