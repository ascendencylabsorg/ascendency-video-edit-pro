import { describe, expect, test } from "bun:test";
import { editorToolHref, toolFromSearch, toolToTab } from "../tool-link";

describe("toolToTab", () => {
	test("maps a tool name to its tab", () => {
		expect(toolToTab({ tool: "captions" })).toBe("captions");
	});

	test("trims and lower-cases the name", () => {
		expect(toolToTab({ tool: " Subtitles " })).toBe("captions");
	});

	test("maps filters to effects", () => {
		expect(toolToTab({ tool: "filters" })).toBe("effects");
	});

	test("maps text-to-speech to voice", () => {
		expect(toolToTab({ tool: "text-to-speech" })).toBe("voice");
	});

	test("maps color to adjustment", () => {
		expect(toolToTab({ tool: "color" })).toBe("adjustment");
	});

	test("accepts any tab name as it is", () => {
		expect(toolToTab({ tool: "settings" })).toBe("settings");
	});

	test("gives null for a name that means no tab", () => {
		expect(toolToTab({ tool: "nonsense" })).toBeNull();
	});

	test("gives null for an empty name", () => {
		expect(toolToTab({ tool: "" })).toBeNull();
	});
});

describe("editorToolHref", () => {
	test("adds the canonical tab for the tool", () => {
		expect(editorToolHref({ projectId: "abc-123", tool: "subtitles" })).toBe(
			"/editor?project=abc-123&tool=captions",
		);
	});

	test("leaves the tool out when it means no tab", () => {
		expect(editorToolHref({ projectId: "abc-123", tool: "nonsense" })).toBe(
			"/editor?project=abc-123",
		);
	});

	test("encodes characters that would break the URL", () => {
		expect(editorToolHref({ projectId: "a b" })).toBe("/editor?project=a%20b");
	});
});

describe("toolFromSearch", () => {
	test("reads the tool from the query string", () => {
		expect(toolFromSearch({ search: "?project=x&tool=effects" })).toBe(
			"effects",
		);
	});

	test("gives null when the query string names no tool", () => {
		expect(toolFromSearch({ search: "?project=x" })).toBeNull();
	});
});
