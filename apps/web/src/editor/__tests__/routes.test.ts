import { describe, expect, test } from "bun:test";
import { editorHref } from "../routes";

describe("editorHref", () => {
	test("puts the project id in the query string", () => {
		expect(editorHref("abc-123")).toBe("/editor?project=abc-123");
	});

	test("encodes characters that would break the URL", () => {
		expect(editorHref("a b/c?d&e")).toBe("/editor?project=a%20b%2Fc%3Fd%26e");
	});
});
