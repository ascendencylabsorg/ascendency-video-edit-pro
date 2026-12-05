import { getElementParams } from "@/params/registry";
import { getParamNumericRange } from "@/params";
import type { SceneTracks, TimelineElement } from "@/timeline/types";
import { findLook } from "@/colour/looks";
import { canonicalJson, isPlainRecord } from "./revision";
import type { EditOperation } from "./operations";
import { ASPECT_LABELS, PROTECTION_ASPECTS, ROLE_LABELS, type ProtectionAspect } from "./protection";
import { allTracks, findElement } from "./stage";
import { mediaTimeFromSeconds } from "@/wasm";
import { hasLinkedScale } from "./punch-staging";
import { mediaInsertionProblem, type StagingMedia } from "./media-staging";

export type IssueCode =
	| "stale_revision"
	| "unknown_target"
	| "unsupported_target"
	| "unknown_look"
	| "unknown_param"
	| "invalid_param"
	| "protection_violation"
	| "role_violation";

export interface ValidationIssue {
	code: IssueCode;
	message: string;
	operationIndex?: number;
	elementId?: string;
}

const WORD_KEYS = new Set(["content"]);
const AUDIO_KEYS = new Set(["volume", "muted"]);

function checkParam({ element, key, value }: { element: TimelineElement; key: string; value: unknown }): string | null {
	const definition = getElementParams({ element }).find((candidate) => candidate.key === key);
	if (!definition) return `"${key}" is not a property of a ${element.type} element`;
	if (definition.type === "number") {
		if (typeof value !== "number") return `"${key}" must be a number`;
		const range = getParamNumericRange({ param: definition }) ?? {};
		const min = range.min ?? Number.NEGATIVE_INFINITY;
		if (value < min || (range.max !== undefined && value > range.max)) {
			return `"${key}" must be between ${min} and ${range.max ?? "∞"}`;
		}
		return null;
	}
	if (definition.type === "boolean") return typeof value === "boolean" ? null : `"${key}" must be true or false`;
	if (typeof value !== "string") return `"${key}" must be text`;
	if (definition.type === "select" && !definition.options.some((option) => option.value === value)) {
		return `"${value}" is not an option for "${key}"`;
	}
	return null;
}

