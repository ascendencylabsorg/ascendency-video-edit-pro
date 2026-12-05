import { describe, expect, test } from "bun:test";
import { Canvas } from "@napi-rs/canvas";
import { readTextAppearance } from "../appearance";
import { curvedGlyphPlacements } from "../curve";
import { drawMeasuredTextLayout, measureTextLayout } from "../primitives";

const widths = [10, 10, 10];

describe("curved glyph placements", () => {
	test("a zero curve keeps glyphs on a straight baseline", () => {
		const placements = curvedGlyphPlacements({ widths, curve: 0 });
		expect(placements.map((placement) => placement.x)).toEqual([-10, 0, 10]);
		for (const placement of placements) {
			expect(placement.y).toBe(0);
			expect(placement.angle).toBe(0);
		}
	});

	test("curve 100 arches the line with a half circle at the ends", () => {
		const placements = curvedGlyphPlacements({ widths, curve: 100 });
		const [first, middle, last] = placements;
		expect(middle).toEqual({ x: 0, y: 0, angle: 0 });
		expect(first.y).toBeGreaterThan(0);
		expect(first.y).toBeCloseTo(last.y);
		expect(first.angle).toBeCloseTo(-last.angle);
		expect(first.x).toBeCloseTo(-last.x);
		expect(first.x).toBeLessThan(0);
		expect(last.x).toBeGreaterThan(0);
	});

	test("curve -100 mirrors the arch into a bowl", () => {
		const arched = curvedGlyphPlacements({ widths, curve: 100 });
		const bowed = curvedGlyphPlacements({ widths, curve: -100 });
		const [first, , last] = bowed;
		expect(first.y).toBeLessThan(0);
		expect(last.y).toBeLessThan(0);
		expect(first.y).toBeCloseTo(-arched[0].y);
		expect(first.angle).toBeCloseTo(-arched[0].angle);
		expect(last.angle).toBeCloseTo(-arched[2].angle);
	});

	test("out-of-range curves are clamped and empty lines have no glyphs", () => {
		expect(curvedGlyphPlacements({ widths, curve: 150 })).toEqual(
			curvedGlyphPlacements({ widths, curve: 100 }),
		);
		expect(curvedGlyphPlacements({ widths: [], curve: 50 })).toEqual([]);
	});
});

describe("text curve appearance", () => {
	test("defaults to a straight line and clamps to the slider range", () => {
		expect(readTextAppearance({ params: {} }).curve).toBe(0);
		expect(readTextAppearance({ params: { curve: 250 } }).curve).toBe(100);
		expect(readTextAppearance({ params: { curve: -250 } }).curve).toBe(-100);
	});
});

// Native Canvas implements the 2D operations under test, without a browser.
// eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion
globalThis.OffscreenCanvas = Canvas as unknown as typeof OffscreenCanvas;

interface GlyphDraw {
	text: string;
	x: number;
	y: number;
	angle: number;
}

function drawCurved({
	content,
	curve,
	stroke = false,
}: {
	content: string;
	curve: number;
	stroke?: boolean;
}): { fills: GlyphDraw[]; strokes: GlyphDraw[] } {
	const ctx = new OffscreenCanvas(600, 300).getContext("2d");
	if (!ctx) throw new Error("Expected a 2D context");
	const layout = measureTextLayout({
		text: {
			content,
			fontFamily: "Arial",
			fontWeight: "bold",
			fontStyle: "normal",
			textAlign: "center",
			fontSize: 4,
		},
		canvasHeight: 900,
		ctx,
	});
	const recorder =
		({ target }: { target: GlyphDraw[] }) =>
		(text: unknown) => {
			const { a, b, e, f } = ctx.getTransform();
			target.push({ text: String(text), x: e, y: f, angle: Math.atan2(b, a) });
		};
	const fills: GlyphDraw[] = [];
	const strokes: GlyphDraw[] = [];
	ctx.fillText = recorder({ target: fills });
	ctx.strokeText = recorder({ target: strokes });
	drawMeasuredTextLayout({
		ctx,
		layout,
		textColor: "#ffffff",
		appearance: {
			stroke: { enabled: stroke, color: "#101010", width: 0.11 },
			shadow: {
				enabled: false,
				color: "#00000099",
				blur: 0.12,
				offsetX: 0,
				offsetY: 0.04,
			},
			curve,
		},
	});
	return { fills, strokes };
}

describe("text curve drawing", () => {
	test("a single line is filled glyph by glyph along the arch", () => {
		const { fills } = drawCurved({ content: "ABC", curve: 100 });
		expect(fills.map((draw) => draw.text)).toEqual(["A", "B", "C"]);
		const [first, middle, last] = fills;
		expect(middle.y).toBeCloseTo(0);
		expect(middle.angle).toBeCloseTo(0);
		expect(first.y).toBeGreaterThan(0);
		expect(first.y).toBeCloseTo(last.y);
		expect(first.angle).toBeCloseTo(-last.angle);
		expect(first.x).toBeCloseTo(-last.x);
	});

	test("the stroke path follows the same curve so the outline matches", () => {
		const { fills } = drawCurved({ content: "ABC", curve: -100 });
		const { strokes } = drawCurved({
			content: "ABC",
			curve: -100,
			stroke: true,
		});
		expect(strokes.map((draw) => draw.text)).toEqual(["A", "B", "C"]);
		expect(strokes.map((draw) => draw.y)).toEqual(fills.map((draw) => draw.y));
		expect(strokes.map((draw) => draw.angle)).toEqual(
			fills.map((draw) => draw.angle),
		);
		expect(strokes[0].y).toBeLessThan(0);
	});

	test("multi-line text ignores the curve and draws whole lines", () => {
		const { fills } = drawCurved({ content: "ONE\nTWO", curve: 80 });
		expect(fills.map((draw) => draw.text)).toEqual(["ONE", "TWO"]);
		for (const draw of fills) {
			expect(draw.angle).toBe(0);
		}
	});
});
