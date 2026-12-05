const CURVE_LIMIT = 100;

export interface GlyphPlacement {
	x: number;
	y: number;
	angle: number;
}

/**
 * Lay glyph centres out along a circular arc whose total length equals the line
 * width. Positive curve arches (ends drop), negative bends into a bowl; ±100 is
 * a half circle. Canvas y points down, so an arch has positive y at the ends.
 */
export function curvedGlyphPlacements({
	widths,
	curve,
}: {
	widths: number[];
	curve: number;
}): GlyphPlacement[] {
	const totalWidth = widths.reduce((sum, width) => sum + width, 0);
	const clamped = Math.min(CURVE_LIMIT, Math.max(-CURVE_LIMIT, curve));
	const theta = (Math.abs(clamped) / CURVE_LIMIT) * Math.PI;
	const radius = totalWidth / theta;
	const sign = clamped > 0 ? 1 : -1;

	let consumed = 0;
	return widths.map((width) => {
		const arcLength = consumed + width / 2 - totalWidth / 2;
		consumed += width;
		if (clamped === 0 || totalWidth === 0) {
			return { x: arcLength, y: 0, angle: 0 };
		}
		const phi = arcLength / radius;
		return {
			x: radius * Math.sin(phi),
			y: sign * radius * (1 - Math.cos(phi)),
			angle: sign * phi,
		};
	});
}
