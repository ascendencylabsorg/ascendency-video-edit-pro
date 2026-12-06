/**
 * Turning a highlight of a long video into a short.
 *
 * The cut is not the whole job: a short is upright. CapCut's "long video to
 * shorts" hands back a 9:16 clip, and so does Shotcut's "export the range as its
 * own project" once the project's aspect preset is 9:16 — the preset is the
 * same command, only run by hand. Here the rule is the shorter side of the
 * canvas becomes the width and the height follows 9:16, so 1920 x 1080 and
 * 3840 x 2160 both land on a 1080-wide and 2160-wide short and a canvas that is
 * already upright is left alone.
 *
 * `buildShortCommand` is the whole edit: the same cut "Keep only this" makes,
 * plus the 9:16 canvas in one batch, so a single Undo puts the long video back —
 * the auto-editor / Shotcut idea of exporting a range as its own project, done
 * as an undoable edit on the open project. The canvas goes through
 * `UpdateProjectSettingsCommand`, the command the aspect-preset buttons in
 * Project settings run.
 */
import { BatchCommand, type Command } from "@/commands";
import { UpdateProjectSettingsCommand } from "@/commands/project/update-project-settings";
import { RemoveSilencesCommand } from "@/commands/timeline/element/remove-silences";
import type { TCanvasSize } from "@/project/types";
import { planTranscriptCut } from "@/transcript-edit/word-cuts";
import { toggleRange } from "@/transcript-edit/words";
import type { TranscriptionWord } from "@/transcription/types";
import type { FrameRate } from "opencut-wasm";
import type { Highlight } from "./highlights";

/** The upright canvas a short is made in: 9:16, no wider than the source. */
export function shortCanvasSize({
	canvas,
}: {
	canvas: TCanvasSize;
}): TCanvasSize {
	const width = Math.min(canvas.width, canvas.height);
	return { width, height: Math.round((width * 16) / 9) };
}

/** Already 9:16, so making a short only has to cut. */
export function isUpright({ canvas }: { canvas: TCanvasSize }): boolean {
	return canvas.height * 9 === canvas.width * 16;
}

/** Every word index outside the highlight: what "keep only" marks. */
export function wordsOutsideHighlight({
	highlight,
	wordCount,
}: {
	highlight: Highlight;
	wordCount: number;
}): Set<number> {
	let next = new Set<number>();

	if (highlight.firstWordIndex > 0) {
		next = toggleRange({
			deleted: next,
			from: 0,
			to: highlight.firstWordIndex - 1,
		});
	}
	if (highlight.lastWordIndex < wordCount - 1) {
		next = toggleRange({
			deleted: next,
			from: highlight.lastWordIndex + 1,
			to: wordCount - 1,
		});
	}

	return next;
}

/** Just enough of a clip to plan a cut against it. */
interface ShortClip {
	id: string;
	startTime: number;
	duration: number;
	trimStart: number;
	retime?: { rate?: number };
}

/**
 * The cut that leaves only the highlight, plus the upright canvas it needs to
 * be a short. One command, so Undo restores the cut and the canvas together; a
 * canvas that is already 9:16 is skipped and the cut is the whole change.
 */
export function buildShortCommand({
	highlight,
	words,
	clip,
	trackId,
	fps,
	canvas,
}: {
	highlight: Highlight;
	words: TranscriptionWord[];
	clip: ShortClip;
	trackId: string;
	fps: FrameRate;
	canvas: TCanvasSize;
}): Command {
	const plan = planTranscriptCut({
		words,
		deleted: wordsOutsideHighlight({ highlight, wordCount: words.length }),
		element: clip,
		fps,
	});

	const cut = new RemoveSilencesCommand({
		trackId,
		elementId: clip.id,
		keep: plan.keep,
		ripple: true,
	});

	if (isUpright({ canvas })) return cut;

	return new BatchCommand([
		cut,
		new UpdateProjectSettingsCommand({
			canvasSize: shortCanvasSize({ canvas }),
		}),
	]);
}
