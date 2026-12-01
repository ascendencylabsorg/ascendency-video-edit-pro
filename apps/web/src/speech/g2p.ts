/**
 * Words to Kokoro phonemes, using the misaki pronunciation dictionaries (Apache-2.0, hexgrad/misaki) that Kokoro was
 * trained with. No eSpeak NG (GPL-3.0) is involved. Unknown words are split into known parts, or spelled out.
 */

export type Accent = "us" | "gb";
export type DictionaryEntry = string | Record<string, string | null>;
export type Dictionary = Record<string, DictionaryEntry>;
type Suffix = "s" | "ed" | "ing";

const PUNCTUATION = new Set([";", ":", ",", ".", "!", "?", "—", "…", '"', "(", ")", "“", "”"]);
const VOICELESS_FINAL = new Set(["p", "t", "k", "f", "θ"]);
const SIBILANT_FINAL = new Set(["s", "z", "ʃ", "ʒ", "ʧ", "ʤ"]);
const STRESS_MARKS = /[ˈˌ]/;
const MIN_PART_LENGTH = 3;

/** Splits text into word tokens and punctuation, keeping apostrophes and hyphens inside words. */
export function tokenize(text: string): string[] {
	return text.match(/[\p{L}\p{M}][\p{L}\p{M}'’-]*|[;:,.!?—…"()“”]/gu) ?? [];
}

function pickPronunciation(entry: DictionaryEntry | undefined): string | null {
	if (entry === undefined) return null;
	if (typeof entry === "string") return entry;
	return entry.DEFAULT ?? entry.None ?? Object.values(entry).find((v): v is string => typeof v === "string") ?? null;
}

export class Lexicon {
	private readonly entries: Dictionary;

	private readonly accent: Accent;

	constructor({ accent, dictionaries }: { accent: Accent; dictionaries: Dictionary[] }) {
		this.accent = accent;
		// Earlier dictionaries win: pass the higher-quality "gold" dictionary first.
		this.entries = Object.assign({}, ...[...dictionaries].reverse());
	}

	private lookupExact(word: string): string | null {
		return (
			pickPronunciation(this.entries[word]) ??
			pickPronunciation(this.entries[word.toLowerCase()]) ??
			pickPronunciation(this.entries[word.charAt(0).toUpperCase() + word.slice(1).toLowerCase()])
		);
	}

	private applySuffix({ phonemes, suffix }: { phonemes: string; suffix: Suffix }): string {
		const last = phonemes.at(-1) ?? "";
		const weak = this.accent === "us" ? "ᵻ" : "ɪ";
		if (suffix === "s") {
			if (SIBILANT_FINAL.has(last)) return `${phonemes}${weak}z`;
			return `${phonemes}${VOICELESS_FINAL.has(last) ? "s" : "z"}`;
		}
		if (suffix === "ed") {
			if (last === "t" || last === "d") return `${phonemes}${weak}d`;
			return `${phonemes}${VOICELESS_FINAL.has(last) || SIBILANT_FINAL.has(last) ? "t" : "d"}`;
		}
		return `${phonemes}ɪŋ`;
	}

	private withSuffix({ base, suffix }: { base: string; suffix: Suffix }): string | null {
		const phonemes = this.lookupExact(base);
		return phonemes ? this.applySuffix({ phonemes, suffix }) : null;
	}

	private lookupWithMorphology(word: string): string | null {
		const lower = word.toLowerCase();
		const possessive = lower.match(/^(.+?)['’]s$/);
		if (possessive) {
			const base = this.lookup(possessive[1]);
			return base ? this.applySuffix({ phonemes: base, suffix: "s" }) : null;
		}
		if (lower.endsWith("s")) {
			const plural =
				this.withSuffix({ base: lower.slice(0, -1), suffix: "s" }) ??
				(lower.endsWith("es") ? this.withSuffix({ base: lower.slice(0, -2), suffix: "s" }) : null) ??
				(lower.endsWith("ies") ? this.withSuffix({ base: `${lower.slice(0, -3)}y`, suffix: "s" }) : null);
			if (plural) return plural;
		}
		if (lower.endsWith("ed")) {
			const past = this.withSuffix({ base: lower.slice(0, -2), suffix: "ed" }) ?? this.withSuffix({ base: lower.slice(0, -1), suffix: "ed" });
			if (past) return past;
		}
		if (lower.endsWith("ing")) {
			const base = lower.slice(0, -3);
			const doubled = base.length > 2 && base.at(-1) === base.at(-2) ? base.slice(0, -1) : null;
			return this.withSuffix({ base: base, suffix: "ing" }) ?? this.withSuffix({ base: `${base}e`, suffix: "ing" }) ?? (doubled && this.withSuffix({ base: doubled, suffix: "ing" }));
		}
		return null;
	}

	/** Finds the longest known prefix whose remainder is also known: "voiceover" → "voice" + "over". */
	private lookupCompound(word: string): string | null {
		const lower = word.toLowerCase();
		for (let split = lower.length - MIN_PART_LENGTH; split >= MIN_PART_LENGTH; split -= 1) {
			const head = this.lookupExact(lower.slice(0, split));
			if (!head) continue;
			const tail = this.lookupExact(lower.slice(split)) ?? this.lookupWithMorphology(lower.slice(split));
			if (tail) return STRESS_MARKS.test(tail) && STRESS_MARKS.test(head) ? `${head}${tail.replace("ˈ", "ˌ")}` : `${head}${tail}`;
		}
		return null;
	}

	private spell(word: string): string {
		return [...word.toUpperCase()]
			.map((letter) => this.lookupExact(letter))
			.filter((p): p is string => Boolean(p))
			.join(" ");
	}

	/** Phonemes for one word, or null when the word cannot be pronounced at all. */
	lookup(word: string): string | null {
		if (word.toLowerCase() === "a") return "ɐ";
		const direct = this.lookupExact(word) ?? this.lookupWithMorphology(word);
		if (direct) return direct;
		if (word.includes("-")) {
			const parts = word.split("-").filter(Boolean).map((part) => this.lookup(part));
			if (parts.every(Boolean)) return parts.join(" ");
		}
		const isAcronym = word.length <= 5 && word === word.toUpperCase();
		if (isAcronym) return this.spell(word);
		return this.lookupCompound(word) ?? this.spell(word);
	}

	/** Phonemes for a sentence, with punctuation kept so the model pauses in the right places. */
	phonemize(text: string): string {
		const tokens = tokenize(text);
		let output = "";
		for (let i = 0; i < tokens.length; i += 1) {
			const token = tokens[i];
			if (PUNCTUATION.has(token)) {
				output = `${output.trimEnd()}${token} `;
				continue;
			}
			let phonemes = this.lookup(token);
			if (token.toLowerCase() === "the" && phonemes) {
				const next = tokens[i + 1];
				const nextStartsWithVowel = next ? /^[aeiou]/i.test(next) : false;
				phonemes = nextStartsWithVowel ? "ði" : "ðə";
			}
			if (phonemes) output += `${phonemes} `;
		}
		return output.trim();
	}
}
