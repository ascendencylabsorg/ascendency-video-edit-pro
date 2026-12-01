import { getElementParams } from "@/params/registry";
import type { SceneTracks, TimelineElement } from "@/timeline/types";
import { findLook } from "@/colour/looks";
import { canonicalJson, isPlainRecord } from "./revision";
import type { EditOperation } from "./operations";
import { ASPECT_LABELS, PROTECTION_ASPECTS, ROLE_LABELS, type ProtectionAspect } from "./protection";
import { allTracks, findElement } from "./stage";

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
		if (value < definition.min || (definition.max !== undefined && value > definition.max)) {
			return `"${key}" must be between ${definition.min} and ${definition.max ?? "∞"}`;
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
}: {
	tracks: SceneTracks;
	operations: readonly EditOperation[];
}): ValidationIssue[] {
	const issues: ValidationIssue[] = [];
	operations.forEach((operation, operationIndex) => {
		const located = findElement({ tracks, ...operation.target });
		const elementId = operation.target.elementId;
		if (!located) {
			issues.push({ code: "unknown_target", message: `There is no element ${elementId} on that track`, operationIndex, elementId });
			return;
		}
		const { element } = located;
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
	if (aspect === "audio") return canonicalJson([params.audio, record.isSourceAudioEnabled ?? null]);
	return canonicalJson([params.visual, record.effects ?? [], record.masks ?? [], element.animations ?? null, record.hidden ?? null]);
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
export function validateProtection({ before, after }: { before: SceneTracks; after: SceneTracks }): ValidationIssue[] {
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
