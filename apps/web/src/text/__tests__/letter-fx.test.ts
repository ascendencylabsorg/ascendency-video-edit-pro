import { describe, expect, test } from "bun:test";
import { Canvas } from "@napi-rs/canvas";
import { upsertPathKeyframe } from "@/animation/keyframes";
import type { ElementAnimations } from "@/animation/types";
import {
	resolveTextAppearanceAtTime,
	readTextAppearance,
	textAppearanceParams,
} from "../appearance";
import { LETTER_FX, letterStates, type LetterFx } from "../letter-fx";
import { drawMeasuredTextLayout, measureTextLayout } from "../primitives";
import { resolveAnimationTarget } from "@/timeline/animation-targets";
import type { TextElement } from "@/timeline/types";
import { mediaTimeFromSeconds } from "@/wasm";

const close = ({ actual, expected }: { actual: number; expected: number }) =>
	expect(actual).toBeCloseTo(expected, 4);

// The native canvas stores globalAlpha as 8-bit and transforms as float32, so
// painted-state assertions use two decimal places.
const closePaint = ({
	actual,
	expected,
}: {
	actual: number;
	expected: number;
}) => expect(actual).toBeCloseTo(expected, 2);

const statesFor = ({
	count,
	progress,
	fx,
}: {
	count: number;
	progress: number;
	fx: LetterFx;
}) => letterStates({ count, progress, fx });

describe("letter states", () => {
	test("fade staggers opacity over the block", () => {
		const states = statesFor({ count: 4, progress: 50, fx: "fade" });
		states
			.map((state) => state.alpha)
			.forEach((alpha, index) =>
				close({ actual: alpha, expected: [1, 0.8889, 0.5556, 0][index] }),
			);
		for (const state of states) {
			expect(state.dy).toBe(0);
			expect(state.scale).toBe(1);
		}
	});

	test("rise lifts unfinished letters from below", () => {
		const states = statesFor({ count: 4, progress: 50, fx: "rise" });
		states
			.map((state) => state.dy)
			.forEach((dy, index) =>
				close({ actual: dy, expected: [0, 0.0667, 0.2667, 0.6][index] }),
			);
		states
			.map((state) => state.alpha)
			.forEach((alpha, index) =>
				close({ actual: alpha, expected: [1, 0.8889, 0.5556, 0][index] }),
			);
	});

	test("drop lowers unfinished letters from above", () => {
		const states = statesFor({ count: 4, progress: 50, fx: "drop" });
		states
			.map((state) => state.dy)
			.forEach((dy, index) =>
				close({ actual: dy, expected: [0, -0.0667, -0.2667, -0.6][index] }),
			);
	});

	test("pop scales unfinished letters up", () => {
		const states = statesFor({ count: 4, progress: 50, fx: "pop" });
		states
			.map((state) => state.scale)
			.forEach((scale, index) =>
				close({ actual: scale, expected: [1, 0.9333, 0.7333, 0.4][index] }),
			);
	});

	test("wave bobs every letter through a half sine", () => {
		const states = statesFor({ count: 4, progress: 50, fx: "wave" });
		for (const state of states) {
			expect(state.alpha).toBe(1);
		}
		states
			.map((state) => state.dy)
			.forEach((dy, index) =>
				close({ actual: dy, expected: [0, -0.2165, -0.2165, 0][index] }),
			);
	});

	test("0% hides every letter and 100% rests them all", () => {
		for (const state of statesFor({ count: 3, progress: 0, fx: "fade" })) {
			expect(state.alpha).toBe(0);
		}
		for (const fx of LETTER_FX) {
			for (const state of statesFor({ count: 3, progress: 100, fx })) {
				close({ actual: state.alpha, expected: 1 });
				close({ actual: state.dy, expected: 0 });
				close({ actual: state.scale, expected: 1 });
			}
		}
	});

	test("none is the identity at any progress, and no letters means no states", () => {
		for (const state of statesFor({ count: 3, progress: 30, fx: "none" })) {
			expect(state).toEqual({ alpha: 1, dy: 0, scale: 1 });
		}
		expect(statesFor({ count: 0, progress: 30, fx: "pop" })).toEqual([]);
	});
});

