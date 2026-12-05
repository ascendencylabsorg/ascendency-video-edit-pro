import { describe, expect, test } from "bun:test";
import { applyTextCase, readTextCase } from "../case";

describe("applyTextCase", () => {
	test("upper converts letters and keeps the rest", () => {
		expect(applyTextCase({ text: "Hello world", textCase: "upper" })).toBe(
			"HELLO WORLD",
		);
	});

	test("lower converts letters and keeps the rest", () => {
		expect(applyTextCase({ text: "NAD+ Boost", textCase: "lower" })).toBe(
			"nad+ boost",
		);
	});

	test("title capitalizes word starts", () => {
		expect(
			applyTextCase({ text: "the nad+ guide to sleep", textCase: "title" }),
		).toBe("The Nad+ Guide To Sleep");
	});

	test("title capitalizes after punctuation breaks", () => {
		expect(
			applyTextCase({ text: "o'neil re-up (part two)", textCase: "title" }),
		).toBe("O'Neil Re-Up (Part Two)");
	});

	test("title capitalizes after a semicolon", () => {
		expect(applyTextCase({ text: "hello; world", textCase: "title" })).toBe(
			"Hello; World",
		);
	});

	test("title capitalizes each line", () => {
		expect(
			applyTextCase({ text: "line one\nline two", textCase: "title" }),
		).toBe("Line One\nLine Two");
	});

	test("none returns the same string", () => {
		const text = "Hello world";
		expect(applyTextCase({ text, textCase: "none" })).toBe(text);
	});

	test("upper keeps characters whose conversion changes length", () => {
		expect(applyTextCase({ text: "Straße", textCase: "upper" })).toBe("STRAßE");
	});

	test("every value keeps character and code unit counts", () => {
		const text = "ﬁne ǅ ß İ";
		const codePoints = Array.from(text).length;
		for (const textCase of ["none", "upper", "lower", "title"] as const) {
			const result = applyTextCase({ text, textCase });
			expect(Array.from(result).length).toBe(codePoints);
			expect(result.length).toBe(text.length);
		}
	});
});

describe("readTextCase", () => {
	test("accepts known values", () => {
		expect(readTextCase({ value: "upper" })).toBe("upper");
	});

	test("falls back to none for non-strings", () => {
		expect(readTextCase({ value: 42 })).toBe("none");
	});

	test("falls back to none for unknown strings", () => {
		expect(readTextCase({ value: "bogus" })).toBe("none");
	});
});
