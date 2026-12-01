import { describe, expect, test } from "bun:test";
import { integerToWords, normalizeText, ordinalToWords, yearToWords } from "@/speech/normalize";

describe("integerToWords", () => {
	test("reads small, round and large numbers", () => {
		expect(integerToWords(0)).toBe("zero");
		expect(integerToWords(13)).toBe("thirteen");
		expect(integerToWords(40)).toBe("forty");
		expect(integerToWords(105)).toBe("one hundred and five");
		expect(integerToWords(1234)).toBe("one thousand two hundred and thirty four");
		expect(integerToWords(2_000_000)).toBe("two million");
	});

	test("reads numbers too large to say as digits", () => {
		expect(integerToWords(1e16)).toBe("one zero zero zero zero zero zero zero zero zero zero zero zero zero zero zero zero");
	});
});

describe("ordinals and years", () => {
	test("ordinals", () => {
		expect(ordinalToWords(1)).toBe("first");
		expect(ordinalToWords(22)).toBe("twenty second");
		expect(ordinalToWords(30)).toBe("thirtieth");
		expect(ordinalToWords(12)).toBe("twelfth");
	});

	test("years are read the way people say them", () => {
		expect(yearToWords(1999)).toBe("nineteen ninety nine");
		expect(yearToWords(2005)).toBe("two thousand and five");
		expect(yearToWords(1900)).toBe("nineteen hundred");
		expect(yearToWords(2026)).toBe("twenty twenty six");
		expect(yearToWords(1905)).toBe("nineteen oh five");
	});
});

describe("normalizeText", () => {
	test("money, times, percentages and ranges", () => {
		expect(normalizeText("It costs £5.50")).toBe("It costs five pounds and fifty pence");
		expect(normalizeText("$1")).toBe("one dollar");
		expect(normalizeText("Train at 9:05")).toBe("Train at nine oh five");
		expect(normalizeText("Up 20%")).toBe("Up twenty percent");
		expect(normalizeText("3-5 sets")).toBe("three to five sets");
	});

	test("ordinals, years, decades, decimals and thousands separators", () => {
		expect(normalizeText("the 3rd rep")).toBe("the third rep");
		expect(normalizeText("in 1999")).toBe("in nineteen ninety nine");
		expect(normalizeText("the 1990s")).toBe("the nineteen nineties");
		expect(normalizeText("pi is 3.14")).toBe("pi is three point one four");
		expect(normalizeText("12,500 people")).toBe("twelve thousand five hundred people");
	});

	test("abbreviations and quotes", () => {
		expect(normalizeText("Mr. Smith met Dr. Jones")).toBe("Mister Smith met Doctor Jones");
		expect(normalizeText("“Hello”")).toBe('"Hello"');
		expect(normalizeText("salt & pepper")).toBe("salt and pepper");
	});
});
