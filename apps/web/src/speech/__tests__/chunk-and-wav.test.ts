import { describe, expect, test } from "bun:test";
import { chunkPhonemes, splitSentences } from "@/speech/chunk";
import { encodeWav, joinWithSilence } from "@/speech/wav";

describe("splitSentences", () => {
	test("splits on sentence ends and keeps the punctuation", () => {
		expect(splitSentences("One. Two? Three! Four…")).toEqual(["One.", "Two?", "Three!", "Four…"]);
		expect(splitSentences('He said "go." Then left')).toEqual(['He said "go."', "Then left"]);
	});
});

describe("chunkPhonemes", () => {
	test("leaves short input whole", () => {
		expect(chunkPhonemes({ phonemes: "həlˈO wˈɜɹld." })).toEqual(["həlˈO wˈɜɹld."]);
	});

	test("never exceeds the limit and prefers punctuation breaks", () => {
		const text = `${"ab ".repeat(20)}cd, ${"ef ".repeat(20)}`;
		const chunks = chunkPhonemes({ phonemes: text, limit: 70 });
		for (const chunk of chunks) expect([...chunk].length).toBeLessThanOrEqual(70);
		expect(chunks[0].endsWith(",")).toBe(true);
		expect(chunks.join(" ").replace(/\s+/g, " ")).toBe(text.trim().replace(/\s+/g, " "));
	});

	test("cuts a single over-long word rather than looping", () => {
		expect(chunkPhonemes({ phonemes: "x".repeat(25), limit: 10 })).toEqual(["xxxxxxxxxx", "xxxxxxxxxx", "xxxxx"]);
	});
});

describe("audio", () => {
	test("joins segments with the requested silence", () => {
		const joined = joinWithSilence({
			segments: [new Float32Array([0.5, 0.5]), new Float32Array([0.25])],
			sampleRate: 10,
			gapSeconds: 0.2,
		});
		expect(Array.from(joined)).toEqual([0.5, 0.5, 0, 0, 0.25]);
	});

	test("writes a valid 16-bit mono WAV header and clamps samples", () => {
		const buffer = encodeWav({ samples: new Float32Array([0, 1, -1, 2]), sampleRate: 24000 });
		const view = new DataView(buffer);
		const text = (offset: number) => String.fromCharCode(...new Uint8Array(buffer, offset, 4));
		expect(text(0)).toBe("RIFF");
		expect(text(8)).toBe("WAVE");
		expect(view.getUint16(22, true)).toBe(1);
		expect(view.getUint32(24, true)).toBe(24000);
		expect(view.getUint32(40, true)).toBe(8);
		expect(view.getInt16(46, true)).toBe(32767);
		expect(view.getInt16(48, true)).toBe(-32768);
		expect(view.getInt16(50, true)).toBe(32767);
	});
});