describe("text letter animation param", () => {
	test("resolves the preset and clamps the progress", () => {
		expect(
			readTextAppearance({ params: { letterFx: "pop", letterProgress: 150 } }),
		).toMatchObject({ letterFx: "pop", letterProgress: 100 });
		expect(readTextAppearance({ params: { letterFx: "zzz" } }).letterFx).toBe(
			"none",
		);
		expect(readTextAppearance({ params: {} })).toMatchObject({
			letterFx: "none",
			letterProgress: 100,
		});
	});

	test("lists the preset as static and the progress as keyframable", () => {
		expect(
			textAppearanceParams.find((param) => param.key === "letterProgress"),
		).toMatchObject({ keyframable: true });
		expect(
			textAppearanceParams.find((param) => param.key === "letterFx"),
		).toMatchObject({ keyframable: false });
	});

	test("interpolates letterProgress through the animation channel", () => {
		const ticks = ({ seconds }: { seconds: number }) =>
			mediaTimeFromSeconds({ seconds });
		const element: TextElement = {
			id: "text_1",
			name: "Title",
			type: "text",
			startTime: ticks({ seconds: 0 }),
			duration: ticks({ seconds: 2 }),
			trimStart: ticks({ seconds: 0 }),
			trimEnd: ticks({ seconds: 0 }),
			params: { content: "Hello", fontSize: 15 },
		};
		const propertyPath = "letterProgress";
		const target = resolveAnimationTarget({ element, path: propertyPath });
		if (!target) throw new Error("letterProgress is not an animation target");
		const animations = [
			{ atSeconds: 0, value: 0 },
			{ atSeconds: 1, value: 100 },
		].reduce<ElementAnimations | undefined>(
			(previous, key) =>
				upsertPathKeyframe({
					animations: previous,
					propertyPath,
					time: ticks({ seconds: key.atSeconds }),
					value: key.value,
					interpolation: target.defaultInterpolation,
					channelLayout: target.channelLayout,
					coerceValue: target.coerceValue,
				}),
			undefined,
		);
		const appearance = resolveTextAppearanceAtTime({
			params: element.params,
			animations,
			localTime: ticks({ seconds: 0.5 }),
		});
		close({ actual: appearance.letterProgress ?? 100, expected: 50 });
	});
});

// Native Canvas implements the 2D operations under test, without a browser.
// eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion
globalThis.OffscreenCanvas = Canvas as unknown as typeof OffscreenCanvas;

interface GlyphDraw {
	text: string;
	x: number;
	y: number;
	scale: number;
	alpha: number;
	angle: number;
}

function layoutFor({
	content,
	letterFx = "none",
	letterProgress = 100,
}: {
	content: string;
	letterFx?: LetterFx;
	letterProgress?: number;
}) {
	const ctx = new OffscreenCanvas(600, 300).getContext("2d");
	if (!ctx) throw new Error("Expected a 2D context");
	return {
		ctx,
		layout: measureTextLayout({
			text: {
				content,
				fontFamily: "Arial",
				fontWeight: "normal",
				fontStyle: "normal",
				textAlign: "left",
				fontSize: 4,
				letterFx,
				letterProgress,
			},
			canvasHeight: 900,
			ctx,
		}),
	};
}

function painted({
	content,
	letterFx = "none",
	letterProgress = 100,
	curve,
	stroke = false,
	viaAppearance = false,
}: {
	content: string;
	letterFx?: LetterFx;
	letterProgress?: number;
	curve?: number;
	stroke?: boolean;
	viaAppearance?: boolean;
}): { fills: GlyphDraw[]; strokes: GlyphDraw[] } {
	const { ctx, layout } = layoutFor({
		content,
		letterFx: viaAppearance ? "none" : letterFx,
		letterProgress: viaAppearance ? 100 : letterProgress,
	});
	const recorder =
		({ target }: { target: GlyphDraw[] }) =>
		(text: unknown) => {
			const { a, b, e, f } = ctx.getTransform();
			target.push({
				text: String(text),
				x: e,
				y: f,
				scale: Math.hypot(a, b),
				alpha: ctx.globalAlpha,
				angle: Math.atan2(b, a),
			});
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
			...(viaAppearance ? { letterFx, letterProgress } : {}),
		},
	});
	return { fills, strokes };
}

