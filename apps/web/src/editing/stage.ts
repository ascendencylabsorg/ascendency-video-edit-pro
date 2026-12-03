import type { Effect } from "@/effects/types";
import { getElementParams } from "@/params/registry";
import type { ParamValues } from "@/params";
import type { SceneTracks, TimelineElement, TimelineTrack } from "@/timeline/types";
import type { EditOperation, LookParameters } from "./operations";
import { lookKey } from "@/colour/looks";
import { cutSpans, stageCut } from "./cut-staging";
import { stageInsertCaptionLine } from "./caption-staging";
import { stageInsertText } from "./text-staging";
import { hasLinkedScale, stagePunch } from "./punch-staging";
import { stageMovesAndCuts } from "./move-staging";
import { stageInsertMedia, type StagingMedia } from "./media-staging";
import { stageDuckMusic } from "./audio-staging";
import { BACKGROUND_EFFECT_TYPE, resolveBackgroundParameters } from "@/effects/definitions/background";

/** The registered effect type that carries a cinematic look on a clip. */
export { LOOK_EFFECT_TYPE } from "./constants";
import { LOOK_EFFECT_TYPE } from "./constants";

export class StagingError extends Error {
	readonly operationIndex: number;

	constructor({ message, operationIndex }: { message: string; operationIndex: number }) {
		super(message);
		this.name = "StagingError";
		this.operationIndex = operationIndex;
	}
}

type Located = { track: TimelineTrack; element: TimelineElement };

export function allTracks(tracks: SceneTracks): TimelineTrack[] {
	return [tracks.main, ...tracks.overlay, ...tracks.audio];
}

export function findElement({
	tracks,
	trackId,
	elementId,
}: {
	tracks: SceneTracks;
	trackId: string;
	elementId: string;
}): Located | null {
	const track = allTracks(tracks).find((candidate) => candidate.id === trackId);
	const element = track?.elements.find((candidate) => candidate.id === elementId);
	return track && element ? { track, element } : null;
}

/** Returns new tracks with one element replaced; every other object is shared, never mutated. */
function replaceElement({
	tracks,
	trackId,
	element,
}: {
	tracks: SceneTracks;
	trackId: string;
	element: TimelineElement;
}): SceneTracks {
	const swap = <T extends TimelineTrack>(track: T): T =>
		track.id === trackId
			? ({ ...track, elements: track.elements.map((e) => (e.id === element.id ? element : e)) } as T)
			: track;
	return { main: swap(tracks.main), overlay: tracks.overlay.map(swap), audio: tracks.audio.map(swap) };
}

/** Returns new tracks without the elements `remove` matches; every other object is shared, never mutated. */
export function withoutElements({ tracks, remove }: { tracks: SceneTracks; remove: (element: TimelineElement) => boolean }): SceneTracks {
	const strip = <T extends TimelineTrack>(track: T): T =>
		track.elements.some(remove)
			? // Filtering keeps each element's own type; the track subtype is restored with the cast.
				({ ...track, elements: track.elements.filter((element) => !remove(element)) } as T)
			: track;
	return { main: strip(tracks.main), overlay: tracks.overlay.map(strip), audio: tracks.audio.map(strip) };
}

function lookParams({ lookId, version, parameters }: { lookId: string; version: number; parameters: LookParameters }): ParamValues {
	const values: ParamValues = { look: lookKey({ id: lookId, version }) };
	for (const [key, value] of Object.entries(parameters)) {
		if (typeof value === "number") values[key] = value;
	}
	return values;
}

function withLook({
	element,
	operation,
	index,
}: {
	element: TimelineElement;
	operation: Extract<EditOperation, { kind: "apply_look" }>;
	index: number;
}): TimelineElement {
	if (element.type !== "video" && element.type !== "image") {
		throw new StagingError({ message: `A look can only be applied to footage, not a ${element.type} element`, operationIndex: index });
	}
	const existing = element.effects ?? [];
	const current = existing.find((effect) => effect.type === LOOK_EFFECT_TYPE);
	const look: Effect = {
		id: current?.id ?? `look_${element.id}`,
		type: LOOK_EFFECT_TYPE,
		enabled: true,
		params: lookParams({ lookId: operation.look.id, version: operation.look.version, parameters: operation.parameters }),
	};
	const effects = current ? existing.map((effect) => (effect.id === current.id ? look : effect)) : [...existing, look];
	// A fresh look must not inherit animation left behind by an earlier look with the same deterministic ID.
	const animations = current || !element.animations
		? element.animations
		: Object.fromEntries(Object.entries(element.animations).filter(([path]) => !path.startsWith(`effects.${look.id}.`)));
	return { ...element, effects, animations };
}

/** Removes animation channels that belong to the given effect, so a later effect with the same ID starts clean. */
function withoutEffectAnimations({ element, effectId }: { element: TimelineElement; effectId: string }): TimelineElement {
	if (!element.animations) return element;
	const prefix = `effects.${effectId}.`;
	const kept = Object.fromEntries(Object.entries(element.animations).filter(([path]) => !path.startsWith(prefix)));
	return { ...element, animations: kept };
}

