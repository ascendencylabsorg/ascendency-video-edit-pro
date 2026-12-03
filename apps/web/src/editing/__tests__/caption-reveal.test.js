import { describe, expect, test } from "bun:test";
import { insertCaptionLineSchema } from "../caption-operation";
import { stagePlan } from "../stage";
import { mediaTimeFromSeconds } from "@/wasm";
import { sampleTracks } from "./fixtures";

// Captions-app cards (Chris's India story, Oct 2026): two lines, words land as they are spoken, keywords in one colour.
const canvas = { width: 1080, height: 1920 };
const card = ({ overrides = {} } = {}) => insertCaptionLineSchema.parse({
	kind: "insert_caption_line",
	words: [
		{ text: "Earlier", startSeconds: 1, endSeconds: 1.4, emphasis: "#FF453A" },
		{ text: "this", startSeconds: 1.4, endSeconds: 1.6, breakAfter: true },
		{ text: "year,", startSeconds: 1.6, endSeconds: 2 },
	],
	style: { fontFamily: "Archivo", fontSize: 3, alignment: "left", uppercase: false, position: { x: 0.3, y: 0.7 } },
	highlight: { mode: "reveal" }, animation: "none", ...overrides,
});
const elementsOf = (operation) => stagePlan({ tracks: sampleTracks(), canvas, operations: [operation] }).overlay[0].elements;
const at = (elements, seconds) => {
	const time = mediaTimeFromSeconds({ seconds });
	return elements.find((element) => element.startTime <= time && element.startTime + element.duration > time);
};
const runsAt = (elements, seconds) => JSON.parse(at(elements, seconds).params.runs).filter((run) => run.text.trim());

describe("reveal captions", () => {
	test("the card's full text is laid out from the start, with the line break where the card breaks", () => {
		const elements = elementsOf(card());
		for (const element of elements) expect(element.params.content).toBe("Earlier this\nyear,");
		expect(JSON.parse(elements[0].params.runs).map((run) => run.text).join("")).toBe("Earlier this\nyear,");
	});

	test("a word is invisible before it is spoken, half-faded for its first 70 ms, then fully on and stays on", () => {
		const elements = elementsOf(card());
		const opacity = (seconds, word) => runsAt(elements, seconds).find((run) => run.text === word).opacity;
		expect(opacity(1.01, "Earlier")).toBe(0.5);
		expect(opacity(1.01, "this")).toBe(0);
		expect(opacity(1.01, "year,")).toBe(0);
		expect(opacity(1.2, "Earlier")).toBeUndefined();
		expect(opacity(1.42, "this")).toBe(0.5);
		expect(opacity(1.9, "Earlier")).toBeUndefined();
		expect(opacity(1.9, "this")).toBeUndefined();
		expect(opacity(1.9, "year,")).toBeUndefined();
	});

	test("reveal adds no spoken-word highlight colour; emphasis keywords keep their colour", () => {
		const elements = elementsOf(card());
		const runs = runsAt(elements, 1.9);
		expect(runs.find((run) => run.text === "Earlier").color).toBe("#FF453A");
		expect(runs.find((run) => run.text === "year,").color).toBeUndefined();
	});

	test("existing highlight modes still need no colour argument to be supplied", () => {
		expect(() => card({ overrides: { highlight: { mode: "fill" } } })).not.toThrow();
	});
});

describe("caption outline and shadow", () => {
	test("a card can drop the outline and use a soft shadow instead", () => {
		const elements = elementsOf(card({ overrides: {
			stroke: { enabled: false, color: "#000000", width: 0 },
			shadow: { enabled: true, color: "#000000B3", blur: 0.35, offsetX: 0, offsetY: 0.06 },
		} }));
		for (const element of elements) {
			expect(element.params["stroke.enabled"]).toBe(false);
			expect(element.params["shadow.enabled"]).toBe(true);
			expect(element.params["shadow.blur"]).toBe(0.35);
		}
	});
});
