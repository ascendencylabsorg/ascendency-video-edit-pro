/* eslint-disable opencut/prefer-object-params -- small pure helpers read best with positional arguments. */
import type { MediaTime } from "@/wasm";
import type {
	ImageElement,
	SceneTracks,
	VideoElement,
	VideoTrack,
} from "@/timeline";
import {
	applyToAll,
	areAdjacent,
	clampTyped,
	defaultDuration,
	layoutStarts,
	maxDuration,
	MIN_DURATION,
	TICKS_PER_SEC,
} from "./rules";
import type { LayoutClip, LayoutClipInput } from "./rules";
import type { Transition, TransitionPreset, TransitionRefusal } from "./types";

export type MainTrackElement = VideoElement | ImageElement;

export type OpResult =
	{ ok: true; track: VideoTrack } | { ok: false; refused: TransitionRefusal };

interface OpInput {
	track: VideoTrack;
	elementId: string;
}

interface AddTransitionInput extends OpInput {
	preset: TransitionPreset;
	id: string;
	duration?: MediaTime;
}

interface UpdateTransitionDurationInput extends OpInput {
	duration: MediaTime;
}

interface ApplyTransitionToAllInput {
	track: VideoTrack;
	preset: TransitionPreset;
	duration: MediaTime;
	makeId: () => string;
}

/** MediaTime is a plain integer at runtime; the brand only guards writes. */
function ticks(value: number): MediaTime {
	// eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- MediaTime is a plain number at runtime.
	return value as MediaTime;
}

/** Elements in timeline order, without mutating the track's array. */
function byStartTime(
	elements: MainTrackElement[],
): { element: MainTrackElement; index: number }[] {
	return elements
		.map((element, index) => ({ element, index }))
		.sort((a, b) => a.element.startTime - b.element.startTime);
}

/** Return the new elements in the original array order. */
function inOriginalOrder(
	original: MainTrackElement[],
	updates: Map<string, MainTrackElement>,
): MainTrackElement[] {
	return original.map((element) => updates.get(element.id) ?? element);
}

function nextAfter(
	ordered: { element: MainTrackElement }[],
	elementId: string,
): MainTrackElement | undefined {
	const index = ordered.findIndex((entry) => entry.element.id === elementId);
	if (index === -1) return undefined;
	return ordered[index + 1]?.element;
}

type ClampResult =
	{ ok: true; duration: MediaTime } | { ok: false; refused: TransitionRefusal };

/**
 * Clamp an explicit duration onto [MIN_DURATION, maxDuration(a, b)]. When the
 * pair's longest legal transition is still shorter than MIN_DURATION there is
 * no valid transition to clamp to, so the pair refuses instead. `clampTyped`
 * takes seconds, rounds to tenths and applies the same bounds.
 */
function clampDuration(
	duration: MediaTime,
	a: MediaTime,
	b: MediaTime,
): ClampResult {
	if (maxDuration(a, b) < MIN_DURATION)
		return { ok: false, refused: "too-short" };
	return { ok: true, duration: clampTyped(duration / TICKS_PER_SEC, a, b) };
}

/** Move every clip that starts after `startTime` by `delta` ticks. */
function shiftLaterClips(
	elements: MainTrackElement[],
	startTime: MediaTime,
	delta: number,
): MainTrackElement[] {
	return elements.map((element) =>
		element.startTime > startTime
			? { ...element, startTime: ticks(element.startTime + delta) }
			: element,
	);
}

function removeTransitionOut(element: MainTrackElement): MainTrackElement {
	const next = { ...element };
	delete next.transitionOut;
	return next;
}

/**
 * Add (or replace) the transition out of one clip into the next clip on the
 * main track, shifting later clips when the transition overlaps them.
 */
