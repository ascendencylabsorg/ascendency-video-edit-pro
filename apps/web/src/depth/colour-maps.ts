/**
 * Colour maps for a one-byte-per-pixel depth map.
 *
 * Each map turns one depth value (0 far to 255 near) into an RGB triple by
 * interpolating between a handful of fixed colour stops. Kept pure so the
 * mapping can be tested without a canvas or a model.
 */

export const DEPTH_MAPS = [
	{ id: "grey", label: "Grey" },
	{ id: "inverted", label: "Inverted" },
	{ id: "heat", label: "Heat" },
	{ id: "ocean", label: "Ocean" },
	{ id: "rainbow", label: "Rainbow" },
] as const;

export type DepthMapId = (typeof DEPTH_MAPS)[number]["id"];

export type DepthColour = [number, number, number];

interface ColourStop {
	at: number;
	colour: DepthColour;
}

const HEAT_STOPS: readonly ColourStop[] = [
	{ at: 0, colour: [0, 0, 0] },
	{ at: 85, colour: [255, 0, 0] },
	{ at: 170, colour: [255, 255, 0] },
	{ at: 255, colour: [255, 255, 255] },
];

const OCEAN_STOPS: readonly ColourStop[] = [
	{ at: 0, colour: [0, 0, 64] },
	{ at: 255, colour: [224, 255, 255] },
];

const RAINBOW_STOPS: readonly ColourStop[] = [
	{ at: 0, colour: [0, 0, 255] },
	{ at: 64, colour: [0, 255, 255] },
	{ at: 128, colour: [0, 255, 0] },
	{ at: 192, colour: [255, 255, 0] },
	{ at: 255, colour: [255, 0, 0] },
];

const MAP_STOPS: Record<
	Exclude<DepthMapId, "grey" | "inverted">,
	readonly ColourStop[]
> = {
	heat: HEAT_STOPS,
	ocean: OCEAN_STOPS,
	rainbow: RAINBOW_STOPS,
};

/** Clamps a depth value into 0-255 and drops any fraction. */
function clampDepth({ value }: { value: number }): number {
	return Math.min(255, Math.max(0, Math.round(value)));
}

/** Straight lines between the stops, clamped at both ends. */
function interpolateStops({
	stops,
	value,
}: {
	stops: readonly ColourStop[];
	value: number;
}): DepthColour {
	let index = 0;
	while (index < stops.length - 2 && value > stops[index + 1].at) {
		index += 1;
	}

	const from = stops[index];
	const to = stops[index + 1] ?? from;
	const span = to.at - from.at;
	const fraction = span > 0 ? (value - from.at) / span : 0;

	return [
		Math.round(from.colour[0] + (to.colour[0] - from.colour[0]) * fraction),
		Math.round(from.colour[1] + (to.colour[1] - from.colour[1]) * fraction),
		Math.round(from.colour[2] + (to.colour[2] - from.colour[2]) * fraction),
	];
}

/** One depth value, 0 far to 255 near, as an RGB triple for the chosen map. */
export function depthColour({
	value,
	map,
}: {
	value: number;
	map: DepthMapId;
}): DepthColour {
	const depth = clampDepth({ value });

	if (map === "grey") return [depth, depth, depth];
	if (map === "inverted") {
		const inverted = 255 - depth;
		return [inverted, inverted, inverted];
	}

	return interpolateStops({ stops: MAP_STOPS[map], value: depth });
}

/** Expands one depth byte per pixel into RGBA pixels, fully opaque. */
export function depthToRgba({
	values,
	width,
	height,
	map,
}: {
	values: Uint8Array;
	width: number;
	height: number;
	map: DepthMapId;
}): Uint8ClampedArray<ArrayBuffer> {
	const rgba = new Uint8ClampedArray(width * height * 4);

	for (let pixel = 0; pixel < width * height; pixel += 1) {
		const [red, green, blue] = depthColour({ value: values[pixel], map });
		rgba[pixel * 4] = red;
		rgba[pixel * 4 + 1] = green;
		rgba[pixel * 4 + 2] = blue;
		rgba[pixel * 4 + 3] = 255;
	}

	return rgba;
}
