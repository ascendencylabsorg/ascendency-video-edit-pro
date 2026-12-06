import { describe, expect, test } from "bun:test";
import { defaultProjectName } from "../default-name";

describe("default project name", () => {
	test("is the creation time, zero-padded, with a dot before the minutes", () => {
		expect(defaultProjectName({ at: new Date(2026, 11, 5, 18, 42) })).toBe(
			"Project 2026-12-05 18.42",
		);
	});

	test("pads a single-digit month, day, hour and minute", () => {
		expect(defaultProjectName({ at: new Date(2027, 0, 3, 9, 5) })).toBe(
			"Project 2027-01-03 09.05",
		);
	});
});