/** Checks each operation against the element it targets, before staging. */
export function validateOperations({
	tracks,
	operations,
	...media
}: {
	tracks: SceneTracks;
	operations: readonly EditOperation[];
} & StagingMedia): ValidationIssue[] {
	const issues: ValidationIssue[] = [];
	const sequenceEnd = Math.max(0, ...allTracks(tracks).flatMap((track) => track.elements.map((element) => element.startTime + element.duration)));
	operations.forEach((operation, operationIndex) => {
		if (operation.kind === "move_range") {
			if (mediaTimeFromSeconds({ seconds: Math.max(operation.endSeconds, operation.toSeconds) }) > sequenceEnd) {
				issues.push({ code: "invalid_param", message: "Move range and destination must fit the original timeline", operationIndex });
			}
			return;
		}
		if (operation.kind === "cut_range") {
			if ((operation.jCutSeconds ?? 0) > 0) {
				issues.push({ code: "unsupported_target", message: "J-cuts are not supported yet; use audioCrossfadeSeconds and omit jCutSeconds", operationIndex });
			}
			if (mediaTimeFromSeconds({ seconds: operation.endSeconds }) > sequenceEnd) {
				issues.push({ code: "invalid_param", message: "Cut extends beyond the original timeline", operationIndex });
			}
			return;
		}
		if (operation.kind === "insert_media") {
			const problem = mediaInsertionProblem({ tracks, operation, ...media });
			if (problem) issues.push({ code: "invalid_param", message: problem, operationIndex });
			return;
		}
		if (operation.kind === "insert_text" || operation.kind === "insert_caption_line") {
			if (operation.track && operation.track !== "new" && !tracks.overlay.some((track) => track.id === operation.track && track.type === "text")) {
				issues.push({ code: "unknown_target", message: "Insert text requires an existing text track or 'new'", operationIndex });
			}
			return;
		}
		const located = findElement({ tracks, ...operation.target });
		const elementId = operation.target.elementId;
		if (!located) {
			issues.push({ code: "unknown_target", message: `There is no element ${elementId} on that track`, operationIndex, elementId });
			return;
		}
		const { element } = located;
		if (operation.kind === "duck_music") {
			if (element.type !== "audio") issues.push({ code: "unsupported_target", message: "Ducking requires an audio element", operationIndex, elementId });
			return;
		}
		if (operation.kind === "set_background") {
			if (element.type !== "video") {
				issues.push({ code: "unsupported_target", message: "Background separation requires a video element", operationIndex, elementId });
			}
			return;
		}
		if (operation.kind === "punch_in") {
			if (element.type !== "video") issues.push({ code: "unsupported_target", message: "Punch-ins require a video element", operationIndex, elementId });
			else if (!hasLinkedScale({ element })) issues.push({ code: "unsupported_target", message: "Punch-ins require matching X/Y scale and animation curves; link the scales first", operationIndex, elementId });
			const start = mediaTimeFromSeconds({ seconds: operation.startSeconds });
			const end = start + mediaTimeFromSeconds({ seconds: operation.durationSeconds });
			if (start < element.startTime || end > element.startTime + element.duration) {
				issues.push({ code: "invalid_param", message: "Punch-in span must fit inside the target video", operationIndex, elementId });
			}
			return;
		}
		if (operation.kind === "apply_look" || operation.kind === "remove_look") {
			if (element.type !== "video" && element.type !== "image") {
				issues.push({
					code: "unsupported_target",
					message: `Looks grade footage only; "${element.name}" is a ${element.type} element`,
					operationIndex,
					elementId,
				});
			}
			if (operation.kind === "apply_look" && !findLook({ id: operation.look.id, version: operation.look.version })) {
				issues.push({ code: "unknown_look", message: `No registered look "${operation.look.id}" v${operation.look.version}`, operationIndex, elementId });
			}
			return;
		}
		for (const [key, value] of Object.entries(operation.params)) {
			const problem = checkParam({ element, key, value });
			if (problem) issues.push({ code: problem.includes("not a property") ? "unknown_param" : "invalid_param", message: problem, operationIndex, elementId });
		}
	});
	return issues;
}

function fieldsOf(element: TimelineElement): Record<string, unknown> {
	return isPlainRecord(element) ? element : {};
}

function mediaFingerprint(element: TimelineElement): string {
	const record = fieldsOf(element);
	return canonicalJson([element.type, record.mediaId, record.sourceType, record.sourceUrl]);
}

function splitParams(element: TimelineElement): { words: unknown; audio: unknown; visual: unknown } {
	const words: Record<string, unknown> = {};
	const audio: Record<string, unknown> = {};
	const visual: Record<string, unknown> = {};
	for (const [key, value] of Object.entries(element.params)) {
		if (WORD_KEYS.has(key)) words[key] = value;
		else if (AUDIO_KEYS.has(key)) audio[key] = value;
		else visual[key] = value;
	}
	return { words, audio, visual };
}

/** The part of an element each protection aspect covers, as comparable text. */
export function aspectState({ element, aspect }: { element: TimelineElement; aspect: ProtectionAspect }): string {
	const record = fieldsOf(element);
	const params = splitParams(element);
	if (aspect === "media") return mediaFingerprint(element);
	if (aspect === "timing") {
		return canonicalJson([element.startTime, element.duration, element.trimStart, element.trimEnd, record.retime ?? null]);
	}
	if (aspect === "words") return canonicalJson(params.words);
	if (aspect === "audio") return canonicalJson([params.audio, record.isSourceAudioEnabled ?? null, element.animations?.volume ?? null, element.animations?.muted ?? null]);
	const visualAnimations = element.animations
		? Object.fromEntries(Object.entries(element.animations).filter(([key]) => !AUDIO_KEYS.has(key)))
		: null;
	return canonicalJson([params.visual, record.effects ?? [], record.masks ?? [], visualAnimations && Object.keys(visualAnimations).length ? visualAnimations : null, record.hidden ?? null]);
}