function withoutLook({ element }: { element: TimelineElement }): TimelineElement {
	if (element.type !== "video" && element.type !== "image") return element;
	const removed = (element.effects ?? []).filter((effect) => effect.type === LOOK_EFFECT_TYPE);
	const effects = (element.effects ?? []).filter((effect) => effect.type !== LOOK_EFFECT_TYPE);
	return removed.reduce<TimelineElement>((current, effect) => withoutEffectAnimations({ element: current, effectId: effect.id }), { ...element, effects });
}

function applyOne({ tracks, operation, index }: { tracks: SceneTracks; operation: EditOperation; index: number }): SceneTracks {
	if (operation.kind === "cut_range" || operation.kind === "move_range" || operation.kind === "insert_text" || operation.kind === "insert_caption_line" || operation.kind === "insert_media") return tracks;
	const located = findElement({ tracks, ...operation.target });
	if (!located) {
		throw new StagingError({ message: `No element ${operation.target.elementId} on track ${operation.target.trackId}`, operationIndex: index });
	}
	const { element } = located;
	if (operation.kind === "duck_music") {
		if (element.type !== "audio") throw new StagingError({ operationIndex: index, message: "Ducking requires an audio element" });
		return replaceElement({ tracks, trackId: located.track.id, element: stageDuckMusic({ element, operation }) });
	}
	if (operation.kind === "set_background") {
		if (element.type !== "video") {
			throw new StagingError({ message: "Background separation requires a video element", operationIndex: index });
		}
		const existing = element.effects ?? [];
		const current = existing.find((effect) => effect.type === BACKGROUND_EFFECT_TYPE);
		const { blur, dim, desaturate, subjectExposure, subjectContrast } = operation;
		const background: Effect = {
			id: current?.id ?? `background_${element.id}`,
			type: BACKGROUND_EFFECT_TYPE,
			enabled: true,
			params: { ...resolveBackgroundParameters({ blur, dim, desaturate, subjectExposure, subjectContrast }) },
		};
		// Set means replace: remove old background animations so they cannot override these explicit values.
		const clean = withoutEffectAnimations({ element, effectId: background.id });
		const effects = current
			? existing.map((effect) => effect.id === current.id ? background : effect)
			: [...existing, background];
		return replaceElement({ tracks, trackId: located.track.id, element: { ...element, animations: clean.animations, effects } });
	}
	if (operation.kind === "punch_in") {
		if (element.type !== "video") throw new StagingError({ message: "Punch-ins require a video element", operationIndex: index });
		if (!hasLinkedScale({ element })) throw new StagingError({ message: "Punch-ins require matching X/Y scale and animation curves", operationIndex: index });
		return replaceElement({ tracks, trackId: located.track.id, element: stagePunch({ element, operation }) });
	}
	if (operation.kind === "apply_look") {
		return replaceElement({ tracks, trackId: operation.target.trackId, element: withLook({ element, operation, index }) });
	}
	if (operation.kind === "remove_look") {
		return replaceElement({ tracks, trackId: operation.target.trackId, element: withoutLook({ element }) });
	}
	// Write each property the way the editor's own controls do: some live outside `params` and have a writer.
	const definitions = getElementParams({ element });
	const updated = Object.entries(operation.params).reduce<TimelineElement>((current, [key, value]) => {
		const definition = definitions.find((candidate) => candidate.key === key);
		if (definition?.write) return definition.write({ element: current, value });
		return { ...current, params: { ...current.params, [key]: value } } as TimelineElement;
	}, element);
	return replaceElement({ tracks, trackId: operation.target.trackId, element: updated });
}

/**
 * Applies every operation to a detached copy of the tracks. Pure: the live project is never touched, and a failure
 * part-way through throws before anything is published, so a plan applies completely or not at all.
 */
export function stagePlan({
	tracks, operations, canvas = { width: 1920, height: 1080 }, ...media
}: { tracks: SceneTracks; operations: readonly EditOperation[]; canvas?: { width: number; height: number } } & StagingMedia): SceneTracks {
	const trackIds = new Set(allTracks(tracks).map((track) => track.id));
	let trackId = "agent_text";
	let suffix = 1;
	while (trackIds.has(trackId)) trackId = `agent_text_${suffix++}`;
	const withEdits = operations.reduce((current, operation, index) =>
		operation.kind === "insert_media"
			? stageInsertMedia({ tracks: current, operation, index, canvas, ...media })
			: operation.kind === "insert_text"
			? stageInsertText({ tracks: current, operation, index, canvas, trackId })
			: operation.kind === "insert_caption_line"
				? stageInsertCaptionLine({ tracks: current, operation, index, canvas, trackId })
				: applyOne({ tracks: current, operation, index }),
	tracks);
	if (operations.some((operation) => operation.kind === "move_range")) {
		return stageMovesAndCuts({ tracks: withEdits, operations });
	}
	return cutSpans({ operations }).reduce((current, cut) => stageCut({ tracks: current, cut }), withEdits);
}
