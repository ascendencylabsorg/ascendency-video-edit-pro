import type { TextRun } from "@/text/runs";
import type { SceneTracks, TextElement } from "@/timeline/types";
import { mediaTime, mediaTimeFromSeconds } from "@/wasm";
import type { InsertCaptionLineOperation } from "./caption-operation";
import { sliceAnimations } from "./cut-animations";
import { positionCaptionStates } from "./caption-position";
import { CAPTION_ACCENT, resolveTextStyle, TEXT_PRESETS } from "./text-presets";
import { stageInsertText } from "./text-staging";
import { StagingError } from "./stage";

const REVEAL_FADE_SECONDS = 0.07;
const REVEAL_FADE_OPACITY = 0.5;

/** Runs/appearance are not keyframable: consecutive full-phrase elements encode half-open word states. */
export function stageInsertCaptionLine({ tracks, operation, index, canvas, trackId }: {
	tracks: SceneTracks;
	operation: InsertCaptionLineOperation;
	index: number;
	canvas: { width: number; height: number };
	trackId: string;
}): SceneTracks {
	const style = resolveTextStyle({ style: operation.style });
	const highlight = {
		color: operation.highlight?.color ?? CAPTION_ACCENT,
		mode: operation.highlight?.mode ?? ("preset" in operation.style ? TEXT_PRESETS[operation.style.preset].highlightMode : "fill"),
	};
	const reveal = highlight.mode === "reveal";
	const words = operation.words.map((word) => ({
		...word, text: style.uppercase ? word.text.toUpperCase() : word.text,
		start: mediaTimeFromSeconds({ seconds: word.startSeconds }), end: mediaTimeFromSeconds({ seconds: word.endSeconds }),
	}));
	const start = words[0].start;
	const end = words.at(-1)!.end;
	// A revealed word fades in over two states (half, then full opacity) so it lands softly rather than snapping on.
	const fadeMid = (word: { start: number; end: number }) =>
		mediaTime({ ticks: Math.min(word.end, word.start + mediaTimeFromSeconds({ seconds: REVEAL_FADE_SECONDS })) });
	const boundaries = [...new Set(words.flatMap((word) => reveal ? [word.start, fadeMid(word), word.end] : [word.start, word.end]))]
		.sort((a, b) => a - b);
	const separator = (wordIndex: number) => (operation.words[wordIndex - 1]?.breakAfter ? "\n" : " ");
	const staged = stageInsertText({
		tracks, index, canvas, trackId,
		operation: {
			kind: "insert_text", content: words.map((word, wordIndex) => (wordIndex ? separator(wordIndex) : "") + word.text).join(""),
			startSeconds: operation.words[0].startSeconds,
			durationSeconds: operation.words.at(-1)!.endSeconds - operation.words[0].startSeconds,
			style: { ...style, position: operation.position ?? style.position },
			animation: operation.animation, track: operation.track, allowBannedFont: operation.allowBannedFont,
			...(operation.stroke ? { stroke: operation.stroke } : {}), ...(operation.shadow ? { shadow: operation.shadow } : {}),
		},
	});
	const destination = operation.track && operation.track !== "new" ? operation.track : trackId;
	const track = staged.overlay.find((candidate) => candidate.id === destination && candidate.type === "text")!;
	const base = track.elements.at(-1)!;
	if (base.type !== "text") throw new StagingError({ operationIndex: index, message: "Caption staging requires a text element" });
	const used = new Set([tracks.main, ...tracks.overlay, ...tracks.audio].flatMap((item) => item.elements.map((element) => element.id)));
	const elements = boundaries.slice(0, -1).map((time, stateIndex): TextElement => {
		let id = `${base.id}_word_${stateIndex}`;
		while (used.has(id)) id += "_";
		used.add(id);
		const runs = words.flatMap((word, wordIndex): TextRun[] => {
			const active = time >= word.start && time < word.end;
			const color = word.emphasis ?? (active && highlight.mode === "fill" ? highlight.color : undefined);
			const unspoken = operation.highlight?.revealOpacity ?? 0;
			const opacity = !reveal ? undefined : time < word.start ? unspoken
				: time < fadeMid(word) ? Math.max(unspoken, REVEAL_FADE_OPACITY) : undefined;
			const font = word.font ? {
				...(word.font.family ? { fontFamily: word.font.family } : {}),
				...(word.font.italic !== undefined ? { fontStyle: word.font.italic ? "italic" as const : "normal" as const } : {}),
				...(word.font.weight ? { fontWeight: word.font.weight } : {}),
				...(word.font.scale !== undefined ? { fontScale: word.font.scale } : {}),
			} : {};
			const run: TextRun = {
				text: word.text, ...(color ? { color } : {}), ...(opacity !== undefined ? { opacity } : {}), ...font,
				...(active && highlight.mode === "box" ? { backgroundColor: highlight.color } : {}),
				...(active && highlight.mode === "scale" ? { scale: 1.15 } : {}),
				...(highlight.mode === "scale" ? { scaleReserve: 1.15 } : {}),
			};
			return wordIndex ? [{ text: separator(wordIndex) }, run] : [run];
		});
		return {
			...base, id, startTime: time, duration: mediaTime({ ticks: boundaries[stateIndex + 1] - time }),
			params: { ...base.params, runs: JSON.stringify(runs) },
			animations: sliceAnimations({
				animations: base.animations, start: mediaTime({ ticks: time - start }),
				end: mediaTime({ ticks: boundaries[stateIndex + 1] - start }),
				duration: mediaTime({ ticks: end - start }), identity: id,
			}),
		};
	});
	const positioned = positionCaptionStates({ elements, operation, canvas, index });
	return {
		...staged,
		overlay: staged.overlay.map((candidate) => candidate.id === destination && candidate.type === "text"
			? { ...candidate, elements: [...candidate.elements.slice(0, -1), ...positioned] } : candidate),
	};
}
