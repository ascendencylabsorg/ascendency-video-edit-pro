# Contract: `colour-grade` shader, version 1

Shared between the editing lane (TypeScript effect definition) and the render lane (Rust/WGSL). Both sides must
match this document; the golden vectors in `colour-grade-v1.golden.json` are the arbiter.

## Identity

- Effect type stored on a clip: `cinematic-look` (one per clip; its params reference a registered look as
  `"<look id>@<version>"` plus user adjustments, see `apps/web/src/colour/looks.ts`).
- Render pass shader ID: `colour-grade`. One pass per clip effect.

## Uniforms (names carried in `EffectPass.uniforms`)

| Name | Type | Components |
|---|---|---|
| `u_grade_a` | vec4 | exposure (stops), temperature (-1..1), tint (-1..1), contrast (-0.9..1) |
| `u_grade_b` | vec4 | saturation (-1..1), shoulder (0..1), strength (0..1), 0 |
| `u_shadow_tint` | vec4 | r, g, b multipliers (around 1.0), 0 |
| `u_highlight_tint` | vec4 | r, g, b multipliers (around 1.0), 0 |

All four are required for this shader ID; values must be finite. The Rust packer must validate names, counts and
finiteness per shader ID, keeping the existing Gaussian blur layout unchanged.

## Colour contract

The source texture holds straight-alpha, sRGB-encoded SDR colour (see the T2 audit). Per pixel:

1. Decode each channel from sRGB to linear (IEC 61966-2-1 piecewise curve).
2. Multiply by `2^exposure`.
3. White balance: gains `r = 1 + 0.25·temperature`, `b = 1 - 0.25·temperature`, `g = 1 - 0.18·tint`, each divided by
   the Rec.709 luminance of the gain vector (`0.2126 r + 0.7152 g + 0.0722 b`), so neutral grey keeps its luminance.
4. Contrast: `c ← 0.18 · (c / 0.18)^(1 + contrast)` for `c > 0`, else 0.
5. Split tone: `w = smoothstep(0, 1, sRGB_encode(luma(c)))`; multiply each channel by
   `shadow + (highlight - shadow) · w`.
6. Saturation: `c ← y + (c - y) · (1 + saturation)` with `y = luma(c)` (Rec.709 weights).
7. Shoulder: if `shoulder > 0`, `c ← c·(1 + shoulder) / (1 + shoulder·c)`.
8. Encode to sRGB after clamping to [0, 1]; then `out = in + (encoded - in) · strength` in the encoded domain.
9. Alpha is unchanged.

Neutral parameters (all zero, tints 1, strength 1) must be an exact identity within float precision.

## Acceptance

- A native Rust test evaluates the same arithmetic as the shader and matches every golden vector within 1e-5.
- The WGSL shader matches the golden vectors within 2/255 per channel when rendered through wgpu on a real backend
  (8-bit target quantisation is the expected difference).
- Preview and export use this single pass; a neutral look renders identically to no effect.