export function addTransition({
	track,
	elementId,
	preset,
	id,
	duration,
}: AddTransitionInput): OpResult {
	const ordered = byStartTime(track.elements);
	const entry = ordered.find((candidate) => candidate.element.id === elementId);
	if (!entry) return { ok: false, refused: "not-adjacent" };

	const element = entry.element;
	const next = nextAfter(ordered, elementId);
	if (!next || !areAdjacent(element, next, element.transitionOut)) {
		return { ok: false, refused: "not-adjacent" };
	}

	let nextDuration: MediaTime;
	if (duration !== undefined) {
		const clamped = clampDuration(duration, element.duration, next.duration);
		if (!clamped.ok) return clamped;
		nextDuration = clamped.duration;
	} else {
		const computed = defaultDuration(
			element.duration,
			next.duration,
			preset.defaultDuration,
		);
		if (typeof computed !== "number")
			return { ok: false, refused: computed.refused };
		nextDuration = computed;
	}

	let elements = track.elements;
	if (element.transitionOut?.isOverlap) {
		elements = shiftLaterClips(
			elements,
			element.startTime,
			element.transitionOut.duration,
		);
	}
	if (preset.isOverlap) {
		elements = shiftLaterClips(elements, element.startTime, -nextDuration);
	}

	const transition: Transition = {
		id,
		presetId: preset.id,
		duration: nextDuration,
		isOverlap: preset.isOverlap,
	};
	const updates = new Map<string, MainTrackElement>();
	for (const candidate of elements) {
		updates.set(
			candidate.id,
			candidate.id === elementId
				? { ...candidate, transitionOut: transition }
				: candidate,
		);
	}

	return {
		ok: true,
		track: { ...track, elements: inOriginalOrder(track.elements, updates) },
	};
}

/**
 * Change a transition's duration, sliding later clips so an overlap stays
 * closed. Elements without a transition are left alone.
 */
export function updateTransitionDuration({
	track,
	elementId,
	duration,
}: UpdateTransitionDurationInput): OpResult {
	const ordered = byStartTime(track.elements);
	const element = ordered.find(
		(candidate) => candidate.element.id === elementId,
	)?.element;
	if (!element?.transitionOut) return { ok: true, track };

	const previous = element.transitionOut;
	const next = nextAfter(ordered, elementId);
	if (!next) return { ok: true, track };

	const clamped = clampDuration(duration, element.duration, next.duration);
	if (!clamped.ok) return clamped;

	const nextDuration = clamped.duration;
	const delta = previous.duration - nextDuration;
	const shifted = previous.isOverlap
		? shiftLaterClips(track.elements, element.startTime, delta)
		: track.elements;

	const updates = new Map<string, MainTrackElement>();
	for (const candidate of shifted) {
		updates.set(
			candidate.id,
			candidate.id === elementId
				? {
						...candidate,
						transitionOut: { ...previous, duration: nextDuration },
					}
				: candidate,
		);
	}

	return {
		ok: true,
		track: { ...track, elements: inOriginalOrder(track.elements, updates) },
	};
}

/** Remove a clip's transition, reopening the gap when it was an overlap. */
export function removeTransition({ track, elementId }: OpInput): OpResult {
	const element = track.elements.find(
		(candidate) => candidate.id === elementId,
	);
	if (!element?.transitionOut) return { ok: true, track };

	const transition = element.transitionOut;
	const elements = transition.isOverlap
		? shiftLaterClips(track.elements, element.startTime, transition.duration)
		: track.elements;

	const updates = new Map<string, MainTrackElement>();
	for (const candidate of elements) {
		updates.set(
			candidate.id,
			candidate.id === elementId ? removeTransitionOut(candidate) : candidate,
		);
	}

	return {
		ok: true,
		track: { ...track, elements: inOriginalOrder(track.elements, updates) },
	};
}

/**
 * Remove every transition on the track, earliest clip first so each removal
 * works on the track the previous one returned. Elements without a transition
 * are left alone and the input track is never mutated.
 */
export function removeAllTransitions({ track }: { track: VideoTrack }): {
	track: VideoTrack;
	removedCount: number;
} {
	const elementIds = byStartTime(track.elements)
		.filter((entry) => entry.element.transitionOut)
		.map((entry) => entry.element.id);
	if (elementIds.length === 0) return { track, removedCount: 0 };

	let current = track;
	for (const elementId of elementIds) {
		const result = removeTransition({ track: current, elementId });
		current = result.ok ? result.track : current;
	}

	return { track: current, removedCount: elementIds.length };
}

/**
 * Set the same duration on every transition on the track, earliest clip first so
 * each change works on the track the previous one returned. Pairs that cannot
 * hold any transition are counted as refused and leave the track as it was.
 */
