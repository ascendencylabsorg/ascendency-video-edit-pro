/**
 * Keep the leading part of `text` for a typewriter reveal.
 *
 * The prefix is measured in code points (`Array.from`), so surrogate pairs never
 * split. Emoji modifier sequences such as "👍🏽" therefore advance one code point
 * at a time, which is what "👍🏽ok" at 34% -> "👍🏽" requires; `Intl.Segmenter`
 * would merge that sequence into one cluster and reveal an extra character.
 * Newlines count as one unit and are kept.
 */
export function revealText({
	text,
	percent,
}: {
	text: string;
	percent: number;
}): string {
	const clamped = Number.isNaN(percent)
		? 100
		: Math.min(100, Math.max(0, percent));
	if (clamped >= 100) {
		return text;
	}

	const units = Array.from(text);
	const kept = Math.ceil((units.length * clamped) / 100);
	return units.slice(0, kept).join("");
}
