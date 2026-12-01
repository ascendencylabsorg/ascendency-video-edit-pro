/**
 * Text clean-up before pronunciation: quotes, abbreviations, money, times, years and numbers become words the
 * dictionary can look up. The rules follow kokoro-js (Apache-2.0, hexgrad/kokoro), adapted to spell numbers out
 * as words because this project does not use eSpeak NG. See NOTICE.
 */

const ONES = [
	"zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten",
	"eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen",
];
const TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
const SCALES = ["", "thousand", "million", "billion", "trillion"];
const MAX_SPOKEN_INTEGER = 999_999_999_999_999;

function underThousandToWords(value: number): string {
	const hundreds = Math.floor(value / 100);
	const rest = value % 100;
	const parts: string[] = [];
	if (hundreds > 0) parts.push(`${ONES[hundreds]} hundred`);
	if (rest > 0) {
		if (hundreds > 0) parts.push("and");
		if (rest < 20) parts.push(ONES[rest]);
		else {
			const tens = TENS[Math.floor(rest / 10)];
			parts.push(rest % 10 === 0 ? tens : `${tens} ${ONES[rest % 10]}`);
		}
	}
	return parts.join(" ");
}

/** 1234 → "one thousand two hundred and thirty four". Numbers beyond the trillions are read digit by digit. */
export function integerToWords(value: number): string {
	if (!Number.isSafeInteger(value) || value < 0 || value > MAX_SPOKEN_INTEGER) {
		return String(value).split("").map((digit) => ONES[Number(digit)] ?? digit).join(" ");
	}
	if (value < 20) return ONES[value];
	const groups: string[] = [];
	let remaining = value;
	let scale = 0;
	while (remaining > 0) {
		const group = remaining % 1000;
		if (group > 0) {
			const words = underThousandToWords(group);
			groups.unshift(SCALES[scale] ? `${words} ${SCALES[scale]}` : words);
		}
		remaining = Math.floor(remaining / 1000);
		scale += 1;
	}
	return groups.join(" ");
}

const ORDINAL_IRREGULAR: Record<string, string> = {
	one: "first", two: "second", three: "third", five: "fifth", eight: "eighth", nine: "ninth", twelve: "twelfth",
};

/** 21 → "twenty first". */
export function ordinalToWords(value: number): string {
	const words = integerToWords(value).split(" ");
	const last = words.at(-1) ?? "";
	const ordinal = ORDINAL_IRREGULAR[last] ?? (last.endsWith("y") ? `${last.slice(0, -1)}ieth` : `${last}th`);
	return [...words.slice(0, -1), ordinal].join(" ");
}

/** "1999" → "nineteen ninety nine", "2005" → "two thousand and five", "1900" → "nineteen hundred". */
export function yearToWords(value: number): string {
	if (value === 2000) return "two thousand";
	if (value > 2000 && value < 2010) return `two thousand and ${ONES[value % 10]}`;
	const left = Math.floor(value / 100);
	const right = value % 100;
	if (right === 0) return `${integerToWords(left)} hundred`;
	if (right < 10) return `${integerToWords(left)} oh ${integerToWords(right)}`;
	return `${integerToWords(left)} ${integerToWords(right)}`;
}

function digitsToWords(digits: string): string {
	return digits.split("").map((digit) => ONES[Number(digit)]).join(" ");
}

function moneyToWords({ symbol, amount }: { symbol: string; amount: string }): string {
	const [whole, fraction = ""] = amount.split(".");
	const isDollar = symbol === "$";
	const isEuro = symbol === "€";
	const unit = isDollar ? "dollar" : isEuro ? "euro" : "pound";
	const wholeValue = Number(whole);
	const parts = [`${integerToWords(wholeValue)} ${unit}${wholeValue === 1 ? "" : "s"}`];
	const cents = Number(fraction.padEnd(2, "0").slice(0, 2));
	if (cents > 0) {
		const coin = isDollar || isEuro ? (cents === 1 ? "cent" : "cents") : cents === 1 ? "penny" : "pence";
		parts.push(`and ${integerToWords(cents)} ${coin}`);
	}
	return parts.join(" ");
}

function timeToWords({ hours, minutes }: { hours: number; minutes: number }): string {
	if (minutes === 0) return `${integerToWords(hours)} o'clock`;
	if (minutes < 10) return `${integerToWords(hours)} oh ${integerToWords(minutes)}`;
	return `${integerToWords(hours)} ${integerToWords(minutes)}`;
}

/** Turns written text into speakable words. Pure and deterministic, so it is unit tested directly. */
export function normalizeText(input: string): string {
	return (
		input
			// Quotes, brackets and full-width punctuation
			.replace(/[‘’]/g, "'")
			.replace(/[«»“”]/g, '"')
			.replace(/[（(]/g, "(")
			.replace(/[）)]/g, ")")
			.replace(/、|，/g, ", ")
			.replace(/。/g, ". ")
			.replace(/！/g, "! ")
			.replace(/？/g, "? ")
			.replace(/[：]/g, ": ")
			.replace(/[；]/g, "; ")
			// Abbreviations
			.replace(/\bDr\.(?= [A-Z])/g, "Doctor")
			.replace(/\bMr\.(?=\s)/g, "Mister")
			.replace(/\bMrs\.(?=\s)/g, "Missus")
			.replace(/\bMs\.(?=\s)/g, "Miss")
			.replace(/\bSt\.(?= [A-Z])/g, "Saint")
			.replace(/\betc\.(?! [A-Z])/gi, "etcetera")
			.replace(/&/g, " and ")
			.replace(/%/g, " percent")
			// Money: £5, $3.50, €10
			.replace(/([$£€])(\d[\d,]*(?:\.\d{1,2})?)/g, (_, symbol: string, amount: string) =>
				moneyToWords({ symbol, amount: amount.replace(/,/g, "") }),
			)
			// Times: 9:30, 12:05
			.replace(/\b([01]?\d|2[0-3]):([0-5]\d)\b/g, (_, h: string, m: string) => timeToWords({ hours: Number(h), minutes: Number(m) }))
			// Thousands separators
			.replace(/(?<=\d),(?=\d{3}\b)/g, "")
			// Ranges: 5-10
			.replace(/(?<=\d)\s*[-–]\s*(?=\d)/g, " to ")
			// Ordinals: 1st, 22nd, 3rd, 4th
			.replace(/\b(\d+)(?:st|nd|rd|th)\b/gi, (_, n: string) => ordinalToWords(Number(n)))
			// Years: 1999, 2026, 1990s
			.replace(/\b(1[1-9]\d\d|20\d\d)(s?)\b/g, (_, year: string, plural: string) => {
				const words = yearToWords(Number(year));
				return plural ? `${words.replace(/y$/, "ie")}s` : words;
			})
			// Decimals: 3.14
			.replace(/\b(\d+)\.(\d+)\b/g, (_, whole: string, fraction: string) =>
				`${integerToWords(Number(whole))} point ${digitsToWords(fraction)}`,
			)
			// Remaining whole numbers
			.replace(/\b\d+\b/g, (n: string) => integerToWords(Number(n)))
			// Whitespace
			.replace(/[^\S\n]+/g, " ")
			.trim()
	);
}
