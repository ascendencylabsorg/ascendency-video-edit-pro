import type { ElementAnimations, ScalarChannel } from "@/animation/types";
import { buildDefaultParamValues, getBuiltInElementParams } from "@/params/registry";
import type { SceneTracks, TextElement } from "@/timeline/types";
import { mediaTimeFromSeconds, ZERO_MEDIA_TIME } from "@/wasm";
import { StagingError } from "./stage";
import type { InsertTextOperation } from "./text-operation";

type CanvasSize = { width: number; height: number };
type ExplicitStyle = Exclude<InsertTextOperation["style"], { preset: string }>;

/** Text is plain in the renderer; uppercase is a content transform, never an invented param. */
function resolveStyle({ style }: { style: InsertTextOperation["style"] }): Required<ExplicitStyle> {
	const defaults: Required<ExplicitStyle> = {
		fontFamily: "Arial",
		fontSize: 4.5,
		fontWeight: "bold",
		color: "#ffffff",
		uppercase: true,
		alignment: "center",
		backgroundColor: "#000000",
		backgroundOpacity: 0.78,
		position: { x: 0.5, y: 0.7 },
	};
	if ("preset" in style) {
		return style.preset === "hook_title"
			? { ...defaults, fontSize: 6, position: { x: 0.5, y: 0.28 } }
			: defaults;
	}
	return { ...defaults, ...style };
}

function entranceChannel({
	id,
	from,
	to,
	durationSeconds,
}: {
	id: string;
	from: number;
	to: number;
	durationSeconds: number;
}): ScalarChannel {
	return {
		keys: [
			{ id: `${id}_in`, time: ZERO_MEDIA_TIME, value: from, segmentToNext: "linear", tangentMode: "auto" },
			{ id: `${id}_settled`, time: mediaTimeFromSeconds({ seconds: Math.min(0.12, durationSeconds / 2) }), value: to, segmentToNext: "step", tangentMode: "auto" },
		],
		extrapolation: { before: "hold", after: "hold" },
	};
}

function textAnimations({
	id,
	animation,
	durationSeconds,
	y,
	canvas,
}: {
	id: string;
	animation: NonNullable<InsertTextOperation["animation"]>;
	durationSeconds: number;
	y: number;
	canvas: CanvasSize;
}): ElementAnimations | undefined {
	if (animation === "none") return undefined;
	const opacity = entranceChannel({ id: `${id}_opacity`, from: 0, to: 1, durationSeconds });
	if (animation === "fade") return { opacity };
	if (animation === "slide_up") {
		return {
			opacity,
			"transform.positionY": entranceChannel({ id: `${id}_positionY`, from: y + canvas.height * 0.025, to: y, durationSeconds }),
		};
	}
	// Matching key IDs keep the editor's grouped X/Y scale control linked.
	const scale = entranceChannel({ id: `${id}_scale`, from: 0.85, to: 1, durationSeconds });
	return { opacity, "transform.scaleX": scale, "transform.scaleY": structuredClone(scale) };
}

function nextElementId({ tracks, prefix }: { tracks: SceneTracks; prefix: string }): string {
	const used = new Set([tracks.main, ...tracks.overlay, ...tracks.audio].flatMap((track) => track.elements.map((element) => element.id)));
	let id = prefix;
	let suffix = 1;
	while (used.has(id)) id = `${prefix}_${suffix++}`;
	return id;
}

function layoutContent({ operation }: { operation: InsertTextOperation }): string {
	if (!("preset" in operation.style) || operation.style.preset !== "hook_title") return operation.content;
	const words = operation.content.split(/\s+/);
	const lines: string[] = [];
	for (let index = 0; index < words.length; index += 2) lines.push(words.slice(index, index + 2).join(" "));
	return lines.join("\n");
}

function buildText({
	id,
	operation,
	canvas,
	emphasis = false,
}: {
	id: string;
	operation: InsertTextOperation;
	canvas: CanvasSize;
	emphasis?: boolean;
}): TextElement {
	const style = resolveStyle({ style: operation.style });
	const mainContent = layoutContent({ operation });
	const content = emphasis && operation.emphasis ? operation.emphasis.word : mainContent;
	// A separate coloured word line sits above the full caption. It repeats the word
	// deliberately; the plain-text renderer cannot colour a word within a text run.
	const lineOffset = emphasis ? style.fontSize / 90 * (1.5 + (mainContent.split("\n").length - 1) * 0.6) : 0;
	const y = (Math.max(0, style.position.y - lineOffset) - 0.5) * canvas.height;
	const backgroundAlpha = Math.round(style.backgroundOpacity * 255).toString(16).padStart(2, "0");
	return {
		id,
		type: "text",
		name: emphasis ? `Emphasis: ${content}` : operation.content,
		startTime: mediaTimeFromSeconds({ seconds: operation.startSeconds }),
		duration: mediaTimeFromSeconds({ seconds: operation.durationSeconds }),
		trimStart: ZERO_MEDIA_TIME,
		trimEnd: ZERO_MEDIA_TIME,
		params: {
			...buildDefaultParamValues(getBuiltInElementParams({ type: "text" })),
			content: style.uppercase ? content.toUpperCase() : content,
			fontFamily: style.fontFamily,
			fontSize: style.fontSize,
			fontWeight: style.fontWeight,
			color: emphasis && operation.emphasis ? operation.emphasis.color : style.color,
			textAlign: style.alignment,
			lineHeight: 1.2,
			"background.enabled": style.backgroundOpacity > 0,
			"background.color": `${style.backgroundColor}${backgroundAlpha}`,
			"background.cornerRadius": 70,
			"background.paddingX": 36,
			"background.paddingY": 20,
			"transform.positionX": (style.position.x - 0.5) * canvas.width,
			"transform.positionY": y,
			"transform.scaleX": 1,
			"transform.scaleY": 1,
			opacity: 1,
		},
		animations: textAnimations({ id, animation: operation.animation ?? "pop", durationSeconds: operation.durationSeconds, y, canvas }),
	};
}

/** Pure, repeatable insertion. The caller allocates one dedicated track ID per staged plan. */
export function stageInsertText({
	tracks,
	operation,
	index,
	canvas,
	trackId,
}: {
	tracks: SceneTracks;
	operation: InsertTextOperation;
	index: number;
	canvas: CanvasSize;
	trackId: string;
}): SceneTracks {
	const destination = operation.track && operation.track !== "new" ? operation.track : trackId;
	const existing = [tracks.main, ...tracks.overlay, ...tracks.audio].find((track) => track.id === destination);
	if (existing && existing.type !== "text") {
		throw new StagingError({ operationIndex: index, message: `Track ${destination} is not a text track` });
	}
	if (!existing && operation.track && operation.track !== "new") {
		throw new StagingError({ operationIndex: index, message: `No text track ${destination}` });
	}
	const id = nextElementId({ tracks, prefix: `agent_text_${index}` });
	const elements = [buildText({ id, operation, canvas })];
	if (operation.emphasis) {
		const emphasisId = nextElementId({ tracks, prefix: `${id}_emphasis` });
		elements.push(buildText({ id: emphasisId, operation, canvas, emphasis: true }));
	}
	if (existing) {
		return {
			...tracks,
			overlay: tracks.overlay.map((track) => track.id === destination && track.type === "text"
				? { ...track, elements: [...track.elements, ...elements] }
				: track),
		};
	}
	return {
		...tracks,
		// Overlay index zero is topmost: the scene builder reverses tracks for painting.
		overlay: [{ id: destination, type: "text", name: "Agent captions", hidden: false, elements }, ...tracks.overlay],
	};
}
