/**
 * Caption translation.
 *
 * Pure: no DOM, no store, no model. The caller supplies a `translate` that
 * turns a batch of lines into the same number of translated lines, so this
 * module stays testable without a network call. Timing and every other field
 * of each caption are left exactly as they were.
 */

export interface TargetLanguage {
	code: string;
	label: string;
	/** Helsinki-NLP OPUS-MT model on Hugging Face, run in the browser. */
	model: string;
}

export const TARGET_LANGUAGES: readonly TargetLanguage[] = [
	{ code: "es", label: "Spanish", model: "Xenova/opus-mt-en-es" },
	{ code: "fr", label: "French", model: "Xenova/opus-mt-en-fr" },
	{ code: "de", label: "German", model: "Xenova/opus-mt-en-de" },
	{ code: "it", label: "Italian", model: "Xenova/opus-mt-en-it" },
	{ code: "zh", label: "Chinese", model: "Xenova/opus-mt-en-zh" },
	{ code: "hi", label: "Hindi", model: "Xenova/opus-mt-en-hi" },
	{ code: "ar", label: "Arabic", model: "Xenova/opus-mt-en-ar" },
];

export const DEFAULT_TARGET_LANGUAGE_CODE = "es";

const DEFAULT_BATCH_SIZE = 16;

export type CaptionTranslate = (texts: string[]) => Promise<string[]>;

export const WRONG_LINE_COUNT_ERROR =
	"translation returned the wrong number of lines";

export async function translateCaptions<T extends { text: string }>({
	captions,
	translate,
	batchSize = DEFAULT_BATCH_SIZE,
}: {
	captions: readonly T[];
	translate: CaptionTranslate;
	batchSize?: number;
}): Promise<T[]> {
	const size = Math.max(1, Math.floor(batchSize));
	const result = captions.map((caption) => ({ ...caption }));

	const pending: { index: number; text: string }[] = [];
	captions.forEach((caption, index) => {
		if (caption.text.trim().length > 0) {
			pending.push({ index, text: caption.text });
		}
	});

	for (let from = 0; from < pending.length; from += size) {
		const batch = pending.slice(from, from + size);
		const translated = await translate(batch.map((item) => item.text));

		if (translated.length !== batch.length) {
			throw new Error(WRONG_LINE_COUNT_ERROR);
		}

		batch.forEach((item, offset) => {
			result[item.index] = { ...result[item.index], text: translated[offset] };
		});
	}

	return result;
}
