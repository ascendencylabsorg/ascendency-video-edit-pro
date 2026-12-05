import { describe, expect, test } from "bun:test";
import { Canvas } from "@napi-rs/canvas";
import { readTextAppearance, type TextAppearance } from "../appearance";
import type { TextCanvasContext } from "../layout";
import { measureTextElement } from "../measure-element";
import { drawMeasuredTextLayout, measureTextLayout } from "../primitives";
import { title } from "@/editing/__tests__/fixtures";
import type { ParamValues } from "@/params";

// Native Canvas implements the 2D operations under test, without a browser.
// eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion
globalThis.OffscreenCanvas = Canvas as unknown as typeof OffscreenCanvas;

const text = {
	content: "ONE\nTWO\nTHREE",
	fontFamily: "Arial",
	fontWeight: "bold" as const,
	fontStyle: "normal" as const,
	textAlign: "center" as const,
	fontSize: 5,
};

const noStroke = { enabled: false, color: "#101010", width: 0.11 };
const noShadow = {
	enabled: false,
	color: "#00000099",
	blur: 0.12,
	offsetX: 0,
	offsetY: 0.04,
};
const glowOn = { enabled: true, color: "#FFFFFFCC", size: 0.3 };

interface FillCall {
	text: string;
	shadowBlur: number;
	shadowOffsetX: number;
	shadowOffsetY: number;
}

function createContext(): TextCanvasContext {
	const context = new OffscreenCanvas(1000, 1000).getContext("2d");
	if (!context) throw new Error("Expected a 2D context");
	return context;
}

function recordFills({
	ctx,
	calls,
}: {
	ctx: TextCanvasContext;
	calls: FillCall[];
}): void {
	ctx.fillText = (value: string) => {
		calls.push({
			text: value,
			shadowBlur: ctx.shadowBlur,
			shadowOffsetX: ctx.shadowOffsetX,
			shadowOffsetY: ctx.shadowOffsetY,
		});
	};
}

function drawAndRecord({ appearance }: { appearance?: TextAppearance }): {
	calls: FillCall[];
	lineCount: number;
	ctx: TextCanvasContext;
} {
	const ctx = createContext();
	const layout = measureTextLayout({ text, canvasHeight: 900, ctx });
	const calls: FillCall[] = [];
	recordFills({ ctx, calls });
	drawMeasuredTextLayout({
		ctx,
		layout,
		textColor: "#ffffff",
		...(appearance ? { appearance } : {}),
	});
	return { calls, lineCount: layout.lines.length, ctx };
}

describe("text glow appearance", () => {
	test("defaults apply when no glow params are stored", () => {
		expect(readTextAppearance({ params: {} }).glow).toEqual({
			enabled: false,
			color: "#FFFFFFCC",
			size: 0.3,
		});
	});

	test("valid glow params are read and size is clamped to bounds", () => {
		expect(
			readTextAppearance({
				params: {
					"glow.enabled": true,
					"glow.color": "#123456",
					"glow.size": 0.5,
				},
			}).glow,
		).toEqual({ enabled: true, color: "#123456", size: 0.5 });
		expect(readTextAppearance({ params: { "glow.size": 2 } }).glow?.size).toBe(
			1,
		);
		expect(readTextAppearance({ params: { "glow.size": -1 } }).glow?.size).toBe(
			0,
		);
	});

	test("invalid glow colour falls back to the default", () => {
		expect(
			readTextAppearance({ params: { "glow.color": "red" } }).glow?.color,
		).toBe("#FFFFFFCC");
	});
});

describe("text glow drawing", () => {
	test("glow fills every line twice with centred blur, before the final fills", () => {
		const { calls, lineCount, ctx } = drawAndRecord({
			appearance: { stroke: noStroke, shadow: noShadow, glow: glowOn },
		});
		const glowFillCount = 2 * lineCount;
		expect(lineCount).toBeGreaterThan(1);
		expect(calls.length).toBe(glowFillCount + lineCount);
		const glowCalls = calls.slice(0, glowFillCount);
		expect(glowCalls).toHaveLength(glowFillCount);
		for (const call of glowCalls) {
			expect(call.shadowBlur).toBeGreaterThan(0);
			expect(call.shadowOffsetX).toBe(0);
			expect(call.shadowOffsetY).toBe(0);
		}
		for (const call of calls.slice(glowFillCount))
			expect(call.shadowBlur).toBe(0);
		expect(ctx.shadowBlur).toBe(0);
		expect(ctx.shadowOffsetX).toBe(0);
		expect(ctx.shadowOffsetY).toBe(0);
	});

	test("disabled or zero-size glow draws no shadowed fills", () => {
		for (const glow of [
			{ ...glowOn, enabled: false },
			{ ...glowOn, size: 0 },
		]) {
			const { calls, lineCount, ctx } = drawAndRecord({
				appearance: { stroke: noStroke, shadow: noShadow, glow },
			});
			expect(calls).toHaveLength(lineCount);
			for (const call of calls) expect(call.shadowBlur).toBe(0);
			expect(ctx.shadowBlur).toBe(0);
		}
	});

	test("an appearance without a glow key draws exactly as before", () => {
		const baseline = drawAndRecord({});
		const legacy = drawAndRecord({
			appearance: { stroke: noStroke, shadow: noShadow },
		});
		expect(legacy.calls).toEqual(baseline.calls);
		expect(legacy.calls).toHaveLength(baseline.lineCount);
		expect(legacy.ctx.shadowBlur).toBe(0);
	});
});

describe("text glow bounds", () => {
	const paramsWith = ({ params }: { params: ParamValues }): ParamValues => ({
		...title({ id: "t", start: 0, duration: 2, content: "ONE TWO" }).params,
		...params,
	});

	test("glow pads the visual rect so the selection box covers the blur", () => {
		const ctx = createContext();
		const base = title({ id: "t", start: 0, duration: 2, content: "ONE TWO" });
		const plain = measureTextElement({
			element: { ...base, params: paramsWith({ params: {} }) },
			canvasHeight: 900,
			localTime: 0,
			ctx,
		});
		const glowing = measureTextElement({
			element: {
				...base,
				params: paramsWith({
					params: { "glow.enabled": true, "glow.size": 0.3 },
				}),
			},
			canvasHeight: 900,
			localTime: 0,
			ctx,
		});
		const glowPad = 0.3 * glowing.scaledFontSize * 2;
		expect(glowing.visualRect.width - plain.visualRect.width).toBeCloseTo(
			2 * glowPad,
		);
		expect(glowing.visualRect.height - plain.visualRect.height).toBeCloseTo(
			2 * glowPad,
		);
		expect(glowing.visualRect.left).toBeCloseTo(
			plain.visualRect.left - glowPad,
		);
	});

	test("a larger shadow pad is not reduced by a smaller glow", () => {
		const ctx = createContext();
		const base = title({ id: "t", start: 0, duration: 2, content: "ONE TWO" });
		const shadowOnly = { "shadow.enabled": true, "shadow.blur": 0.12 };
		const shadow = measureTextElement({
			element: { ...base, params: paramsWith({ params: shadowOnly }) },
			canvasHeight: 900,
			localTime: 0,
			ctx,
		});
		const shadowAndGlow = measureTextElement({
			element: {
				...base,
				params: paramsWith({
					params: { ...shadowOnly, "glow.enabled": true, "glow.size": 0.1 },
				}),
			},
			canvasHeight: 900,
			localTime: 0,
			ctx,
		});
		expect(shadowAndGlow.visualRect).toEqual(shadow.visualRect);
	});
});
