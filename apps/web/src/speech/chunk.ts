/** Kokoro reads at most 510 phoneme tokens per pass; we stay below that with room for the start and end tokens. */
export const MAX_PHONEMES_PER_CHUNK = 480;

/** Splits a script into sentences, keeping the closing punctuation with each one. */
export function splitSentences(text: string): string[] {
	return (text.match(/[^.!?…\n]+[.!?…]*["”)]?|\n+/g) ?? [])
		.map((sentence) => sentence.trim())
		.filter((sentence) => sentence.length > 0);
}

/**
 * Breaks a phoneme string into pieces the model can take in one pass. Prefers to break after punctuation, then at
 * a space, and only cuts mid-word when a single word is longer than the limit.
 */
export function chunkPhonemes({
	phonemes,
	limit = MAX_PHONEMES_PER_CHUNK,
}: {
	phonemes: string;
	limit?: number;
}): string[] {
	const chunks: string[] = [];
	let rest = phonemes.trim();
	while ([...rest].length > limit) {
		const chars = [...rest];
		const window = chars.slice(0, limit).join("");
		const punctuationBreak = Math.max(...[",", ";", ":", "—", "."].map((mark) => window.lastIndexOf(`${mark} `)));
		const spaceBreak = window.lastIndexOf(" ");
		const cut = punctuationBreak > limit / 3 ? punctuationBreak + 1 : spaceBreak > 0 ? spaceBreak : window.length;
		chunks.push(window.slice(0, cut).trim());
		rest = rest.slice(cut).trim();
	}
	if (rest) chunks.push(rest);
	return chunks;
}