describe("letter animation painting", () => {
	test("none and 100% keep the old whole-line paint", () => {
		expect(painted({ content: "ABCD" }).fills.map((draw) => draw.text)).toEqual(
			["ABCD"],
		);
		expect(
			painted({
				content: "ABCD",
				letterFx: "fade",
				letterProgress: 100,
			}).fills.map((draw) => draw.text),
		).toEqual(["ABCD"]);
	});

	test("layout size never changes while letters animate", () => {
		const full = layoutFor({ content: "ABCD" }).layout;
		const animating = layoutFor({
			content: "ABCD",
			letterFx: "pop",
			letterProgress: 40,
		}).layout;
		expect(animating.block.maxWidth).toBe(full.block.maxWidth);
		expect(animating.block.height).toBe(full.block.height);
		expect(animating.lineMetrics[0].width).toBe(full.lineMetrics[0].width);
	});

	test("fade paints each letter with its own opacity and hides alpha 0", () => {
		const { fills } = painted({
			content: "ABCD",
			letterFx: "fade",
			letterProgress: 50,
		});
		expect(fills.map((draw) => draw.text)).toEqual(["A", "B", "C"]);
		fills
			.map((draw) => draw.alpha)
			.forEach((alpha, index) =>
				closePaint({ actual: alpha, expected: [1, 0.8889, 0.5556][index] }),
			);
	});

	test("0% paints no letters at all", () => {
		expect(
			painted({ content: "ABCD", letterFx: "rise", letterProgress: 0 }).fills,
		).toEqual([]);
	});

	test("rise offsets unfinished letters by their em offset", () => {
		const { fills } = painted({
			content: "ABCD",
			letterFx: "rise",
			letterProgress: 50,
		});
		const first = fills[0].y;
		closePaint({ actual: fills[1].y - first, expected: 0.0667 * 40 });
		closePaint({ actual: fills[2].y - first, expected: 0.2667 * 40 });
	});

	test("pop scales unfinished letters about their centre", () => {
		const { fills } = painted({
			content: "ABCD",
			letterFx: "pop",
			letterProgress: 50,
		});
		closePaint({ actual: fills[0].scale, expected: 1 });
		closePaint({ actual: fills[2].scale, expected: 0.7333 });
	});

	test("letter index runs through the whole block, not per line", () => {
		const { fills } = painted({
			content: "AB\nCD",
			letterFx: "fade",
			letterProgress: 50,
		});
		expect(fills.map((draw) => draw.text)).toEqual(["A", "B", "C"]);
		closePaint({ actual: fills[2].alpha, expected: 0.5556 });
	});

	test("the stencil arrives through the resolved appearance, not the layout", () => {
		const { fills } = painted({
			content: "ABCD",
			letterFx: "fade",
			letterProgress: 50,
			viaAppearance: true,
		});
		expect(fills.map((draw) => draw.text)).toEqual(["A", "B", "C"]);
		closePaint({ actual: fills[1].alpha, expected: 0.8889 });
		closePaint({ actual: fills[2].alpha, expected: 0.5556 });
	});

	test("the stroke path follows the same stencil", () => {
		const { strokes } = painted({
			content: "ABCD",
			letterFx: "fade",
			letterProgress: 50,
			stroke: true,
		});
		expect(strokes.map((draw) => draw.text)).toEqual(["A", "B", "C"]);
		closePaint({ actual: strokes[1].alpha, expected: 0.8889 });
	});

	test("a curved line animates along each glyph's own y", () => {
		const { fills } = painted({
			content: "ABCD",
			letterFx: "fade",
			letterProgress: 50,
			curve: 100,
		});
		expect(fills.map((draw) => draw.text)).toEqual(["A", "B", "C"]);
		closePaint({ actual: fills[1].alpha, expected: 0.8889 });
		closePaint({ actual: fills[2].alpha, expected: 0.5556 });
		expect(fills[0].angle).toBeLessThan(0);
		expect(fills[2].angle).toBeGreaterThan(0);
	});
});
