import { describe, expect, test } from "bun:test";
import { isAction, isActionWithOptionalArgs } from "../guards";
import { isShortcutKey } from "../keybinding";

describe("isShortcutKey", () => {
	test("accepts single keys", () => {
		for (const key of ["s", "0", "space", "escape", "left", "/", "?"]) {
			expect(isShortcutKey(key)).toBe(true);
		}
	});

	test("accepts every supported modifier combination", () => {
		for (const mod of [
			"ctrl",
			"alt",
			"shift",
			"ctrl+shift",
			"alt+shift",
			"ctrl+alt",
			"ctrl+alt+shift",
		]) {
			expect(isShortcutKey(`${mod}+s`)).toBe(true);
		}
	});

	test("rejects unknown keys, unknown modifiers and malformed strings", () => {
		for (const bad of [
			"",
			"+",
			"ctrl+",
			"+s",
			"meta+s",
			"shift+ctrl+s",
			"ctrl+ctrl+s",
			"f13",
			"S",
			"ctrl+S",
		]) {
			expect(isShortcutKey(bad)).toBe(false);
		}
	});
});

describe("isActionWithOptionalArgs", () => {
	test("accepts actions without arguments", () => {
		expect(isActionWithOptionalArgs("toggle-play")).toBe(true);
	});

	test("accepts actions whose arguments are optional", () => {
		expect(isActionWithOptionalArgs("seek-forward")).toBe(true);
	});

	test("rejects actions that require arguments", () => {
		expect(isActionWithOptionalArgs("remove-media-asset")).toBe(false);
		expect(isActionWithOptionalArgs("remove-media-assets")).toBe(false);
	});

	test("rejects unknown actions and inherited object keys", () => {
		expect(isActionWithOptionalArgs("not-an-action")).toBe(false);
		expect(isAction("toString")).toBe(false);
		expect(isAction("__proto__")).toBe(false);
	});
});
