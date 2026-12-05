import { describe, expect, test } from "bun:test";
import { cursorForTool, nextTool } from "../canvas-tool";

describe("cursorForTool", () => {
	test("hand tool shows an open hand until the drag starts", () => {
		expect(cursorForTool({ tool: "hand", isPanning: false })).toBe("grab");
	});

	test("hand tool shows a closed hand while panning", () => {
		expect(cursorForTool({ tool: "hand", isPanning: true })).toBe("grabbing");
	});

	test("move tool keeps the default cursor even while panning", () => {
		expect(cursorForTool({ tool: "move", isPanning: false })).toBe("default");
		expect(cursorForTool({ tool: "move", isPanning: true })).toBe("default");
	});
});

describe("nextTool", () => {
	test("moves from move to hand", () => {
		expect(nextTool({ current: "move" })).toBe("hand");
	});

	test("moves from hand back to move", () => {
		expect(nextTool({ current: "hand" })).toBe("move");
	});
});
