// Ported from GL Transitions Shockwave.glsl, author Gilad Levi, github @Giladx, MIT

fn sw_hash(p: vec2f) -> f32 {
    return fract(sin(dot(p, vec2f(127.1, 311.7))) * 43758.5453123);
}

fn transition(uv: vec2f) -> vec4f {
    let tile_size = u.p0.x;
    let scatter = u.p0.y;
    let diagonal = u.p0.z;
    let prism = u.p0.w;
    let glow = u.p1.x;

    let size = max(tile_size, 0.008);
    let grid = max(vec2f(1.0), floor(vec2f(u.ratio, 1.0) / size));
    let cell = floor(uv * grid);
    let cell_uv = fract(uv * grid);
    let center_uv = (cell + 0.5) / grid;

    let sweep = mix(
        center_uv.x,
        0.64 * center_uv.x + 0.36 * (1.0 - center_uv.y),
        clamp(diagonal, 0.0, 1.0),
    );

    let noise = sw_hash(cell);
    let start = 0.62 * sweep + 0.07 * noise;
    let t = clamp((u.progress - start) / 0.29, 0.0, 1.0);
    let movement = t * clamp(scatter, 0.0, 1.5);

    let wobble = sw_hash(cell + vec2f(19.3, 7.7)) * 2.0 - 1.0;
    let drift = vec2f(0.65 * wobble, -0.95) * movement;
    let moving_cell_uv = cell_uv - drift;

    let inside = step(0.012, moving_cell_uv.x)
        * step(moving_cell_uv.x, 0.988)
        * step(0.012, moving_cell_uv.y)
        * step(moving_cell_uv.y, 0.988);

    let tile_shape = mix(1.0, inside, smoothstep(0.0, 0.13, t));
    let old_visibility = 1.0 - smoothstep(0.48, 0.87, t);
    let old_mask = tile_shape * old_visibility;

    let old_uv = clamp(uv - drift / grid, vec2f(0.0), vec2f(1.0));
    var old_color = get_from_color(old_uv);

    let flare = sin(3.14159265 * t);
    let shift = vec2f(0.006, -0.002) * prism * flare;
    let offset_color = get_from_color(clamp(old_uv + shift, vec2f(0.0), vec2f(1.0)));
    old_color.r = offset_color.r;

    var result = mix(get_to_color(uv), old_color, old_mask);

    let edge_distance = min(
        min(moving_cell_uv.x, 1.0 - moving_cell_uv.x),
        min(moving_cell_uv.y, 1.0 - moving_cell_uv.y),
    );

    let edge = (1.0 - smoothstep(0.0, 0.10, edge_distance)) * inside;

    let cyan = vec3f(0.12, 0.95, 1.0);
    let pink = vec3f(1.0, 0.20, 0.65);

    let rim_color = mix(cyan, pink, sw_hash(cell + vec2f(5.4, 28.6)));

    // WGSL has no swizzle assignment, so the clamped rgb is written back as a whole vector
    let rim = rim_color * edge * flare * glow * old_mask * 0.60;
    result = vec4f(clamp(result.rgb + rim, vec3f(0.0), vec3f(1.0)), result.a);

    return result;
}
