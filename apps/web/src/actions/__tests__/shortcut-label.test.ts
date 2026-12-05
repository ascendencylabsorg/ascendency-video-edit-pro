import { describe, expect, test } from "bun:test";
import { formatShortcutKey, tooltipWithShortcut } from "../shortcut-label";

const macKeys = { specialKey: "⌘", alternateKey: "⌥" };

describe("formatShortcutKey", () => {
	test("replaces ctrl with the platform key and upper-cases the letter", () => {
		expect(formatShortcutKey({ key: "ctrl+b", ...macKeys })).toBe("⌘+B");
	});

	test("keeps modifier order and title-cases shift", () => {
		expect(formatShortcutKey({ key: "ctrl+shift+z", ...macKeys })).toBe(
			"⌘+Shift+Z",
		);
	});

	test("renders named keys", () => {
		expect(formatShortcutKey({ key: "space", ...macKeys })).toBe("Space");
		expect(formatShortcutKey({ key: "left", ...macKeys })).toBe("←");
	});

	test("upper-cases plain single letters", () => {
		expect(formatShortcutKey({ key: "s", ...macKeys })).toBe("S");
	});
});

describe("tooltipWithShortcut", () => {
	test("returns the label when there is no shortcut", () => {
		expect(tooltipWithShortcut({ label: "Split element", keys: [] })).toBe(
			"Split element",
		);
	});

	test("appends the first formatted key", () => {
		expect(
			tooltipWithShortcut({ label: "Split element", keys: ["s", "ctrl+b"] }),
		).toBe("Split element (S)");
	});
});
