import { describe, expect, test } from "bun:test";
import { createCanvas } from "@napi-rs/canvas";
import { insertCaptionLineSchema } from "../caption-operation";
import { insertTextSchema } from "../text-operation";
import { editOperationSchema } from "../operations";
import { stagePlan } from "../stage";
import { positionCaptionStates } from "../caption-position";
import { canonicalJson } from "../revision";
import { TEXT_PRESET_NAMES } from "../text-presets";
import { mediaTimeFromSeconds } from "@/wasm";
import { resolveNumberAtTime } from "@/animation/values";
import { buildScene } from "@/services/renderer/scene-builder";
import { TextNode } from "@/services/renderer/nodes/text-node";
import { measureTextElement } from "@/text/measure-element";
import { sampleTracks } from "./fixtures";

const canvas = { width: 1080, height: 1920 };
const caption = ({ overrides = {} } = {}) => ({
	kind: "insert_caption_line",
	words: ["Make", "every", "second", "count"].map((text, index) => ({ text, startSeconds: 1 + index / 2, endSeconds: 1.5 + index / 2 })),
	style: { preset: "karaoke_fill" }, animation: "none", ...overrides,
});
const stage = ({ operation = caption(), tracks = sampleTracks() } = {}) => stagePlan({ tracks, canvas, operations: [insertCaptionLineSchema.parse(operation)] });
const states = ({ tracks }) => tracks.overlay[0].elements;
const at = ({ elements, seconds }) => {
	const time = mediaTimeFromSeconds({ seconds });
	return elements.filter((element) => element.startTime <= time && element.startTime + element.duration > time);
};
const runs = ({ element }) => JSON.parse(element.params.runs);
const valueAt = ({ element, seconds, path = "transform.scaleX" }) => resolveNumberAtTime({
	baseValue: element.params[path], animations: element.animations, propertyPath: path,
	localTime: mediaTimeFromSeconds({ seconds }) - element.startTime,
});

