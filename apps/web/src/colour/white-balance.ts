import { colourAdjustEffectDefinition } from "@/effects/definitions/colour-adjust";

/**
 * CPU port of the colour-adjust effect's Temperature slider, so the Colour adjust eyedropper can work out
 * which slider value would neutralise a sampled pixel.
 *
 * The whole chain, in the order the effect applies it:
 *  1. apps/web/src/effects/definitions/colour-adjust.ts declares the slider as -50..50, and its `sliderValue`
 *     clamps to that range then divides by 50, so the shader uniform lands in -1..1.
 *  2. rust/crates/effects/src/shaders/colour_adjust.wgsl lines 44-45 push red up and blue down by 0.08 per
 *     unit of that uniform: `c.r + 0.08 * temperature`, `c.b - 0.08 * temperature`.
 *
 * Colours here are encoded sRGB (0..1), matching the shader's input, and nothing is clamped afterwards because
 * the shader clamps only once at the very end (line 54), after saturation and hue.
 */

/** Encoded sRGB components, 0..1 unless a caller hands in 8-bit values where noted. */
export interface RgbColour {
	r: number;
	g: number;
	b: number;
}

/**
 * The effect definition is the source of truth for the slider range, so the port cannot drift from the effect
 * if the sliders are retuned. The fallback mirrors `slider` in colour-adjust.ts.
 */
const temperatureParam = colourAdjustEffectDefinition.params.find(
	({ key }) => key === "temperature",
);

/** Narrowed to a numeric slider, which is what the effect declares for Temperature. */
const temperatureSlider =
	temperatureParam?.type === "number" ? temperatureParam : undefined;

/** Temperature slider bounds as the effect declares them: -50..50. */
const SLIDER_MIN = temperatureSlider?.min ?? -50;
const SLIDER_MAX = temperatureSlider?.max ?? 50;

/**
 * Divisor that turns a slider value into the -1..1 shader uniform (colour-adjust.ts `sliderValue`, which
 * divides by the slider's half-span).
 */
const SLIDER_SCALE = SLIDER_MAX;

/** The widest slider value the effect can hold; the eyedropper only ever reports inside this range. */
export const TEMPERATURE_LIMIT = SLIDER_MAX;

/** Red gain per unit of temperature; blue loses the same amount (colour_adjust.wgsl:44-45). */
const TEMPERATURE_GAIN = 0.08;

/** Tolerance used when two slider values tie on how neutral they leave the pixel. */
const SCORE_EPSILON = 1e-12;

function clampTemperature({ temperature }: { temperature: number }): number {
	const finite = Number.isFinite(temperature) ? temperature : 0;
	return Math.min(SLIDER_MAX, Math.max(SLIDER_MIN, finite));
}

/**
 * True when the triple reads as 8-bit channels: whole numbers, none negative, none above 255. An encoded
 * triple that happens to be whole (say 1, 0, 0) is treated as 8-bit, because the eyedropper's only source is
 * an 8-bit hex sample.
 */
function isEightBit({ rgb }: { rgb: RgbColour }): boolean {
	return [rgb.r, rgb.g, rgb.b].every(
		(channel) => Number.isInteger(channel) && channel >= 0 && channel <= 255,
	);
}

/** Scales 8-bit channels down to 0..1; encoded input passes through untouched. */
function toEncoded({ rgb }: { rgb: RgbColour }): RgbColour {
	if (!isEightBit({ rgb })) return { r: rgb.r, g: rgb.g, b: rgb.b };
	return { r: rgb.r / 255, g: rgb.g / 255, b: rgb.b / 255 };
}

/**
 * Applies the shader's temperature step to one encoded sRGB pixel. `temperature` is the slider value
 * (-50..50), the same number the Colour adjust panel shows.
 */
export function applyTemperature({
	rgb,
	temperature,
}: {
	rgb: RgbColour;
	temperature: number;
}): RgbColour {
	const uniform = clampTemperature({ temperature }) / SLIDER_SCALE;
	// Mirrors colour_adjust.wgsl:44-45, in the shader's order: red first, then blue.
	return {
		r: rgb.r + TEMPERATURE_GAIN * uniform,
		g: rgb.g,
		b: rgb.b - TEMPERATURE_GAIN * uniform,
	};
}

/**
 * The slider value that leaves the pixel as close to neutral as temperature alone can make it: the integer in
 * -100..100 minimising |r - b| after `applyTemperature`. Ties resolve to the value nearest zero, so an
 * uncorrectable sample reports the gentlest slider setting rather than an extreme. Accepts 8-bit (0..255) or
 * encoded (0..1) input.
 */
export function neutralTemperature({ rgb }: { rgb: RgbColour }): number {
	const encoded = toEncoded({ rgb });
	const scoreAt = ({ temperature }: { temperature: number }): number => {
		const shifted = applyTemperature({ rgb: encoded, temperature });
		return Math.abs(shifted.r - shifted.b);
	};

	let best = 0;
	let bestScore = scoreAt({ temperature: 0 });
	// Values beyond the slider's own range clamp back onto it, so the optimum is always inside it.
	for (
		let temperature = -TEMPERATURE_LIMIT;
		temperature <= TEMPERATURE_LIMIT;
		temperature += 1
	) {
		const score = scoreAt({ temperature });
		const isCloser = score < bestScore - SCORE_EPSILON;
		const isTiedAndCalmer =
			Math.abs(score - bestScore) <= SCORE_EPSILON &&
			Math.abs(temperature) < Math.abs(best);
		if (isCloser || isTiedAndCalmer) {
			best = temperature;
			bestScore = score;
		}
	}
	return best;
}

/** Parses "#RRGGBB" into 8-bit channels, or null when the string is not exactly that. */
export function parseHexColour({ hex }: { hex: string }): RgbColour | null {
	const match = /^#([0-9a-f]{6})$/i.exec(hex.trim());
	if (!match) return null;
	const value = match[1];
	return {
		r: parseInt(value.slice(0, 2), 16),
		g: parseInt(value.slice(2, 4), 16),
		b: parseInt(value.slice(4, 6), 16),
	};
}
