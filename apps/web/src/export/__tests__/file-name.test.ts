import { describe, expect, test } from "bun:test";
import { exportFileBase } from "../file-name";

describe("exportFileBase", () => {
	test("uses the typed name when one is given", () => {
		expect(
			exportFileBase({ typed: "Gym reel", projectName: "My project" }),
		).toBe("Gym reel");
	});

	test("falls back to the project name when nothing is typed", () => {
		expect(exportFileBase({ typed: "", projectName: "My project" })).toBe(
			"My project",
		);
	});

	test("falls back to the project name when only whitespace is typed", () => {
		expect(exportFileBase({ typed: "   ", projectName: "My project" })).toBe(
			"My project",
		);
	});

	test("replaces characters that are invalid in file names", () => {
		expect(exportFileBase({ typed: "a/b:c", projectName: "My project" })).toBe(
			"a-b-c",
		);
	});

	test("falls back to timeline when both names are empty", () => {
		expect(exportFileBase({ typed: "", projectName: "" })).toBe("timeline");
	});
});
