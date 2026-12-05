/**
 * Filler-word detection for edit-by-transcript.
 *
 * Pure: given the words a transcription produced, it says which indices are
 * filler so the transcript tab can strike them through for review. Nothing
 * here cuts anything — the existing Cut button still does that.
 */

export const SINGLE_FILLERS = [
	"um",
	"umm",
	"uh",
	"uhh",
	"uhm",
	"er",
	"erm",
	"ah",
	"hmm",
	"mm",
] as const;

export const PHRASE_FILLERS = [
	["you", "know"],
	["i", "mean"],
	["sort", "of"],
	["kind", "of"],
] as const;

const SINGLE_FILLER_SET = new Set<string>(SINGLE_FILLERS);

/** Lower-case, trimmed, with leading and trailing punctuation/symbols removed. */
export function normaliseWord({ text }: { text: string }): string {
	return text
		.trim()
		.toLowerCase()
		.replace(/^[\p{P}\p{S}]+|[\p{P}\p{S}]+$/gu, "");
}

/** True when the word's own text ends with a comma, e.g. " like,". */
function endsWithComma({ text }: { text: string }): boolean {
	return text.trim().endsWith(",");
}

/** True when the word's text opens with a comma, e.g. " , so". */
function startsWithComma({ text }: { text: string }): boolean {
	return text.trimStart().startsWith(",");
}

/**
 * Ascending, unique indices of the filler words in `words`.
 *
 * "like" is only a filler when it is comma-marked — either it ends with a comma
 * (" like,") or the word straight after it starts with one ("like" " , so").
 * Plain "I like it" is left alone. Phrases are only matched when asked for.
 */
export function findFillerIndices({
	words,
	includePhrases = false,
}: {
	words: { text: string }[];
	includePhrases?: boolean;
}): number[] {
	const found = new Set<number>();

	for (const [index, word] of words.entries()) {
		const normalised = normaliseWord({ text: word.text });
		if (SINGLE_FILLER_SET.has(normalised)) {
			found.add(index);
			continue;
		}
		if (normalised !== "like") continue;

		const next = words[index + 1];
		if (
			endsWithComma({ text: word.text }) ||
			(next !== undefined && startsWithComma({ text: next.text }))
		) {
			found.add(index);
		}
	}

	if (includePhrases) {
		for (let index = 0; index + 1 < words.length; index += 1) {
			const head = words[index];
			const tail = words[index + 1];
			if (!head || !tail) continue;

			const first = normaliseWord({ text: head.text });
			const second = normaliseWord({ text: tail.text });
			const isPhrase = PHRASE_FILLERS.some(
				([phraseHead, phraseTail]) =>
					phraseHead === first && phraseTail === second,
			);
			if (isPhrase) {
				found.add(index);
				found.add(index + 1);
			}
		}
	}

	return [...found].sort((left, right) => left - right);
}
