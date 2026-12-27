'use strict';

// This effect is the host connection's only layer. Until it owns the map,
// zero feather leaves every destination channel unchanged.
// Multiply destination RGBA by the calibrated KOMBI4 aperture, before widgets.
// An effect cannot sample another client's video, so use a fixed day/night
// contour instead of the former per-pixel luminance boost.
const shader = `#version 100
precision highp float;
varying vec2 v_uv;
uniform float u_feather;

float smoothMax(float a, float b) {
    float h = clamp(0.5 + 0.5 * (a - b) / 0.45, 0.0, 1.0);
    return mix(b, a, h) + 0.45 * h * (1.0 - h);
}

void main() {
    if (u_feather <= 0.0) {
        gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);
        return;
    }
    float ax = abs(v_uv.x - 0.5) * 1632.0;
    float wy = v_uv.y * 720.0;
    float f = clamp(u_feather, 28.0, 160.0);
    float halfW;
    float invSec;
    if (wy <= 360.0) {
        float u = clamp((360.0 - wy) / 237.0, 0.0, 1.4);
        halfW = 808.0 + u * (-42.11 + u * (-230.84 + u * (172.68 - 157.64 * u)));
        invSec = clamp(0.9935 + u * (-0.4654 - 0.1617 * u), 0.25, 1.0);
    } else {
        float v = clamp((wy - 360.0) / 239.0, 0.0, 1.4);
        halfW = 808.0 + v * (-30.44 + v * (-144.06 + 18.44 * v));
        invSec = clamp(1.0045 + v * (-0.3488 + 0.0061 * v), 0.60, 1.0);
    }
    float t = min(ax / 560.0, 1.4);
    float side = (ax - halfW) * invSec / f;
    float top = (86.0 + 26.0 * t * t - wy) / clamp(f * 0.85, 24.0, 92.0);
    float bottom = (wy - 606.0 + 8.0 * min(t * t, 1.0)) / clamp(f * 0.85, 28.0, 64.0);
    float distanceToEdge = smoothMax(smoothMax(side, top), bottom);
    gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0 - smoothstep(-1.0, 0.0, distanceToEdge));
}`;

const rect = { x: 144, y: 0, w: 1632, h: 720 };
const host = Object.assign({ target: 'map', layout: 'id7_cockpit_plus/fullview' }, rect);
const effect = Object.assign({
    target: 'panel', klass: 'overlay', z: -1000, fs: shader,
    blend_src: 'zero', blend_dst: 'src_alpha',
    blend_src_alpha: 'zero', blend_dst_alpha: 'src_alpha',
}, rect);

module.exports = { host, effect };
