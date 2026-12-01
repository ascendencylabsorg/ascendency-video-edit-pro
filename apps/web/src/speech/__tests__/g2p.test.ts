import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Lexicon, tokenize, type Dictionary } from "@/speech/g2p";

const FIXTURE: Dictionary = {
	A: "ˈA",
	B: "bˈi",
	C: "sˈi",
	I: "ˈI",
	cat: "kˈæt",
	dog: "dˈɔɡ",
	bus: "bˈʌs",
	walk: "wˈɔk",
	jump: "ʤˈʌmp",
	want: "wˈɑnt",
	voice: "vˈYs",
	over: "ˈOvəɹ",
	read: { DEFAULT: "ɹˈid", VBD: "ɹˈɛd" },
	Chris: "kɹˈɪs",
	the: "ði",
	hello: "həlˈO",
};

const lexicon = new Lexicon({ accent: "us", dictionaries: [FIXTURE] });

describe("tokenize", () => {
	test("keeps words with apostrophes and hyphens, and punctuation as tokens", () => {
		expect(tokenize("Chris's well-known cat, hello!")).toEqual(["Chris's", "well-known", "cat", ",", "hello", "!"]);
	});
});

describe("Lexicon.lookup", () => {
	test("dictionary words, case-insensitively, and the default of multi-sense entries", () => {
		expect(lexicon.lookup("cat")).toBe("kˈæt");
		expect(lexicon.lookup("CAT")).toBe("kˈæt");
		expect(lexicon.lookup("chris")).toBe("kɹˈɪs");
		expect(lexicon.lookup("read")).toBe("ɹˈid");
	});

	test("plurals and possessives follow the final sound", () => {
		expect(lexicon.lookup("cats")).toBe("kˈæts");
		expect(lexicon.lookup("dogs")).toBe("dˈɔɡz");
		expect(lexicon.lookup("buses")).toBe("bˈʌsᵻz");
		expect(lexicon.lookup("Chris's")).toBe("kɹˈɪsᵻz");
	});

	test("past tense and -ing", () => {
		expect(lexicon.lookup("walked")).toBe("wˈɔkt");
		expect(lexicon.lookup("wanted")).toBe("wˈɑntᵻd");
		expect(lexicon.lookup("jumping")).toBe("ʤˈʌmpɪŋ");
	});

	test("unknown compounds are built from known parts", () => {
		expect(lexicon.lookup("voiceover")).toBe("vˈYsˌOvəɹ");
	});

	test("acronyms and hopeless words are spelled out", () => {
		expect(lexicon.lookup("ABC")).toBe("ˈA bˈi sˈi");
		expect(lexicon.lookup("a")).toBe("ɐ");
	});
});

describe("Lexicon.phonemize", () => {
	test("keeps punctuation for pauses and adjusts 'the' before vowels", () => {
		expect(lexicon.phonemize("Hello, the cat.")).toBe("həlˈO, ðə kˈæt.");
		expect(lexicon.phonemize("the over")).toBe("ði ˈOvəɹ");
	});
});

describe("with the real dictionaries", () => {
	const dataDir = join(import.meta.dir, "../../../public/speech");
	const load = (name: string): Dictionary => JSON.parse(readFileSync(join(dataDir, `${name}.json`), "utf8"));
	const us = new Lexicon({ accent: "us", dictionaries: [load("us_gold"), load("us_silver")] });
	const gb = new Lexicon({ accent: "gb", dictionaries: [load("gb_gold"), load("gb_silver")] });

	test("every word of a typical script is pronounced, in the right accent", () => {
		const script = "Welcome back to the gym. Today we're training legs, and it's going to be tough.";
		const tokens = tokenize(script).filter((token) => /\p{L}/u.test(token));
		for (const word of tokens) expect(us.lookup(word)).toBeTruthy();
		expect(us.lookup("tomato")).not.toBe(gb.lookup("tomato"));
	});
});
