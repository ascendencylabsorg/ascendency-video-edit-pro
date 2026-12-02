import { describe, expect, test } from "bun:test";
import { createCanvas } from "@napi-rs/canvas";
import { measureTextLayout, drawMeasuredTextLayout } from "./primitives";
import { buildEmphasisRuns, parseTextRuns } from "./runs";
import { getBuiltInElementParams, writeElementParamValue } from "@/params/registry";
import { stageInsertText } from "@/editing/text-staging";
import { insertTextSchema } from "@/editing/text-operation";
import { sampleTracks } from "@/editing/__tests__/fixtures";

const text = { content: "ONE TWO THREE FOUR", fontFamily: "Arial", fontWeight: "bold", fontStyle: "normal", textAlign: "center", fontSize: 5 };
const operation = { kind: "insert_text", content: text.content, startSeconds: 0, durationSeconds: 2, style: { preset: "captions_bold" } };
const makeElement = () => stageInsertText({ tracks: sampleTracks(), operation, index: 0, canvas: { width: 1080, height: 1920 }, trackId: "test" }).overlay[0].elements[0];

describe("text render quality", () => {
	test("all appearance params write immutably and validate bounds, types and colors", () => {
		const element = makeElement();
		for (const param of getBuiltInElementParams({ type: "text" }).filter((param) => /^(stroke|shadow)\./.test(param.key))) {
			const value = param.type === "number" ? 0.2 : param.type === "boolean" ? false : "#ff000080";
			const updated = writeElementParamValue({ element, param, value });
			expect(updated).not.toBe(element);
			expect(updated.params[param.key]).toBe(value);
			expect(writeElementParamValue({ element, param, value: {} })).toBe(element);
			if (param.type === "number") {
				expect(writeElementParamValue({ element, param, value: 99 }).params[param.key]).toBe(param.max);
				expect(writeElementParamValue({ element, param, value: Infinity })).toBe(element);
			}
			if (param.type === "color") expect(writeElementParamValue({ element, param, value: "garbage" })).toBe(element);
		}
		expect(element.params["stroke.color"]).toBe("#101010");
	});

	test("runs validate concatenation; invalid writes reject, content edits clear stale runs", () => {
		const element = makeElement();
		const runsParam = getBuiltInElementParams({ type: "text" }).find((p) => p.key === "runs");
		const contentParam = getBuiltInElementParams({ type: "text" }).find((p) => p.key === "content");
		for (const value of ['[{"text":"wrong"}]', 'bad json', '[{"text":"ONE TWO THREE FOUR","color":"bad"}]']) {
			expect(parseTextRuns({ value, content: text.content })).toBeNull();
			expect(writeElementParamValue({ element, param: runsParam, value })).toBe(element);
		}
		const value = JSON.stringify([{ text: text.content, color: "#ff0000" }]);
		expect(writeElementParamValue({ element, param: runsParam, value }).params.runs).toBe(value);
		expect(writeElementParamValue({ element, param: contentParam, value: "NEW" }).params.runs).toBe("");
	});

	test("wrapping and explicit newlines retain colored words and center each line by its full width", () => {
		const ctx = createCanvas(1000, 1000).getContext("2d");
		const content = "ONE TWO THREE\nFOUR FIVE";
		const runs = buildEmphasisRuns({ content, emphasis: [{ word: "THREE", color: "#FF3B30" }, { word: "FOUR", color: "#00ff00" }] });
		const layout = measureTextLayout({ text: { ...text, content, runs, wrapWidth: 6 }, canvasHeight: 900, ctx });
		expect(layout.lines.length).toBeGreaterThan(2);
		expect(layout.lineRuns.flat().filter((run) => run.color).map(({ text, color }) => ({ text, color }))).toEqual([
			{ text: "THREE", color: "#FF3B30" }, { text: "FOUR", color: "#00ff00" },
		]);
		layout.lineRuns.forEach((runs, index) => expect(runs.map((run) => run.text).join("")).toBe(layout.lines[index]));
		const calls = [];
		const fillText = ctx.fillText.bind(ctx);
		ctx.fillText = (content, x, y) => { calls.push({ content, x, y }); fillText(content, x, y); };
		drawMeasuredTextLayout({ ctx, layout, textColor: "#ffffff" });
		layout.lineRuns.forEach((runs, index) => {
			const first = calls.find((call) => call.y === index * layout.lineHeightPx - layout.block.visualCenterOffset);
			expect(first.x).toBeCloseTo(-layout.lineMetrics[index].width / 2);
		});
	});

	test("single-color measurements and glyph placement remain unchanged", () => {
		const ctx = createCanvas(1000, 1000).getContext("2d");
		const plain = measureTextLayout({ text, canvasHeight: 900, ctx });
		const styled = measureTextLayout({ text: { ...text, runs: [{ text: text.content }] }, canvasHeight: 900, ctx });
		expect(styled.block).toEqual(plain.block);
		expect(styled.lineMetrics.map((metric) => metric.width)).toEqual(plain.lineMetrics.map((metric) => metric.width));
		ctx.font = plain.fontString;
		expect(plain.lineMetrics[0].width).toBe(ctx.measureText(text.content).width);
	});

	test("outline is round and drawn before fill; shadow state does not leak", () => {
		const ctx = createCanvas(1000, 1000).getContext("2d");
		const layout = measureTextLayout({ text, canvasHeight: 900, ctx });
		const calls = [];
		ctx.strokeText = () => calls.push({ kind: "stroke", join: ctx.lineJoin, width: ctx.lineWidth });
		ctx.fillText = () => calls.push({ kind: "fill" });
		drawMeasuredTextLayout({ ctx, layout, textColor: "#ffffff", appearance: {
			stroke: { enabled: true, color: "#101010", width: 0.11 },
			shadow: { enabled: true, color: "#00000099", blur: 0.12, offsetX: 0, offsetY: 0.04 },
		} });
		expect(calls).toEqual([{ kind: "stroke", join: "round", width: 5.5 }, { kind: "fill" }]);
		expect(ctx.shadowBlur).toBe(0);
	});

	test("agent effects are bounded and explicit options are staged", () => {
		const stroke = { enabled: true, color: "#112233", width: 0.2 };
		const shadow = { enabled: false, color: "#00000080", blur: 0.2, offsetX: -0.1, offsetY: 0.1 };
		const parsed = insertTextSchema.parse({ ...operation, stroke, shadow, background: { enabled: true } });
		const element = stageInsertText({ tracks: sampleTracks(), operation: parsed, index: 0, canvas: { width: 1080, height: 1920 }, trackId: "test" }).overlay[0].elements[0];
		expect(element.params).toMatchObject({ "stroke.width": 0.2, "stroke.color": "#112233", "shadow.enabled": false, "shadow.offsetX": -0.1, "background.enabled": true });
		for (const overrides of [{ stroke: { ...stroke, width: 0.51 } }, { stroke: { ...stroke, width: NaN } }, { shadow: { ...shadow, blur: 1.1 } }, { shadow: { ...shadow, offsetY: -1.1 } }, { emphasis: [{ word: "ONE", color: "#ff0000" }, { word: "one", color: "#00ff00" }] }]) {
			expect(insertTextSchema.safeParse({ ...operation, ...overrides }).success).toBe(false);
		}
	});
});
