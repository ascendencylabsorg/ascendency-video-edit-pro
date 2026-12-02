import { describe, expect, test } from "bun:test";
import type { AnimationNumericPropertyPath } from "@/animation/types";
import { resolveColorAtTime, resolveNumberAtTime } from "@/animation/values";
import { parseColorToLinearRgba } from "@/params";
import { getBuiltInElementParams } from "@/params/registry";
import { insertTextSchema, type InsertTextOperation } from "@/editing/text-operation";
import { stageInsertText } from "@/editing/text-staging";
import { canonicalJson } from "@/editing/revision";
import type { SceneTracks, TextElement } from "@/timeline/types";
import { mediaTimeFromSeconds } from "@/wasm";
import { buildScene } from "@/services/renderer/scene-builder";
import { TextNode } from "@/services/renderer/nodes/text-node";
import { sampleTracks } from "./fixtures";

const canvas = { width: 1080, height: 1920 };
const caption = ({ overrides = {} }: { overrides?: Partial<InsertTextOperation> } = {}): InsertTextOperation => ({
	kind: "insert_text",
	startSeconds: 1,
	durationSeconds: 2,
	content: "Stop scrolling",
	style: { preset: "captions_bold" },
	...overrides,
});

function inserted({ tracks }: { tracks: SceneTracks }): TextElement[] {
	return tracks.overlay.flatMap((track) => track.type === "text" && track.id === "captions" ? track.elements : []);
}

function stage({ operation = caption(), tracks = sampleTracks(), index = 0 }: {
	operation?: InsertTextOperation;
	tracks?: SceneTracks;
	index?: number;
} = {}): SceneTracks {
	return stageInsertText({ tracks, operation, index, canvas, trackId: "captions" });
}

function valueAt({ element, propertyPath, seconds }: { element: TextElement; propertyPath: AnimationNumericPropertyPath; seconds: number }): number {
	const value = element.params[propertyPath];
	return resolveNumberAtTime({
		baseValue: typeof value === "number" ? value : 0,
		animations: element.animations,
		propertyPath,
		localTime: mediaTimeFromSeconds({ seconds }),
	});
}