export function setAllTransitionDurations({
	track,
	duration,
}: {
	track: VideoTrack;
	duration: MediaTime;
}): { track: VideoTrack; changedCount: number; refusedCount: number } {
	const elementIds = byStartTime(track.elements)
		.filter((entry) => entry.element.transitionOut)
		.map((entry) => entry.element.id);
	if (elementIds.length === 0)
		return { track, changedCount: 0, refusedCount: 0 };

	let current = track;
	let changedCount = 0;
	let refusedCount = 0;
	for (const elementId of elementIds) {
		const result = updateTransitionDuration({
			track: current,
			elementId,
			duration,
		});
		if (!result.ok) {
			refusedCount += 1;
			continue;
		}
		current = result.track;
		changedCount += 1;
	}

	return { track: current, changedCount, refusedCount };
}

/**
 * `rules.applyToAll` publishes one clip per input, but is typed to refuse the
 * whole track when the clips cannot hold transitions. Keep that refusal
 * visible to the caller instead of assuming a list always comes back.
 */
function layOutAll(
	clips: LayoutClipInput[],
	preset: TransitionPreset,
	duration: MediaTime,
): LayoutClip[] | { refused: TransitionRefusal } {
	return applyToAll(
		clips,
		{
			defaultDuration: preset.defaultDuration,
			isOverlap: preset.isOverlap,
			presetId: preset.id,
		},
		duration,
	);
}

/** Replace every transition on the track with the preset, relaying the clips. */
export function applyTransitionToAll({
	track,
	preset,
	duration,
	makeId,
}: ApplyTransitionToAllInput): OpResult {
	const ordered = byStartTime(track.elements);
	const firstStart = ordered[0]?.element.startTime ?? ticks(0);

	// Drop existing transitions first, undoing each overlap shift so the clips
	// sit end to end again before they are relaid with the new preset.
	let cleared = track.elements;
	for (const entry of ordered) {
		const current = cleared.find(
			(candidate) => candidate.id === entry.element.id,
		);
		const transition = current?.transitionOut;
		if (!current || !transition?.isOverlap) continue;
		cleared = shiftLaterClips(cleared, current.startTime, transition.duration);
	}
	const clearedOrdered = byStartTime(cleared);

	const clips = clearedOrdered.map((entry) => ({
		duration: entry.element.duration,
	}));
	const laidOut = layOutAll(clips, preset, duration);
	if (!Array.isArray(laidOut)) return { ok: false, refused: laidOut.refused };

	const starts = layoutStarts(laidOut);

	const updates = new Map<string, MainTrackElement>();
	clearedOrdered.forEach((entry, index) => {
		const start = starts[index];
		const laidOutClip = laidOut[index];
		const base: MainTrackElement = {
			...removeTransitionOut(entry.element),
			startTime: ticks((start ?? 0) + firstStart),
		};
		const transitionOut = laidOutClip?.transitionOut;
		updates.set(
			entry.element.id,
			transitionOut
				? {
						...base,
						transitionOut: {
							id: makeId(),
							presetId: transitionOut.presetId,
							duration: transitionOut.duration,
							isOverlap: transitionOut.isOverlap,
						},
					}
				: base,
		);
	});

	return {
		ok: true,
		track: { ...track, elements: inOriginalOrder(track.elements, updates) },
	};
}

/**
 * Drop transitions whose next clip is no longer adjacent and clamp durations
 * that no longer fit the (possibly resized) clips. Never shifts anything.
 */
export function reconcileTransitions({
	track,
}: {
	track: VideoTrack;
}): VideoTrack {
	const ordered = byStartTime(track.elements);
	const updates = new Map<string, MainTrackElement>();

	for (let index = 0; index < ordered.length; index++) {
		const entry = ordered[index];
		const transition = entry?.element.transitionOut;
		if (!entry || !transition) continue;

		const next = ordered[index + 1]?.element;
		if (!next || !areAdjacent(entry.element, next, transition)) {
			updates.set(entry.element.id, removeTransitionOut(entry.element));
			continue;
		}

		const limit = maxDuration(entry.element.duration, next.duration);
		if (transition.duration > limit) {
			updates.set(entry.element.id, {
				...entry.element,
				transitionOut: { ...transition, duration: limit },
			});
		}
	}

	if (updates.size === 0) return track;
	return { ...track, elements: inOriginalOrder(track.elements, updates) };
}

/**
 * Keep the main track's transitions valid after any timeline edit. Returns the
 * same `tracks` object (and the same track/element objects) when nothing had to
 * be dropped or clamped, so callers can keep comparing by reference.
 */
export function reconcileSceneTracks(tracks: SceneTracks): SceneTracks {
	const main = reconcileTransitions({ track: tracks.main });
	if (main === tracks.main) return tracks;
	return { ...tracks, main };
}
