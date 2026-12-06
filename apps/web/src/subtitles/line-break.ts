const MIN_MAX_CHARS = 8;
const MAX_MAX_CHARS = 80;

function clampMaxChars({ maxChars }: { maxChars: number }): number {
	if (!Number.isFinite(maxChars)) {
		return MAX_MAX_CHARS;
	}

	return Math.min(Math.max(Math.round(maxChars), MIN_MAX_CHARS), MAX_MAX_CHARS);
}

function charCount({ value }: { value: string }): number {
	return Array.from(value).length;
}

/**
 * Replaces the space nearest to `at` with a newline. Ties go to the
 * left-most space. Spaces that would start or end the text with an empty
 * line, or that already sit next to a newline, are ignored.
 */
export function breakAtNearestSpace({
	text,
	at,
}: {
	text: string;
	at: number;
}): string {
	const candidates: number[] = [];

	for (let index = 0; index < text.length; index += 1) {
		if (text[index] !== " ") {
			continue;
		}
		if (index === 0 || index === text.length - 1) {
			continue;
		}
		if (text[index - 1] === "\n" || text[index + 1] === "\n") {
			continue;
		}
		candidates.push(index);
	}

	if (candidates.length === 0) {
		return text;
	}

	const target = Number.isFinite(at) ? at : 0;
	let best = candidates[0] ?? -1;
	for (const index of candidates) {
		if (Math.abs(index - target) < Math.abs(best - target)) {
			best = index;
		}
	}

	return `${text.slice(0, best)}\n${text.slice(best + 1)}`;
}

function wrapLine({ line, limit }: { line: string; limit: number }): string {
	const words = line.split(/\s+/).filter((word) => word.length > 0);
	if (words.length === 0) {
		return "";
	}

	const lines: string[] = [];
	let current = "";

	for (const word of words) {
		if (current === "") {
			current = word;
			continue;
		}

		const candidate = `${current} ${word}`;
		if (charCount({ value: candidate }) <= limit) {
			current = candidate;
			continue;
		}

		lines.push(current);
		current = word;
	}

	lines.push(current);
	return lines.join("\n");
}

/**
 * Greedy word wrap of each existing line to at most `maxChars` characters
 * (emoji count as one). Words longer than the limit stay whole on their own
 * line. `maxChars` is clamped to 8..80.
 */
export function wrapToMaxChars({
	text,
	maxChars,
}: {
	text: string;
	maxChars: number;
}): string {
	const limit = clampMaxChars({ maxChars });

	return text
		.split("\n")
		.map((line) => wrapLine({ line, limit }))
		.join("\n");
}

/** Joins every line into one, trimming each line and dropping blanks. */
export function unwrapLines({ text }: { text: string }): string {
	return text
		.split("\n")
		.map((line) => line.trim())
		.filter((line) => line.length > 0)
		.join(" ");
}