describe("insert_text real text params and entrance keyframes", () => {
	test("captions_bold creates supported white bold uppercase text at 70% height with a dark pill", () => {
		const before = sampleTracks();
		const snapshot = canonicalJson(before);
		const after = stage({ tracks: before });
		const [element] = inserted({ tracks: after });
		expect(element.params.content).toBe("STOP SCROLLING");
		expect(element.params.fontFamily).toBe("Arial");
		expect(element.params.fontWeight).toBe("bold");
		expect(element.params.color).toBe("#ffffff");
		expect(element.params.fontSize).toBe(4.5);
		expect(element.params["transform.positionX"]).toBe(0);
		expect(element.params["transform.positionY"]).toBeCloseTo(384);
		expect(element.params["background.enabled"]).toBe(true);
		expect(element.params["background.color"]).toBe("#000000c7");
		const supported = new Set(getBuiltInElementParams({ type: "text" }).map((param) => param.key));
		expect(Object.keys(element.params).every((key) => supported.has(key))).toBe(true);
		expect(valueAt({ element, propertyPath: "transform.scaleX", seconds: 0 })).toBe(0.85);
		expect(valueAt({ element, propertyPath: "transform.scaleX", seconds: 0.12 })).toBe(1);
		expect(valueAt({ element, propertyPath: "opacity", seconds: 0 })).toBe(0);
		expect(valueAt({ element, propertyPath: "opacity", seconds: 0.12 })).toBe(1);
		expect(element.animations?.["transform.scaleX"]).toEqual(element.animations?.["transform.scaleY"]);
		expect(canonicalJson(before)).toBe(snapshot);
		expect(canonicalJson(stage({ tracks: before }))).toBe(canonicalJson(after));
	});

	test("hook_title is larger at upper third with default pop and 2–5 words", () => {
		const [element] = inserted({ tracks: stage({ operation: caption({ overrides: { style: { preset: "hook_title" } } }) }) });
		expect(element.params.fontSize).toBe(6);
		expect(element.params["transform.positionY"]).toBeCloseTo(-422.4);
		expect(valueAt({ element, propertyPath: "transform.scaleX", seconds: 0 })).toBe(0.85);
		expect(insertTextSchema.safeParse(caption({ overrides: { style: { preset: "hook_title" }, content: "One" } })).success).toBe(false);
		expect(insertTextSchema.safeParse(caption({ overrides: { style: { preset: "hook_title" }, content: "This title has far too many words" } })).success).toBe(false);
		const [wrapped] = inserted({ tracks: stage({ operation: caption({ overrides: { style: { preset: "hook_title" }, content: "Make every second count" } }) }) });
		expect(wrapped.params.content).toBe("MAKE EVERY\nSECOND COUNT");
		expect(wrapped.name).toBe("Make every second count");
		const [five] = inserted({ tracks: stage({ operation: caption({ overrides: { style: { preset: "hook_title" }, content: "Make every second count now" } }) }) });
		expect(five.params.content).toBe("MAKE EVERY\nSECOND COUNT\nNOW");
	});

	test("explicit style maps canvas fractions and alpha without invented renderer params", () => {
		const [element] = inserted({ tracks: stage({ operation: caption({ overrides: {
			style: { fontFamily: "Helvetica", fontSize: 5, fontWeight: "normal", color: "#123456", uppercase: false, alignment: "left", backgroundColor: "#112233", backgroundOpacity: 0.5, position: { x: 0.25, y: 0.6 } },
			animation: "none",
		} }) }) });
		expect(element.params).toMatchObject({
			content: "Stop scrolling", fontFamily: "Helvetica", fontSize: 5, fontWeight: "normal",
			color: "#123456", textAlign: "left", "background.color": "#11223380", "transform.positionX": -270,
		});
		expect(element.params["transform.positionY"]).toBeCloseTo(192);
		expect(element.animations).toBeUndefined();
	});

	test("fade and slide_up use real evaluator channels and respect short durations", () => {
		const [fade] = inserted({ tracks: stage({ operation: caption({ overrides: { animation: "fade", durationSeconds: 0.02 } }) }) });
		expect(Object.keys(fade.animations ?? {})).toEqual(["opacity"]);
		expect(valueAt({ element: fade, propertyPath: "opacity", seconds: 0.01 })).toBe(1);
		const [slide] = inserted({ tracks: stage({ operation: caption({ overrides: { animation: "slide_up" } }) }) });
		expect(valueAt({ element: slide, propertyPath: "transform.positionY", seconds: 0 })).toBeCloseTo(432);
		expect(valueAt({ element: slide, propertyPath: "transform.positionY", seconds: 0.12 })).toBeCloseTo(384);
		const [minimum] = inserted({ tracks: stage({ operation: caption({ overrides: { durationSeconds: 0.01 } }) }) });
		expect(valueAt({ element: minimum, propertyPath: "opacity", seconds: 0 })).toBe(0);
		expect(valueAt({ element: minimum, propertyPath: "opacity", seconds: 0.005 })).toBe(1);
		expect(mediaTimeFromSeconds({ seconds: 0.005 })).toBeGreaterThan(0);
	});

	test("omitted and new tracks reuse the one dedicated track, existing text tracks are supported", () => {
		const once = stage();
		const twice = stage({ tracks: once, index: 1, operation: caption({ overrides: { track: "new", startSeconds: 3 } }) });
		expect(twice.overlay.filter((track) => track.id === "captions")).toHaveLength(1);
		expect(inserted({ tracks: twice })).toHaveLength(2);
		const existing = stage({ operation: caption({ overrides: { track: "text" } }) });
		expect(existing.overlay).toHaveLength(1);
		expect(existing.overlay[0].elements).toHaveLength(2);
		expect(() => stage({ operation: caption({ overrides: { track: "main" } }) })).toThrow("not a text track");
		expect(() => stage({ operation: caption({ overrides: { track: "missing" } }) })).toThrow("No text track");
	});

	test("emphasis emits a second stacked coloured word with matching timing and entrance", () => {
		const operation = caption({ overrides: { emphasis: { word: "scrolling", color: "#ffff00" } } });
		const [base, accent] = inserted({ tracks: stage({ operation }) });
		expect(base.params.content).toBe("STOP SCROLLING");
		expect(accent.params.content).toBe("SCROLLING");
		expect(accent.params.color).toBe("#ffff00");
		expect(accent.startTime).toBe(base.startTime);
		expect(accent.duration).toBe(base.duration);
		expect(accent.params["transform.positionY"]).toBeLessThan(Number(base.params["transform.positionY"]));
		expect(valueAt({ element: accent, propertyPath: "opacity", seconds: 0.06 })).toBeCloseTo(0.5);
		expect(accent.id).not.toBe(base.id);
		expect(insertTextSchema.safeParse(caption({ overrides: { emphasis: { word: "missing", color: "#ffff00" } } })).success).toBe(false);
	});

	test("scene builder emits both simultaneous text nodes and the renderer preserves pill alpha", () => {
		const tracks = stage({ operation: caption({ overrides: { emphasis: { word: "scrolling", color: "#ffff00" } } }) });
		const scene = buildScene({ canvasSize: canvas, tracks, mediaAssets: [], duration: 12, background: { type: "color", color: "#ffffff" } });
		const captionNodes = scene.children.filter((node): node is TextNode => node instanceof TextNode && node.params.id.startsWith("agent_text_"));
		expect(captionNodes).toHaveLength(2);
		expect(captionNodes[0].params.startTime).toBe(captionNodes[1].params.startTime);
		expect(captionNodes[0].params.duration).toBe(captionNodes[1].params.duration);
		const allTextNodes = scene.children.filter((node): node is TextNode => node instanceof TextNode);
		expect(allTextNodes.map((node) => node.params.id)).toEqual(["t", "agent_text_0", "agent_text_0_emphasis"]);
		expect(tracks.overlay[0].id).toBe("captions");
		const backgroundColor = resolveColorAtTime({
			baseColor: String(captionNodes[0].params.params["background.color"]),
			animations: captionNodes[0].params.animations,
			propertyPath: "background.color",
			localTime: mediaTimeFromSeconds({ seconds: 1 }),
		});
		expect(backgroundColor).toBe("#000000c7");
		expect(parseColorToLinearRgba({ color: backgroundColor })?.a).toBeCloseTo(199 / 255);
	});

	test("element IDs avoid collisions and repeat deterministically", () => {
		const once = stage();
		const again = stage({ tracks: once });
		expect(inserted({ tracks: again }).map((element) => element.id)).toEqual(["agent_text_0", "agent_text_0_1"]);
		expect(canonicalJson(stage({ tracks: once }))).toBe(canonicalJson(again));
	});

	test("strict schema rejects unsupported keys and out-of-range values", () => {
		const invalid = [
			{ startSeconds: -1 }, { startSeconds: Infinity }, { durationSeconds: 0 }, { durationSeconds: 3601 },
			{ startSeconds: 86400 }, { content: " " }, { content: "x".repeat(1001) }, { animation: "bounce" },
			{ style: { fontSize: 31 } }, { style: { fontSize: 0 } }, { style: { position: { x: 1.1, y: 0.5 } } },
			{ style: { backgroundOpacity: -0.1 } }, { style: { backgroundOpacity: 1.1 } }, { style: { color: "red" } },
			{ style: { fontWeight: 700 } }, { style: { stroke: "#000000" } }, { style: { shadow: true } },
			{ style: { preset: "captions_bold", fontSize: 5 } }, { style: {} }, { unknown: true },
		];
		for (const overrides of invalid) {
			expect(insertTextSchema.safeParse({ ...caption(), ...overrides }).success).toBe(false);
		}
	});
});
