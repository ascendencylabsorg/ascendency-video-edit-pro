export const TEXT_CASE_VALUES = ["none", "upper", "lower", "title"] as const;
export type TextCase = (typeof TEXT_CASE_VALUES)[number];

const TITLE_CASE_BREAKS = new Set(["-", "(", '"', "'", "/", ";"]);
const LETTER_PATTERN = /\p{L}/u;
const WHITESPACE_PATTERN = /\s/u;

export function readTextCase({ value }: { value: unknown }): TextCase {
	if (
		value === "none" ||
		value === "upper" ||
		value === "lower" ||
		value === "title"
	) {
		return value;
	}
	return "none";
}

function convertChar({
	char,
	convert,
}: {
	char: string;
	convert: (value: string) => string;
}): string {
	const converted = convert(char);
	return Array.from(converted).length === Array.from(char).length &&
		converted.length === char.length
		? converted
		: char;
}

export function applyTextCase({
	text,
	textCase,
}: {
	text: string;
	textCase: TextCase;
}): string {
	if (textCase === "none") {
		return text;
	}

	const chars = Array.from(text);
	let previous: string | undefined;
	let result = "";

	for (const char of chars) {
		if (textCase === "upper") {
			result += convertChar({
				char,
				convert: (value) => value.toLocaleUpperCase(),
			});
		} else if (textCase === "lower") {
			result += convertChar({
				char,
				convert: (value) => value.toLocaleLowerCase(),
			});
		} else {
			const startsWord =
				previous === undefined ||
				WHITESPACE_PATTERN.test(previous) ||
				TITLE_CASE_BREAKS.has(previous);
			const convert =
				LETTER_PATTERN.test(char) && startsWord
					? (value: string) => value.toLocaleUpperCase()
					: (value: string) => value.toLocaleLowerCase();
			result += LETTER_PATTERN.test(char)
				? convertChar({ char, convert })
				: char;
		}
		previous = char;
	}

	return result;
}
