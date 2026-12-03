import { describe, expect, test } from "bun:test";
import { createCanvas } from "@napi-rs/canvas";
import { drawMeasuredTextLayout, measureTextLayout, buildTextFontString } from "./primitives";
import { parseTextRuns } from "./runs";
import { measureTextElement } from "./measure-element";

const text = {
	content: "ONE TWO THREE FOUR", fontFamily: "Arial", fontWeight: "bold",
	fontStyle: "normal", textAlign: "center", fontSize: 5,
};
const runs = [{ text: "ONE " }, { text: "TWO", color: "#00ff00", backgroundColor: "#E93323", scale: 1.15 }, { text: " THREE FOUR" }];

describe("kinetic run rendering", () => {
	test("round box is behind outline and fill; scale affects both without moving neighboring words", () => {
		const ctx = createCanvas(1000, 1000).getContext("2d");
		const layout = measureTextLayout({ text: { ...text, runs }, canvasHeight: 900, ctx });
		const plain = measureTextLayout({ text: { ...text, runs: runs.map(({ text }) => ({ text })) }, canvasHeight: 900, ctx });
		expect(layout.block).toEqual(plain.block);
		expect(layout.lineRuns[0].map(({ x }) => x)).toEqual(plain.lineRuns[0].map(({ x }) => x));
		const calls = [];
		ctx.roundRect = (x, y, width, height, radius) => calls.push({ kind: "box", radius, width, height });
		ctx.strokeText = (text, x, y) => calls.push({ kind: "stroke", text, x, y, scale: ctx.getTransform().a });
		ctx.fillText = (text, x, y) => calls.push({ kind: "fill", text, x, y, scale: ctx.getTransform().a, color: ctx.fillStyle });
		drawMeasuredTextLayout({ ctx, layout, textColor: "#ffffff", appearance: {
			stroke: { enabled: true, color: "#101010", width: 0.11 },
			shadow: { enabled: false, color: "#000000", blur: 0, offsetX: 0, offsetY: 0 },
		} });
		expect(calls[0].kind).toBe("box");
		expect(calls[0].radius).toBeGreaterThan(0);
		const active = calls.filter((call) => call.text === "TWO");
		expect(active.map((call) => call.kind)).toEqual(["stroke", "fill"]);
		for (const call of active) expect(call.scale).toBeCloseTo(1.15);
		expect(active[1].color).toBe("#00ff00");
		for (const call of calls.filter((call) => call.text && call.text !== "TWO")) expect(call.scale).toBe(1);
		expect(ctx.getTransform().a).toBe(1);
	});

	test("visual bounds include box and scale while layout advances stay fixed", () => {
		const ctx = createCanvas(1000, 1000).getContext("2d");
		const element = { type: "text", params: { content: text.content, fontFamily: text.fontFamily, fontSize: 5 } };
		const plain = measureTextElement({ element, canvasHeight: 900, localTime: 0, ctx });
		const highlighted = measureTextElement({ element: { ...element, params: { ...element.params, runs: JSON.stringify(runs) } }, canvasHeight: 900, localTime: 0, ctx });
		expect(highlighted.block).toEqual(plain.block);
		expect(highlighted.visualRect.width).toBeGreaterThan(plain.visualRect.width);
		expect(highlighted.visualRect.height).toBeGreaterThan(plain.visualRect.height);
	});

	test("run highlight JSON rejects unbounded scale and invalid box colors", () => {
		expect(parseTextRuns({ value: JSON.stringify(runs), content: text.content })).toEqual(runs);
		for (const change of [{ scale: 0.9 }, { scale: 1.51 }, { scale: "1.15" }, { scaleReserve: 1.51 }, { backgroundColor: "red" }]) {
			expect(parseTextRuns({ value: JSON.stringify([{ text: text.content, ...change }]), content: text.content })).toBeNull();
		}
	});

	test("reserved word slots preserve spacing and wrapping across every scale state", () => {
		const ctx = createCanvas(1000, 1000).getContext("2d");
		const words = ["MAKE", "EVERY", "SECOND", "COUNT"];
		const layouts = words.map((_, active) => measureTextLayout({ ctx, canvasHeight: 900, text: {
			...text, content: words.join(" "), wrapWidth: 12,
			runs: words.flatMap((word, index) => [
				...(index ? [{ text: " " }] : []),
				{ text: word, scaleReserve: 1.15, scale: index === active ? 1.15 : 1 },
			]),
		} }));
		for (const layout of layouts) {
			expect(layout.lines).toEqual(layouts[0].lines);
			expect(layout.block).toEqual(layouts[0].block);
			expect(layout.lineRuns.map((runs) => runs.map(({ x }) => x)))
				.toEqual(layouts[0].lineRuns.map((runs) => runs.map(({ x }) => x)));
			for (const runs of layout.lineRuns) {
				const wordRuns = runs.filter((run) => run.text.trim());
				for (let index = 1; index < wordRuns.length; index++) {
					const previous = wordRuns[index - 1];
					const current = wordRuns[index];
					const previousRight = previous.x + previous.width * (1 + (previous.scale ?? 1)) / 2;
					const currentLeft = current.x - current.width * ((current.scale ?? 1) - 1) / 2;
					expect(currentLeft - previousRight).toBeGreaterThan(5);
				}
			}
		}
	});

	test("font strings name the family with a sans-serif fallback and no geometric substitute", () => {
		const style = { fontWeight: "800", fontStyle: "normal", scaledFontSize: 50 };
		expect(buildTextFontString({ ...style, fontFamily: "Archivo" })).toBe('normal 800 50px "Archivo", sans-serif');
		expect(buildTextFontString({ ...style, fontFamily: "Arial" })).toBe('normal 800 50px "Arial", sans-serif');
	});
});
