// Ported from GL Transitions GlitchDisplace.glsl, author Matt DesLauriers, MIT

fn gd_random(co: vec2f) -> f32 {
    let a = 12.9898;
    let b = 78.233;
    let c = 43758.5453;
    let dt = dot(co.xy, vec2f(a, b));
    // GLSL mod(dt, 3.14)
    let sn = dt - 3.14 * floor(dt / 3.14);
    return fract(sin(sn) * c);
}

fn gd_voronoi(x: vec2f) -> f32 {
    let p = floor(x);
    let f = fract(x);
    var res = 8.0;
    for (var j = -1; j <= 1; j++) {
        for (var i = -1; i <= 1; i++) {
            let b = vec2f(f32(i), f32(j));
            let r = b - f + gd_random(p + b);
            let d = dot(r, r);
            res = min(res, d);
        }
    }
    return sqrt(res);
}

fn gd_displace(
    tex: vec4f,
    tex_coord: vec2f,
    dot_depth: f32,
    texture_depth: f32,
    strength: f32,
) -> vec2f {
    let b = gd_voronoi(.003 * tex_coord + 2.0);
    let g = gd_voronoi(0.2 * tex_coord);
    let r = gd_voronoi(tex_coord - 1.0);
    let dt = tex * 1.0;
    var dis = dt * dot_depth + 1.0 - tex * texture_depth;

    dis.x = dis.x - 1.0 + texture_depth * dot_depth;
    dis.y = dis.y - 1.0 + texture_depth * dot_depth;
    dis.x *= strength;
    dis.y *= strength;
    var res_uv = tex_coord;
    res_uv.x = res_uv.x + dis.x - 0.0;
    res_uv.y = res_uv.y + dis.y;
    return res_uv;
}

fn gd_ease1(t: f32) -> f32 {
    if (t == 0.0 || t == 1.0) {
        return t;
    }
    if (t < 0.5) {
        return 0.5 * pow(2.0, (20.0 * t) - 10.0);
    }
    return -0.5 * pow(2.0, 10.0 - (t * 20.0)) + 1.0;
}

fn gd_ease2(t: f32) -> f32 {
    if (t == 1.0) {
        return t;
    }
    return 1.0 - pow(2.0, -10.0 * t);
}

// smoothstep with reversed edges, which the original uses for the outgoing side. WGSL leaves the
// builtin undefined when edge0 >= edge1, so the GLSL/HLSL clamp form is spelled out here.
fn gd_smoothstep(edge0: f32, edge1: f32, x: f32) -> f32 {
    let t = clamp((x - edge0) / (edge1 - edge0), 0.0, 1.0);
    return t * t * (3.0 - 2.0 * t);
}

fn transition(uv: vec2f) -> vec4f {
    let p = uv.xy / vec2f(1.0).xy;
    let color1 = get_from_color(p);
    let color2 = get_to_color(p);
    let disp = gd_displace(color1, p, 0.33, 0.7, 1.0 - gd_ease1(u.progress));
    let disp2 = gd_displace(color2, p, 0.33, 0.5, gd_ease2(u.progress));
    let d_color1 = get_to_color(disp);
    let d_color2 = get_from_color(disp2);
    let val = gd_ease1(u.progress);
    let gray = vec3f(dot(min(d_color2, d_color1).rgb, vec3f(0.299, 0.587, 0.114)));
    let greyed = vec4f(gray * 2.0, d_color2.a);
    let c1 = mix(color1, greyed, smoothstep(0.0, 0.5, u.progress));
    let c2 = mix(color2, d_color1, gd_smoothstep(1.0, 0.5, u.progress));
    return mix(c1, c2, val);
}
