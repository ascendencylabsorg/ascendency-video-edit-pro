import { describe, expect, test } from "bun:test";
import {
	breakAtNearestSpace,
	unwrapLines,
	wrapToMaxChars,
} from "../line-break";

describe("breakAtNearestSpace", () => {
	test("breaks at the nearest space, ties going left", () => {
		// "hello big world": spaces at 5 and 9, both 2 away from 7.
		expect(breakAtNearestSpace({ text: "hello big world", at: 7 })).toBe(
			"hello\nbig world",
		);
	});

	test("breaks at the space closest to the index", () => {
		expect(breakAtNearestSpace({ text: "hello big world", at: 10 })).toBe(
			"hello big\nworld",
		);
	});

	test("returns text with no space unchanged", () => {
		expect(breakAtNearestSpace({ text: "helloworld", at: 5 })).toBe(
			"helloworld",
		);
	});

	test("never produces an empty line", () => {
		expect(breakAtNearestSpace({ text: " hello", at: 0 })).toBe(" hello");
		expect(breakAtNearestSpace({ text: "hello ", at: 5 })).toBe("hello ");
	});

	test("never doubles an existing newline", () => {
		expect(breakAtNearestSpace({ text: "hello \nworld", at: 6 })).toBe(
			"hello \nworld",
		);
	});
});

describe("wrapToMaxChars", () => {
	test("wraps greedily to the limit", () => {
		expect(
			wrapToMaxChars({ text: "the quick brown fox jumps", maxChars: 10 }),
		).toBe("the quick\nbrown fox\njumps");
	});

	test("keeps a word longer than the limit whole", () => {
		expect(wrapToMaxChars({ text: "abcdefghijklmno x", maxChars: 10 })).toBe(
			"abcdefghijklmno\nx",
		);
	});

	test("clamps maxChars up to 8", () => {
		expect(wrapToMaxChars({ text: "aaa bbb ccc", maxChars: 3 })).toBe(
			"aaa bbb\nccc",
		);
	});

	test("counts an emoji as one character", () => {
		expect(wrapToMaxChars({ text: "😀😀😀😀 😀😀😀😀", maxChars: 9 })).toBe(
			"😀😀😀😀 😀😀😀😀",
		);
	});

	test("collapses runs of spaces at the break", () => {
		expect(wrapToMaxChars({ text: "aaa   bbb", maxChars: 8 })).toBe("aaa bbb");
	});

	test("wraps each existing line separately", () => {
		expect(wrapToMaxChars({ text: "aaaa bbbb\ncccc dddd", maxChars: 9 })).toBe(
			"aaaa bbbb\ncccc dddd",
		);
	});
});

describe("unwrapLines", () => {
	test("joins lines with a single trimmed space", () => {
		expect(unwrapLines({ text: "a\n b \nc" })).toBe("a b c");
	});
});