describe("word caption staging", () => {
	test("every start highlights exactly that word, every end releases it, and the phrase has half-open visibility", () => {
		for (const mode of ["fill", "box", "scale"]) {
			const operation = caption({ overrides: { highlight: { color: "#E93323", mode } } });
			const elements = states({ tracks: stage({ operation }) });
			for (const [index, word] of operation.words.entries()) {
				const [element] = at({ elements, seconds: word.startSeconds });
				expect(at({ elements, seconds: word.startSeconds })).toHaveLength(1);
				expect(element.params.content).toBe("MAKE EVERY SECOND COUNT");
				const highlighted = runs({ element }).filter((run) => run.color || run.backgroundColor || run.scale);
				expect(highlighted).toEqual([{
					text: word.text.toUpperCase(),
					...(mode === "fill" ? { color: "#E93323" } : mode === "box" ? { backgroundColor: "#E93323" } : { scale: 1.15, scaleReserve: 1.15 }),
				}]);
				const after = at({ elements, seconds: word.endSeconds });
				expect(after).toHaveLength(index === operation.words.length - 1 ? 0 : 1);
				if (after.length) expect(runs({ element: after[0] }).find((run) => run.text === word.text.toUpperCase())).toEqual({ text: word.text.toUpperCase(), ...(mode === "scale" ? { scaleReserve: 1.15 } : {}) });
			}
			expect(at({ elements, seconds: 0.999 })).toHaveLength(0);
			expect(at({ elements, seconds: 3 })).toHaveLength(0);
		}
	});

	test("gaps keep the entire phrase with no spoken highlight; emphasis persists including during its own word", () => {
		const operation = caption({ overrides: { words: [
			{ text: "Go", startSeconds: 0, endSeconds: 0.4, emphasis: "#00ff00" },
			{ text: "go", startSeconds: 0.8, endSeconds: 1 },
		] } });
		const elements = states({ tracks: stage({ operation }) });
		for (const element of elements) expect(runs({ element })[0]).toEqual({ text: "GO", color: "#00ff00" });
		const [gap] = at({ elements, seconds: 0.4 });
		expect(gap.params.content).toBe("GO GO");
		expect(runs({ element: gap }).at(-1)).toEqual({ text: "GO" });
		const [spoken] = at({ elements, seconds: 0.8 });
		expect(runs({ element: spoken }).at(-1)).toEqual({ text: "GO", color: "#E93323" });
	});

	test("entrance animation is sliced once and never restarts at a word boundary", () => {
		for (const animation of ["pop", "fade", "slide_up"]) {
			const operation = caption({ overrides: {
				animation, words: [{ text: "ONE", startSeconds: 0, endSeconds: 0.04 }, { text: "TWO", startSeconds: 0.04, endSeconds: 1 }],
			} });
			const elements = states({ tracks: stage({ operation }) });
			const path = animation === "pop" ? "transform.scaleX" : animation === "fade" ? "opacity" : "transform.positionY";
			expect(valueAt({ element: elements[0], seconds: 0.04, path })).toBeCloseTo(valueAt({ element: elements[1], seconds: 0.04, path }));
			const target = animation === "slide_up" ? 422.4 : 1;
			expect(valueAt({ element: elements[1], seconds: 0.2, path })).toBeCloseTo(target);
			if (animation === "pop") expect(elements.every((element) => !element.animations?.opacity)).toBe(true);
		}
	});

	test("presets are Archivo (non-geometric) and parameterised; box preset selects red boxes by default", () => {
		for (const preset of TEXT_PRESET_NAMES) {
			const [element] = states({ tracks: stage({ operation: caption({ overrides: { style: { preset } } }) }) });
			expect(element.params.fontFamily).toBe("Archivo");
			expect(element.params.color).toBe("#ffffff");
			if (preset !== "hook_title") expect(element.params["transform.positionY"]).toBeCloseTo(422.4);
			const [custom] = states({ tracks: stage({ operation: caption({ overrides: { style: { preset, fontFamily: "Arial" } } }) }) });
			expect(custom.params.fontFamily).toBe("Arial");
		}
		const [box] = states({ tracks: stage({ operation: caption({ overrides: { style: { preset: "karaoke_box" } } }) }) });
		expect(runs({ element: box })[0]).toEqual({ text: "MAKE", backgroundColor: "#E93323" });
	});

	test("preview and export build identical text params, timing and animations; staging is immutable and deterministic", () => {
		const before = sampleTracks();
		const snapshot = canonicalJson(before);
		const operation = caption({ overrides: { animation: "pop" } });
		const tracks = stage({ operation, tracks: before });
		const build = ({ isPreview }) => buildScene({ canvasSize: canvas, tracks, mediaAssets: [], duration: 12, background: { type: "color", color: "#ffffff" }, isPreview })
			.children.filter((node) => node instanceof TextNode).map((node) => node.params);
		expect(build({ isPreview: true })).toEqual(build({ isPreview: false }));
		expect(canonicalJson(before)).toBe(snapshot);
		expect(canonicalJson(stage({ operation, tracks: before }))).toBe(canonicalJson(tracks));
		const again = stage({ operation, tracks });
		const ids = again.overlay.flatMap((track) => track.elements.map((element) => element.id));
		expect(new Set(ids).size).toBe(ids.length);
	});

	test("captions participate in ordinary cuts and moves", () => {
		const operation = insertCaptionLineSchema.parse(caption());
		const cut = stagePlan({ tracks: sampleTracks(), canvas, operations: [operation, { kind: "cut_range", startSeconds: 1.5, endSeconds: 2 }] });
		const cutStates = states({ tracks: cut });
		expect(cutStates.map((element) => runs({ element }).find((run) => run.color)?.text)).toEqual(["MAKE", "SECOND", "COUNT"]);
		const moved = stagePlan({ tracks: sampleTracks(), canvas, operations: [operation, { kind: "move_range", startSeconds: 1, endSeconds: 3, toSeconds: 0 }] });
		expect(at({ elements: states({ tracks: moved }), seconds: 0 })).toHaveLength(1);
	});
});

