import { buildEmphasisRuns } from "@/text/runs";
import type { ElementAnimations, ScalarChannel } from "@/animation/types";
import { buildDefaultParamValues, getBuiltInElementParams } from "@/params/registry";
import type { SceneTracks, TextElement } from "@/timeline/types";
import { mediaTimeFromSeconds, ZERO_MEDIA_TIME } from "@/wasm";
import { StagingError } from "./stage";
import type { InsertTextOperation } from "./text-operation";

type CanvasSize = { width: number; height: number };
type ExplicitStyle = Exclude<InsertTextOperation["style"], { preset: string }>;

/** Presets share the same real renderer parameters as manually styled text. */
function resolveStyle({ style }: { style: InsertTextOperation["style"] }): Required<ExplicitStyle> {
	const defaults: Required<ExplicitStyle> = {
		fontFamily: "Montserrat",
		fontSize: 4.5,
		fontWeight: "900",
		color: "#ffffff",
		uppercase: true,
		alignment: "center",
		backgroundColor: "#000000",
		backgroundOpacity: 0,
		position: { x: 0.5, y: 0.7 },
	};
	if ("preset" in style) {
		return style.preset === "hook_title"
			? { ...defaults, fontSize: 6, position: { x: 0.5, y: 0.28 } }
			: defaults;
	}
	return { ...defaults, ...style };
}

/** Pop settles in under three frames at 30 fps: quick enough to read as a snap, not a fade. */
const POP_SECONDS = 0.08;
const ENTRANCE_SECONDS = 0.12;

function entranceChannel({
	id,
	from,
	to,
	durationSeconds,
	settleSeconds = ENTRANCE_SECONDS,
}: {
	id: string;
	from: number;
	to: number;
	durationSeconds: number;
	settleSeconds?: number;
}): ScalarChannel {
	return {
		keys: [
			{ id: `${id}_in`, time: ZERO_MEDIA_TIME, value: from, segmentToNext: "linear", tangentMode: "auto" },
			{ id: `${id}_settled`, time: mediaTimeFromSeconds({ seconds: Math.min(settleSeconds, durationSeconds / 2) }), value: to, segmentToNext: "step", tangentMode: "auto" },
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
	// Pop scales in at full opacity. Fading from 0 left the first frame of every caption blank, so back-to-back
	// captions flickered at each change (seen in exports, 2 Dec 2026). Matching key IDs keep X/Y scale linked.
	const scale = entranceChannel({ id: `${id}_scale`, from: 0.8, to: 1, durationSeconds, settleSeconds: POP_SECONDS });
	return { "transform.scaleX": scale, "transform.scaleY": structuredClone(scale) };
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
}: {
	id: string;
	operation: InsertTextOperation;
	canvas: CanvasSize;
}): TextElement {
	const style = resolveStyle({ style: operation.style });
	const mainContent = layoutContent({ operation });
	const content = style.uppercase ? mainContent.toUpperCase() : mainContent;
	const emphasis = operation.emphasis ? (Array.isArray(operation.emphasis) ? operation.emphasis : [operation.emphasis]) : [];
	const runs = buildEmphasisRuns({ content, emphasis });
	const stroke = operation.stroke ?? { enabled: true, color: "#101010", width: 0.11 };
	const shadow = operation.shadow ?? { enabled: true, color: "#00000099", blur: 0.12, offsetX: 0, offsetY: 0.04 };
	const y = (style.position.y - 0.5) * canvas.height;
	const backgroundOpacity = operation.background?.opacity ?? (style.backgroundOpacity > 0 ? style.backgroundOpacity : 0.78);
	const backgroundAlpha = Math.round(backgroundOpacity * 255).toString(16).padStart(2, "0");
	return {
		id,
		type: "text",
		name: operation.content,
		startTime: mediaTimeFromSeconds({ seconds: operation.startSeconds }),
		duration: mediaTimeFromSeconds({ seconds: operation.durationSeconds }),
		trimStart: ZERO_MEDIA_TIME,
		trimEnd: ZERO_MEDIA_TIME,
		params: {
			...buildDefaultParamValues(getBuiltInElementParams({ type: "text" })),
			content,
			runs: JSON.stringify(runs),
			wrapWidth: Math.round(canvas.width * 0.84 / (style.fontSize * canvas.height / 90) * 10) / 10,
			"stroke.enabled": stroke.enabled,
			"stroke.color": stroke.color,
			"stroke.width": stroke.width,
			"shadow.enabled": shadow.enabled,
			"shadow.color": shadow.color,
			"shadow.blur": shadow.blur,
			"shadow.offsetX": shadow.offsetX,
			"shadow.offsetY": shadow.offsetY,
			fontFamily: style.fontFamily,
			fontSize: style.fontSize,
			fontWeight: style.fontWeight,
			color: style.color,
			textAlign: style.alignment,
			lineHeight: 1.2,
			"background.enabled": operation.background?.enabled ?? style.backgroundOpacity > 0,
			"background.color": `${operation.background?.color ?? style.backgroundColor}${backgroundAlpha}`,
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
