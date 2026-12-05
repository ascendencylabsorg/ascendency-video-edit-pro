// Author: Hewlett-Packard
// License: BSD 3 Clause
// Description: The outgoing image curls away like a page, revealing the incoming one
// Tags: page, curl, 3d
// http://rectalogic.github.io/webvfx/examples_2transition-shader-pagecurl_8html-example.html

// Ported from GL Transitions InvertedPageCurl.glsl, author Hewlett-Packard, BSD 3 Clause

/*
Copyright (c) 2010 Hewlett-Packard Development Company, L.P. All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are
met:

   * Redistributions of source code must retain the above copyright
     notice, this list of conditions and the following disclaimer.
   * Redistributions in binary form must reproduce the above
     copyright notice, this list of conditions and the following disclaimer
     in the documentation and/or other materials provided with the
     distribution.
   * Neither the name of Hewlett-Packard nor the names of its
     contributors may be used to endorse or promote products derived from
     this software without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS
"AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT
LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR
A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT
OWNER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL,
SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT
LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE,
DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY
THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
(INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
in vec2 texCoord;
*/

const CURL_MIN_AMOUNT: f32 = -0.4;
const CURL_MAX_AMOUNT: f32 = 1.5;

const CURL_PI: f32 = 3.141592653589793;

const CURL_SCALE: f32 = 512.0;
const CURL_SHARPNESS: f32 = 3.0;

const CURL_CYLINDER_RADIUS: f32 = 1.0 / CURL_PI / 2.0;

fn curl_hit_point(hit_angle: f32, yc: f32, point: vec3f, rrotation: mat3x3f) -> vec3f {
    let hit_point = hit_angle / (2.0 * CURL_PI);
    return rrotation * vec3f(point.x, hit_point, point.z);
}

fn curl_anti_alias(color1: vec4f, color2: vec4f, distanc: f32) -> vec4f {
    let scaled = distanc * CURL_SCALE;
    if (scaled < 0.0) {
        return color2;
    }
    if (scaled > 2.0) {
        return color1;
    }
    let dd = pow(1.0 - scaled / 2.0, CURL_SHARPNESS);
    return ((color2 - color1) * dd) + color1;
}

fn curl_distance_to_edge(point: vec3f) -> f32 {
    var dx = abs(select(point.x, 1.0 - point.x, point.x > 0.5));
    var dy = abs(select(point.y, 1.0 - point.y, point.y > 0.5));
    if (point.x < 0.0) {
        dx = -point.x;
    }
    if (point.x > 1.0) {
        dx = point.x - 1.0;
    }
    if (point.y < 0.0) {
        dy = -point.y;
    }
    if (point.y > 1.0) {
        dy = point.y - 1.0;
    }
    if ((point.x < 0.0 || point.x > 1.0) && (point.y < 0.0 || point.y > 1.0)) {
        return sqrt(dx * dx + dy * dy);
    }
    return min(dx, dy);
}

fn curl_see_through(
    yc: f32,
    p: vec2f,
    rotation: mat3x3f,
    rrotation: mat3x3f,
    cylinder_angle: f32,
) -> vec4f {
    let hit_angle = CURL_PI - (acos(clamp(yc / CURL_CYLINDER_RADIUS, -1.0, 1.0)) - cylinder_angle);
    let point = curl_hit_point(hit_angle, yc, rotation * vec3f(p.x, p.y, 1.0), rrotation);
    if (yc <= 0.0 && (point.x < 0.0 || point.y < 0.0 || point.x > 1.0 || point.y > 1.0)) {
        return get_to_color(p);
    }

    if (yc > 0.0) {
        return get_from_color(p);
    }

    let color = get_from_color(point.xy);
    let tcolor = vec4f(0.0);

    return curl_anti_alias(color, tcolor, curl_distance_to_edge(point));
}

fn curl_see_through_with_shadow(
    yc: f32,
    p: vec2f,
    point: vec3f,
    rotation: mat3x3f,
    rrotation: mat3x3f,
    amount: f32,
    cylinder_angle: f32,
) -> vec4f {
    var shadow = curl_distance_to_edge(point) * 30.0;
    shadow = (1.0 - shadow) / 3.0;

    if (shadow < 0.0) {
        shadow = 0.0;
    } else {
        shadow *= amount;
    }

    let shadow_color = curl_see_through(yc, p, rotation, rrotation, cylinder_angle);
    return vec4f(
        shadow_color.r - shadow,
        shadow_color.g - shadow,
        shadow_color.b - shadow,
        shadow_color.a,
    );
}

fn curl_backside(yc: f32, point: vec3f) -> vec4f {
    let color = get_from_color(point.xy);
    var gray = (color.r + color.b + color.g) / 15.0;
    gray += (8.0 / 10.0) * (pow(max(0.0, 1.0 - abs(yc / CURL_CYLINDER_RADIUS)), 2.0 / 10.0) / 2.0 + (5.0 / 10.0));
    return vec4f(gray, gray, gray, color.a);
}