/**
 * What the containing track does to an element: a hidden track hides its picture and a muted track silences it, so
 * hiding, muting or moving protected material onto such a track changes what the film shows and sounds like.
 */
function trackEffects(tracks: SceneTracks): Map<string, { hidden: boolean; muted: boolean }> {
	const effects = new Map<string, { hidden: boolean; muted: boolean }>();
	for (const track of allTracks(tracks)) {
		const state = { hidden: "hidden" in track && track.hidden === true, muted: "muted" in track && track.muted === true };
		for (const element of track.elements) effects.set(element.id, state);
	}
	return effects;
}

function elementEnd(element: TimelineElement): number {
	return element.startTime + element.duration;
}

/**
 * Compares every protected element in the base project with the staged result. This runs on the outcome, not on the
 * operation list, so no combination of operations can change a protected aspect unnoticed.
 */
export function validateProtection({
	before, after, protectCutTiming = false,
}: { before: SceneTracks; after: SceneTracks; protectCutTiming?: boolean }): ValidationIssue[] {
	const issues: ValidationIssue[] = [];
	const afterElements = new Map(allTracks(after).flatMap((track) => track.elements.map((element) => [element.id, element] as const)));
	const sequenceEnd = Math.max(0, ...allTracks(after).flatMap((track) => track.elements.map(elementEnd)));
	const beforeTrackEffects = trackEffects(before);
	const afterTrackEffects = trackEffects(after);

	for (const track of allTracks(before)) {
		for (const element of track.elements) {
			const protection = element.protection;
			if (!protection) continue;
			const staged = afterElements.get(element.id);
			const label = protection.role ? `the protected ${ROLE_LABELS[protection.role].toLowerCase()} "${element.name}"` : `protected "${element.name}"`;
			if (!staged) {
				issues.push({ code: "protection_violation", message: `This would remove ${label}`, elementId: element.id });
				continue;
			}
			// A cut or move may not split/move any protected element, even with its timing lock off.
			// Duplicating protection onto a split fragment would also make ordinary undo unable to remove it.
			if (protectCutTiming && !protection.locks.timing
				&& aspectState({ element, aspect: "timing" }) !== aspectState({ element: staged, aspect: "timing" })) {
				issues.push({ code: "protection_violation", message: `A cut or move would alter ${label}`, elementId: element.id });
			}
			for (const aspect of PROTECTION_ASPECTS) {
				if (protection.locks[aspect] && aspectState({ element, aspect }) !== aspectState({ element: staged, aspect })) {
					issues.push({
						code: "protection_violation",
						message: `This would change the ${ASPECT_LABELS[aspect].toLowerCase()} of ${label}`,
						elementId: element.id,
					});
				}
			}
			const wasOn = beforeTrackEffects.get(element.id);
			const isOn = afterTrackEffects.get(element.id);
			if (protection.locks.visual && wasOn && isOn && wasOn.hidden !== isOn.hidden) {
				issues.push({ code: "protection_violation", message: `This would ${isOn.hidden ? "hide" : "unhide"} ${label} (its track visibility)`, elementId: element.id });
			}
			if (protection.locks.audio && wasOn && isOn && wasOn.muted !== isOn.muted) {
				issues.push({ code: "protection_violation", message: `This would ${isOn.muted ? "silence" : "unmute"} ${label} (its track mute)`, elementId: element.id });
			}
			if (protection.role === "opening" && staged.startTime !== 0) {
				issues.push({ code: "role_violation", message: `${label} must stay at the start of the film`, elementId: element.id });
			}
			if (protection.role === "ending" && elementEnd(staged) !== sequenceEnd) {
				issues.push({ code: "role_violation", message: `${label} must stay at the end of the film`, elementId: element.id });
			}
		}
	}
	return issues;
}
