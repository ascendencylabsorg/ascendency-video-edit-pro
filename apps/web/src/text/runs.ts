import { z } from "@/utils/zod";
import type { TextCanvasContext } from "./layout";

export const textRunsSchema = z.array(z.object({
	text: z.string().min(1).max(10_000),
	color: z.string().regex(/^#[0-9a-fA-F]{6}(?:[0-9a-fA-F]{2})?$/).optional(),
	backgroundColor: z.string().regex(/^#[0-9a-fA-F]{6}(?:[0-9a-fA-F]{2})?$/).optional(),
	scale: z.number().finite().min(1).max(1.5).optional(),
	scaleReserve: z.number().finite().min(1).max(1.5).optional(),
	// Fades fill, outline, shadow and background together; 0 keeps the word's space so later words never reflow.
	opacity: z.number().finite().min(0).max(1).optional(),
}).strict()).max(1_000);

export type TextRun = z.infer<typeof textRunsSchema>[number];

/** Empty means unstyled. Nonempty JSON must describe exactly the plain content. */
export function parseTextRuns({ value, content }: { value: unknown; content: string }): TextRun[] | null {
	if (value === "" || value === undefined) return [];
	if (typeof value !== "string" || value.length > 200_000) return null;
	try {
		const parsed = textRunsSchema.safeParse(JSON.parse(value));
		return parsed.success && parsed.data.map((run) => run.text).join("") === content ? parsed.data : null;
	} catch {
		return null;
	}
}

export function normalizeEmphasisWord({ word }: { word: string }): string {
	return word.toLocaleLowerCase("en-US").replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
}

export function buildEmphasisRuns({ content, emphasis }: {
	content: string;
	emphasis: Array<{ word: string; color: string }>;
}): TextRun[] {
	const colors = new Map(emphasis.map(({ word, color }) => [normalizeEmphasisWord({ word }), color]));
	return (content.match(/\s+|\S+/gu) ?? []).reduce<TextRun[]>((runs, text) => {
		const color = colors.get(normalizeEmphasisWord({ word: text }));
		const last = runs.at(-1);
		return last && last.color === color
			? [...runs.slice(0, -1), { ...last, text: last.text + text }]
			: [...runs, color ? { text, color } : { text }];
	}, []);
}

export interface TextLine {
	text: string;
	start: number;
}

/** Preserve source offsets, including explicit newlines and discarded wrap spaces. */
export function wrapTextLines({ content, maxWidth, ctx, measure }: {
	content: string;
	maxWidth: number;
	ctx: TextCanvasContext;
	measure?: (line: TextLine) => number;
}): TextLine[] {
	const lines: TextLine[] = [];
	let paragraphStart = 0;
	for (const paragraph of content.split("\n")) {
		let start = 0;
		let end = 0;
		for (const token of paragraph.match(/\s+|\S+/gu) ?? []) {
			if (maxWidth > 0 && token.trim() && end > start &&
				(measure?.({ text: paragraph.slice(start, end + token.length), start: paragraphStart + start }) ??
					ctx.measureText(paragraph.slice(start, end + token.length)).width) > maxWidth) {
				lines.push({ text: paragraph.slice(start, end).trimEnd(), start: paragraphStart + start });
				start = end;
			}
			end += token.length;
		}
		lines.push({ text: paragraph.slice(start), start: paragraphStart + start });
		paragraphStart += paragraph.length + 1;
	}
	return lines;
}

export function sliceLineRuns({ line, runs }: { line: TextLine; runs: TextRun[] }): TextRun[] {
	let offset = 0;
	return runs.flatMap((run) => {
		const start = Math.max(offset, line.start);
		const end = Math.min(offset + run.text.length, line.start + line.text.length);
		const result = end > start ? [{ ...run, text: run.text.slice(start - offset, end - offset) }] : [];
		offset += run.text.length;
		return result;
	});
}
