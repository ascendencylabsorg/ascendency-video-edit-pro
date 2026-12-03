import { describe, expect, test } from "bun:test";
import { createCanvas } from "@napi-rs/canvas";
import { measureTextLayout, drawMeasuredTextLayout } from "./primitives";
import { parseTextRuns } from "./runs";
import { textElementFonts } from "@/fonts/google-fonts";
import { insertCaptionLineSchema } from "@/editing/caption-operation";
import { stagePlan } from "@/editing/stage";
import { mediaTimeFromSeconds } from "@/wasm";
import { sampleTracks } from "@/editing/__tests__/fixtures";

// Two type voices in one caption: a sans base with an italic serif accent word (Chris's references, 3 Dec 2026).
const base = { fontFamily: "Arial", fontWeight: "bold", fontStyle: "normal", textAlign: "center", fontSize: 4 };
const ctx = () => createCanvas(1080, 1920).getContext("2d");

describe("runs set in their own font", () => {
	test("a bigger accent word widens the line, and runs advance left to right without overlapping", () => {
		const content = "back to full";
		const plain = measureTextLayout({ text: { ...base, content, runs: [{ text: content }] }, canvasHeight: 1920, ctx: ctx() });
		const runs = [{ text: "back to " }, { text: "full", fontFamily: "Georgia", fontStyle: "italic", fontWeight: "normal", fontScale: 1.4 }];
		expect(parseTextRuns({ value: JSON.stringify(runs), content })).toEqual(runs);
		const mixed = measureTextLayout({ text: { ...base, content, runs }, canvasHeight: 1920, ctx: ctx() });
		expect(mixed.lineMetrics[0].width).toBeGreaterThan(plain.lineMetrics[0].width);
		const [first, accent] = mixed.lineRuns[0];
		expect(accent.x).toBeGreaterThanOrEqual(first.x + first.width - 0.01);
		expect(accent.font).toContain("italic");
		expect(accent.font).toContain("Georgia");
		expect(first.font).toBeUndefined();
		expect(mixed.lineMetrics[0].width).toBeCloseTo(accent.x + accent.width, 0);
	});

	test("drawing a mixed-font line paints without throwing and leaves the base font for the next line", () => {
		const content = "back to\nfull";
		const runs = [{ text: "back to" }, { text: "\n" }, { text: "full", fontFamily: "Georgia", fontStyle: "italic", fontScale: 1.3 }];
		const context = ctx();
		const layout = measureTextLayout({ text: { ...base, content, runs }, canvasHeight: 1920, ctx: context });
		expect(() => drawMeasuredTextLayout({ ctx: context, layout, textColor: "#ffffff" })).not.toThrow();
		expect(context.font).not.toContain("Georgia");
	});

	test("the fonts to load include italic accent families from the runs", () => {
		const runs = JSON.stringify([{ text: "a " }, { text: "b", fontFamily: "Instrument Serif", fontStyle: "italic" }, { text: " c", fontFamily: "Lora" }]);
		expect(textElementFonts({ fontFamily: "Instrument Sans", runs })).toEqual({
			families: ["Instrument Sans", "Lora"], italicFamilies: ["Instrument Serif"],
		});
	});
});

describe("caption words with their own voice, revealed from dim", () => {
	const card = (overrides = {}) => insertCaptionLineSchema.parse({
		kind: "insert_caption_line",
		words: [
			{ text: "back", startSeconds: 1, endSeconds: 1.3 },
			{ text: "to", startSeconds: 1.3, endSeconds: 1.45 },
			{ text: "full", startSeconds: 1.45, endSeconds: 2, emphasis: "#EFC35A", font: { family: "Instrument Serif", italic: true, weight: "normal", scale: 1.3 } },
		],
		style: { fontFamily: "Instrument Sans", fontSize: 2.8, fontWeight: "bold", uppercase: false },
		highlight: { mode: "reveal", revealOpacity: 0.35 }, animation: "none", ...overrides,
	});
	const at = (elements, seconds) => {
		const time = mediaTimeFromSeconds({ seconds });
		return JSON.parse(elements.find((element) => element.startTime <= time && element.startTime + element.duration > time).params.runs)
			.filter((run) => run.text.trim());
	};

	test("the accent word carries its family, italic, weight and size; unspoken words sit at the dim level", () => {
		const elements = stagePlan({ tracks: sampleTracks(), canvas: { width: 1080, height: 1920 }, operations: [card()] }).overlay[0].elements;
		const early = at(elements, 1.1);
		expect(early.find((run) => run.text === "to").opacity).toBe(0.35);
		const accent = early.find((run) => run.text === "full");
		expect(accent).toMatchObject({ fontFamily: "Instrument Serif", fontStyle: "italic", fontWeight: "normal", fontScale: 1.3, color: "#EFC35A", opacity: 0.35 });
		expect(at(elements, 1.03).find((run) => run.text === "back").opacity).toBe(0.5);
		expect(early.find((run) => run.text === "back").opacity).toBeUndefined();
		expect(at(elements, 1.9).every((run) => run.opacity === undefined)).toBe(true);
	});

	test("a banned font is refused on a word, not just on the caption", () => {
		expect(() => card({ words: [{ text: "hi", startSeconds: 0, endSeconds: 0.5, font: { family: "Montserrat" } }] })).toThrow();
	});
});
