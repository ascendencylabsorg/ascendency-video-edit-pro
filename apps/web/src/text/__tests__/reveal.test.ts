import { describe, expect, test } from "bun:test";
import { Canvas } from "@napi-rs/canvas";
import { getBuiltInElementParams } from "@/params/registry";
import { revealText } from "../reveal";
import { drawMeasuredTextLayout, measureTextLayout } from "../primitives";

describe("revealText", () => {
	test("keeps the leading half at 50%", () => {
		expect(revealText({ text: "abcd", percent: 50 })).toBe("ab");
	});

	test("rounds up so 1% already shows the first character", () => {
		expect(revealText({ text: "abcd", percent: 1 })).toBe("a");
	});

	test("0% reveals nothing", () => {
		expect(revealText({ text: "abcd", percent: 0 })).toBe("");
	});

	test("100% returns the original text unchanged", () => {
		const text = "abcd";
		expect(revealText({ text, percent: 100 })).toBe(text);
	});

	test("newlines count as one unit and are kept", () => {
		expect(revealText({ text: "ab\ncd", percent: 60 })).toBe("ab\n");
	});

	test("emoji never split their surrogate pair", () => {
		expect(revealText({ text: "👍🏽ok", percent: 34 })).toBe("👍🏽");
	});

	test("NaN is treated as fully revealed", () => {
		expect(revealText({ text: "abcd", percent: Number.NaN })).toBe("abcd");
	});
});

describe("reveal text param", () => {
	test("is listed with a 0..100 default and keyframe support", () => {
		const param = getBuiltInElementParams({ type: "text" }).find(
			(candidate) => candidate.key === "reveal",
		);
		expect(param).toMatchObject({
			type: "number",
			default: 100,
			min: 0,
			max: 100,
			keyframable: true,
		});
	});
});

// Native Canvas implements the 2D operations under test, without a browser.
// eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion
globalThis.OffscreenCanvas = Canvas as unknown as typeof OffscreenCanvas;

function layoutFor({ content, reveal }: { content: string; reveal: number }) {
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
				reveal,
			},
			canvasHeight: 900,
			ctx,
		}),
	};
}

function paintedLines({
	content,
	reveal,
}: {
	content: string;
	reveal: number;
}): string[] {
	const { ctx, layout } = layoutFor({ content, reveal });
	const painted: string[] = [];
	ctx.fillText = (text: unknown) => {
		painted.push(String(text));
	};
	drawMeasuredTextLayout({ ctx, layout, textColor: "#ffffff" });
	return painted;
}

describe("reveal painting", () => {
	test("paints only the revealed prefix of each line", () => {
		expect(paintedLines({ content: "ABCD", reveal: 50 })).toEqual(["AB"]);
		expect(paintedLines({ content: "ABCD", reveal: 100 })).toEqual(["ABCD"]);
	});

	test("a part-revealed second line is not painted yet", () => {
		expect(paintedLines({ content: "AB\nCD", reveal: 60 })).toEqual(["AB"]);
		expect(paintedLines({ content: "AB\nCD", reveal: 100 })).toEqual([
			"AB",
			"CD",
		]);
	});

	test("layout size comes from the full text so lines do not jump", () => {
		const full = layoutFor({ content: "ABCD", reveal: 100 }).layout;
		const partial = layoutFor({ content: "ABCD", reveal: 10 }).layout;
		expect(partial.block.maxWidth).toBe(full.block.maxWidth);
		expect(partial.block.height).toBe(full.block.height);
		expect(partial.lineMetrics[0].width).toBe(full.lineMetrics[0].width);
	});
});