describe("caption input and face guards", () => {
	test("direct browser staging refuses face measurements before the requested font has loaded", () => {
		const previous = globalThis.document;
		globalThis.document = {};
		try {
			expect(() => stage({ operation: caption({ overrides: {
				style: { fontFamily: "Unloaded Caption Font" }, avoid: { x: 0.2, y: 0.65, w: 0.6, h: 0.2 },
			} }) })).toThrow("Load the caption font");
		} finally { globalThis.document = previous; }
	});

	test("banned font variants are rejected in insertions/presets/parameter edits unless explicitly allowed", () => {
		for (const fontFamily of ["Montserrat", "montserrat Black", "Kaushan Script", "KAUSHAN-SCRIPT", '"Montserrat", Arial']) {
			for (const style of [{ fontFamily }, { preset: "karaoke_fill", fontFamily }]) {
				const operation = caption({ overrides: { style } });
				expect(insertCaptionLineSchema.safeParse(operation).success).toBe(false);
				expect(insertCaptionLineSchema.safeParse({ ...operation, allowBannedFont: true }).success).toBe(true);
				const text = { kind: "insert_text", content: "TWO WORDS", startSeconds: 0, durationSeconds: 1, style };
				expect(insertTextSchema.safeParse(text).success).toBe(false);
				expect(insertTextSchema.safeParse({ ...text, allowBannedFont: true }).success).toBe(true);
			}
			const operation = { kind: "set_params", target: { trackId: "text", elementId: "t" }, params: { fontFamily } };
			expect(editOperationSchema.safeParse(operation).success).toBe(false);
			expect(editOperationSchema.safeParse({ ...operation, allowBannedFont: true }).success).toBe(true);
		}
	});

	test("rejects empty/overlapping/reversed/tickless words, unsafe colours, invalid face regions and extra fields", () => {
		const invalid = [
			{ words: [] }, { words: [{ text: "bad word", startSeconds: 0, endSeconds: 1 }] },
			{ words: [{ text: "X", startSeconds: 1, endSeconds: 1 }] },
			{ words: [{ text: "X", startSeconds: 1, endSeconds: 1 + 1e-10 }] },
			{ words: [{ text: "X", startSeconds: 1, endSeconds: 2 }, { text: "Y", startSeconds: 1.5, endSeconds: 3 }] },
			{ words: [{ text: "X", startSeconds: 2, endSeconds: 1 }] },
			{ words: [{ text: "X", startSeconds: 0, endSeconds: 3601 }] },
			{ words: [{ text: "X", startSeconds: 0, endSeconds: 1, emphasis: "red" }] },
			{ highlight: { color: "#E93323", mode: "bounce" } },
			{ avoid: { x: 0.9, y: 0, w: 0.2, h: 0.5 } }, { unexpected: true },
		];
		for (const overrides of invalid) expect(insertCaptionLineSchema.safeParse(caption({ overrides })).success).toBe(false);
	});

	test("face avoidance checks all state bounds and entrance movement, relocates safely and refuses no-space cases", () => {
		const ctx = createCanvas(1, 1).getContext("2d");
		const avoid = { x: 0.2, y: 0.65, w: 0.6, h: 0.22 };
		const position = ({ operation }) => positionCaptionStates({
			elements: states({ tracks: stage({ operation: { ...operation, avoid: undefined } }) }),
			operation, canvas, index: 0, ctx,
		});
		for (const mode of ["fill", "box", "scale"]) {
			const elements = position({ operation: caption({ overrides: { avoid, animation: "slide_up", highlight: { mode, color: "#E93323" } } }) });
			for (const element of elements) {
				const rect = measureTextElement({ element, ctx, canvasHeight: canvas.height, localTime: 0 }).visualRect;
				const y = element.params["transform.positionY"] + canvas.height / 2;
				expect(y + rect.top + rect.height + canvas.height * 0.025).toBeLessThanOrEqual(avoid.y * canvas.height);
				expect(y + rect.top).toBeGreaterThanOrEqual(0);
			}
		}
		expect(() => position({ operation: caption({ overrides: { avoid: { x: 0, y: 0, w: 1, h: 1 } } }) })).toThrow("cannot fit");
		const [positioned] = states({ tracks: stage({ operation: caption({ overrides: { position: { x: 0.4, y: 0.77 } } }) }) });
		expect(positioned.params["transform.positionX"]).toBeCloseTo(-108);
		expect(positioned.params["transform.positionY"]).toBeCloseTo(518.4);
	});
});