fn curl_behind_surface(
    p: vec2f,
    yc_in: f32,
    point_in: vec3f,
    rrotation: mat3x3f,
    amount: f32,
    cylinder_angle: f32,
) -> vec4f {
    let safe_amount = select(min(amount, -1e-4), max(amount, 1e-4), amount >= 0.0);
    var shado = (1.0 - ((-CURL_CYLINDER_RADIUS - yc_in) / safe_amount * 7.0)) / 6.0;
    shado *= 1.0 - abs(point_in.x - 0.5);

    let yc = -CURL_CYLINDER_RADIUS - CURL_CYLINDER_RADIUS - yc_in;

    let hit_angle = (acos(clamp(yc / CURL_CYLINDER_RADIUS, -1.0, 1.0)) + cylinder_angle) - CURL_PI;
    let point = curl_hit_point(hit_angle, yc, point_in, rrotation);

    if (yc < 0.0
        && point.x >= 0.0
        && point.y >= 0.0
        && point.x <= 1.0
        && point.y <= 1.0
        && (hit_angle < CURL_PI || amount > 0.5))
    {
        let dx = point.x - 0.5;
        let dy = point.y - 0.5;
        shado = 1.0 - (sqrt(dx * dx + dy * dy) / (71.0 / 100.0));
        let nyc = -yc / CURL_CYLINDER_RADIUS;
        shado *= nyc * nyc * nyc;
        shado *= 0.5;
    } else {
        shado = 0.0;
    }
    let to = get_to_color(p);
    return vec4f(to.rgb - vec3f(shado), to.a);
}

fn transition(p: vec2f) -> vec4f {
    let amount = u.progress * (CURL_MAX_AMOUNT - CURL_MIN_AMOUNT) + CURL_MIN_AMOUNT;
    let cylinder_center = amount;
    let cylinder_angle = 2.0 * CURL_PI * amount;

    let angle = 100.0 * CURL_PI / 180.0;
    let c = cos(-angle);
    let s = sin(-angle);

    let rotation = mat3x3f(
        vec3f(c, s, 0.0),
        vec3f(-s, c, 0.0),
        vec3f(-0.801, 0.8900, 1.0),
    );
    let c2 = cos(angle);
    let s2 = sin(angle);

    let rrotation = mat3x3f(
        vec3f(c2, s2, 0.0),
        vec3f(-s2, c2, 0.0),
        vec3f(0.98500, 0.985, 1.0),
    );

    let point = rotation * vec3f(p.x, p.y, 1.0);

    let yc = point.y - cylinder_center;

    if (yc < -CURL_CYLINDER_RADIUS) {
        return curl_behind_surface(p, yc, point, rrotation, amount, cylinder_angle);
    }

    if (yc > CURL_CYLINDER_RADIUS) {
        return get_from_color(p);
    }

    let hit_angle = (acos(clamp(yc / CURL_CYLINDER_RADIUS, -1.0, 1.0)) + cylinder_angle) - CURL_PI;

    let hit_angle_mod = hit_angle - (2.0 * CURL_PI) * floor(hit_angle / (2.0 * CURL_PI));
    if ((hit_angle_mod > CURL_PI && amount < 0.5) || (hit_angle_mod > CURL_PI / 2.0 && amount < 0.0)) {
        return curl_see_through(yc, p, rotation, rrotation, cylinder_angle);
    }

    let point2 = curl_hit_point(hit_angle, yc, point, rrotation);

    if (point2.x < 0.0 || point2.y < 0.0 || point2.x > 1.0 || point2.y > 1.0) {
        return curl_see_through_with_shadow(yc, p, point2, rotation, rrotation, amount, cylinder_angle);
    }

    var color = curl_backside(yc, point2);

    var other_color: vec4f;
    if (yc < 0.0) {
        let dx2 = point2.x - 0.5;
        let dy2 = point2.y - 0.5;
        var shado = 1.0 - (sqrt(dx2 * dx2 + dy2 * dy2) / 0.71);
        let nyc2 = -yc / CURL_CYLINDER_RADIUS;
        shado *= nyc2 * nyc2 * nyc2;
        shado *= 0.5;
        let to = get_to_color(p);
        other_color = vec4f(0.0, 0.0, 0.0, shado * to.a);
    } else {
        other_color = get_from_color(p);
    }

    color = curl_anti_alias(color, other_color, CURL_CYLINDER_RADIUS - abs(yc));

    let cl = curl_see_through_with_shadow(yc, p, point2, rotation, rrotation, amount, cylinder_angle);
    let dist = curl_distance_to_edge(point2);

    return curl_anti_alias(color, cl, dist);
}
