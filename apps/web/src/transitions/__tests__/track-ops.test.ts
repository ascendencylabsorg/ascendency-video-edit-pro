import { describe, expect, test } from "bun:test";
import type { MediaTime } from "@/wasm";
import type { VideoElement, VideoTrack } from "@/timeline";
import {
	addTransition,
	applyTransitionToAll,
	reconcileTransitions,
	removeAllTransitions,
	removeTransition,
	setAllTransitionDurations,
	updateTransitionDuration,
} from "../track-ops";
import type { Transition, TransitionPreset } from "../types";

const s = 120_000;

// eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- MediaTime is a plain number at runtime.
const mt = (value: number): MediaTime => value as MediaTime;

function buildClip({
	id,
	startSeconds,
	durationSeconds,
	startOffsetTicks = 0,
	transitionOut,
}: {
	id: string;
	startSeconds: number;
	durationSeconds: number;
	startOffsetTicks?: number;
	transitionOut?: Transition;
}): VideoElement {
	return {
		id,
		name: id,
		type: "video",
		mediaId: "media-1",
		startTime: mt(startSeconds * s + startOffsetTicks),
		duration: mt(durationSeconds * s),
		trimStart: mt(0),
		trimEnd: mt(0),
		params: {},
		transitionOut,
	};
}

function buildTrack(elements: VideoElement[]): VideoTrack {
	return {
		id: "track-1",
		name: "Main",
		type: "video",
		elements,
		muted: false,
		hidden: false,
	};
}

function buildPreset({
	isOverlap,
	defaultSeconds = 0.5,
	id = isOverlap ? "crossfade" : "fade",
}: {
	isOverlap: boolean;
	defaultSeconds?: number;
	id?: string;
}): TransitionPreset {
	return {
		id,
		name: id,
		category: "video",
		defaultDuration: mt(defaultSeconds * s),
		isOverlap,
		params: [],
	};
}

function buildTransition({
	durationSeconds,
	isOverlap,
	id = "transition-1",
}: {
	durationSeconds: number;
	isOverlap: boolean;
	id?: string;
}): Transition {
	return {
		id,
		presetId: isOverlap ? "crossfade" : "fade",
		duration: mt(durationSeconds * s),
		isOverlap,
	};
}

function starts(track: VideoTrack): number[] {
	return track.elements.map((element) => element.startTime);
}

function durations(track: VideoTrack): (number | undefined)[] {
	return track.elements.map((element) => element.transitionOut?.duration);
}

function expectUnchanged({
	mutated,
	snapshot,
}: {
	mutated: VideoTrack;
	snapshot: VideoTrack;
}): void {
	expect(mutated).toEqual(snapshot);
}

describe("addTransition", () => {
	test("non-overlap preset adds a 0.5 s transition without moving clips", () => {
		const track = buildTrack([
			buildClip({ id: "a", startSeconds: 0, durationSeconds: 10 }),
			buildClip({ id: "b", startSeconds: 10, durationSeconds: 10 }),
			buildClip({ id: "c", startSeconds: 20, durationSeconds: 10 }),
		]);
		const snapshot = structuredClone(track);

		const result = addTransition({
			track,
			elementId: "a",
			preset: buildPreset({ isOverlap: false }),
			id: "t1",
		});

		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.track.elements[0]?.transitionOut).toEqual({
			id: "t1",
			presetId: "fade",
			duration: mt(60_000),
			isOverlap: false,
		});
		expect(starts(result.track)).toEqual([0, 10 * s, 20 * s]);
		expectUnchanged({ mutated: track, snapshot });
	});

	test("overlap preset pulls later clips back and removeTransition restores them", () => {
		const track = buildTrack([
			buildClip({ id: "a", startSeconds: 0, durationSeconds: 10 }),
			buildClip({ id: "b", startSeconds: 10, durationSeconds: 10 }),
			buildClip({ id: "c", startSeconds: 20, durationSeconds: 10 }),
		]);
		const snapshot = structuredClone(track);

		const added = addTransition({
			track,
			elementId: "a",
			preset: buildPreset({ isOverlap: true }),
			id: "t1",
		});

		expect(added.ok).toBe(true);
		if (!added.ok) return;
		expect(starts(added.track)).toEqual([0, 9.5 * s, 19.5 * s]);
		expectUnchanged({ mutated: track, snapshot });

		const withTransition = structuredClone(added.track);
		const removed = removeTransition({ track: added.track, elementId: "a" });

		expect(removed.ok).toBe(true);
		if (!removed.ok) return;
		expect(removed.track.elements[0]?.transitionOut).toBeUndefined();
		expect(starts(removed.track)).toEqual([0, 10 * s, 20 * s]);
		expectUnchanged({ mutated: added.track, snapshot: withTransition });
	});

	test("replaces an existing overlap transition and undoes its shift first", () => {
		const track = buildTrack([
			buildClip({
				id: "a",
				startSeconds: 0,
				durationSeconds: 10,
				transitionOut: buildTransition({
					durationSeconds: 0.5,
					isOverlap: true,
					id: "old",
				}),
			}),
			buildClip({ id: "b", startSeconds: 9.5, durationSeconds: 10 }),
			buildClip({ id: "c", startSeconds: 19.5, durationSeconds: 10 }),
		]);
		const snapshot = structuredClone(track);

		const replaced = addTransition({
			track,
			elementId: "a",
			preset: buildPreset({ isOverlap: true }),
			id: "new",
			duration: mt(2 * s),
		});

		expect(replaced.ok).toBe(true);
		if (!replaced.ok) return;
		expect(replaced.track.elements[0]?.transitionOut).toEqual({
			id: "new",
			presetId: "crossfade",
			duration: mt(2 * s),
			isOverlap: true,
		});
		expect(starts(replaced.track)).toEqual([0, 8 * s, 18 * s]);
		expectUnchanged({ mutated: track, snapshot });

		const withOverlap = structuredClone(replaced.track);
		const nonOverlap = addTransition({
			track: replaced.track,
			elementId: "a",
			preset: buildPreset({ isOverlap: false }),
			id: "newer",
		});

		expect(nonOverlap.ok).toBe(true);
		if (!nonOverlap.ok) return;
		expect(nonOverlap.track.elements[0]?.transitionOut?.isOverlap).toBe(false);
		expect(starts(nonOverlap.track)).toEqual([0, 10 * s, 20 * s]);
		expectUnchanged({ mutated: replaced.track, snapshot: withOverlap });
	});

	test("clamps an explicit duration to the pair's max duration", () => {
		const track = buildTrack([
			buildClip({ id: "a", startSeconds: 0, durationSeconds: 10 }),
			buildClip({ id: "b", startSeconds: 10, durationSeconds: 4 }),
		]);
		const snapshot = structuredClone(track);

		const tooLong = addTransition({
			track,
			elementId: "a",
			preset: buildPreset({ isOverlap: false }),
			id: "t1",
			duration: mt(5 * s),
		});

		expect(tooLong.ok).toBe(true);
		if (!tooLong.ok) return;
		expect(tooLong.track.elements[0]?.transitionOut?.duration).toBe(mt(2 * s));
		expectUnchanged({ mutated: track, snapshot });

		const tooShort = addTransition({
			track,
			elementId: "a",
			preset: buildPreset({ isOverlap: false }),
			id: "t2",
			duration: mt(1),
		});

		expect(tooShort.ok).toBe(true);
		if (!tooShort.ok) return;
		expect(tooShort.track.elements[0]?.transitionOut?.duration).toBe(
			mt(0.1 * s),
		);
		expectUnchanged({ mutated: track, snapshot });
	});
});

describe("updateTransitionDuration", () => {
	test("grows an overlap transition and closes the gap behind it", () => {
		const track = buildTrack([
			buildClip({
				id: "a",
				startSeconds: 0,
				durationSeconds: 10,
				transitionOut: buildTransition({
					durationSeconds: 0.5,
					isOverlap: true,
				}),
			}),
			buildClip({ id: "b", startSeconds: 9.5, durationSeconds: 10 }),
			buildClip({ id: "c", startSeconds: 19.5, durationSeconds: 10 }),
		]);
		const snapshot = structuredClone(track);

		const result = updateTransitionDuration({
			track,
			elementId: "a",
			duration: mt(2 * s),
		});

		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.track.elements[0]?.transitionOut?.duration).toBe(mt(2 * s));
		expect(starts(result.track)).toEqual([0, 8 * s, 18 * s]);
		expectUnchanged({ mutated: track, snapshot });
	});

	test("refuses when the neighbouring clip shrank below any valid duration", () => {
		const track = buildTrack([
			buildClip({
				id: "a",
				startSeconds: 0,
				durationSeconds: 10,
				transitionOut: buildTransition({
					durationSeconds: 0.5,
					isOverlap: false,
				}),
			}),
			buildClip({ id: "b", startSeconds: 10, durationSeconds: 0.15 }),
		]);
		const snapshot = structuredClone(track);

		const result = updateTransitionDuration({
			track,
			elementId: "a",
			duration: mt(0.1 * s),
		});

		expect(result).toEqual({ ok: false, refused: "too-short" });
		expectUnchanged({ mutated: track, snapshot });
	});
});

describe("addTransition refusals", () => {
	test("refuses a one-tick gap and the last clip", () => {
		const gapped = buildTrack([
			buildClip({ id: "a", startSeconds: 0, durationSeconds: 10 }),
			buildClip({
				id: "b",
				startSeconds: 10,
				durationSeconds: 10,
				startOffsetTicks: 1,
			}),
		]);
		const gappedSnapshot = structuredClone(gapped);

		const withGap = addTransition({
			track: gapped,
			elementId: "a",
			preset: buildPreset({ isOverlap: false }),
			id: "t1",
		});
		expect(withGap).toEqual({ ok: false, refused: "not-adjacent" });
		expectUnchanged({ mutated: gapped, snapshot: gappedSnapshot });

		const single = buildTrack([
			buildClip({ id: "a", startSeconds: 0, durationSeconds: 10 }),
		]);
		const singleSnapshot = structuredClone(single);

		const onLast = addTransition({
			track: single,
			elementId: "a",
			preset: buildPreset({ isOverlap: false }),
			id: "t1",
		});
		expect(onLast).toEqual({ ok: false, refused: "not-adjacent" });
		expectUnchanged({ mutated: single, snapshot: singleSnapshot });
	});

	test("refuses when the next clip is too short", () => {
		const track = buildTrack([
			buildClip({ id: "a", startSeconds: 0, durationSeconds: 10 }),
			buildClip({ id: "b", startSeconds: 10, durationSeconds: 0.15 }),
		]);
		const snapshot = structuredClone(track);

		const result = addTransition({
			track,
			elementId: "a",
			preset: buildPreset({ isOverlap: false }),
			id: "t1",
		});

		expect(result).toEqual({ ok: false, refused: "too-short" });
		expectUnchanged({ mutated: track, snapshot });
	});

	test("refuses an explicit duration when the pair cannot hold any transition", () => {
		const track = buildTrack([
			buildClip({ id: "a", startSeconds: 0, durationSeconds: 10 }),
			buildClip({ id: "b", startSeconds: 10, durationSeconds: 0.15 }),
		]);
		const snapshot = structuredClone(track);

		for (const isOverlap of [false, true]) {
			const result = addTransition({
				track,
				elementId: "a",
				preset: buildPreset({ isOverlap }),
				id: "t1",
				duration: mt(0.1 * s),
			});

			expect(result).toEqual({ ok: false, refused: "too-short" });
			expectUnchanged({ mutated: track, snapshot });
		}
	});
});

describe("applyTransitionToAll", () => {
	test("lays every clip out with the same non-overlap transition", () => {
		const track = buildTrack([
			buildClip({ id: "a", startSeconds: 0, durationSeconds: 10 }),
			buildClip({ id: "b", startSeconds: 10, durationSeconds: 8 }),
			buildClip({ id: "c", startSeconds: 18, durationSeconds: 30 }),
		]);
		const snapshot = structuredClone(track);
		let counter = 0;

		const result = applyTransitionToAll({
			track,
			preset: buildPreset({ isOverlap: false }),
			duration: mt(5 * s),
			makeId: () => `generated-${++counter}`,
		});

		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(durations(result.track)).toEqual([4 * s, 4 * s, undefined]);
		expect(result.track.elements[2]?.transitionOut).toBeUndefined();
		expect(starts(result.track)).toEqual([0, 10 * s, 18 * s]);
		expectUnchanged({ mutated: track, snapshot });
	});

	test("pulls later clips back when the preset overlaps", () => {
		const track = buildTrack([
			buildClip({ id: "a", startSeconds: 0, durationSeconds: 10 }),
			buildClip({ id: "b", startSeconds: 10, durationSeconds: 8 }),
			buildClip({ id: "c", startSeconds: 18, durationSeconds: 30 }),
		]);
		const snapshot = structuredClone(track);
		let counter = 0;

		const result = applyTransitionToAll({
			track,
			preset: buildPreset({ isOverlap: true }),
			duration: mt(5 * s),
			makeId: () => `generated-${++counter}`,
		});

		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(durations(result.track)).toEqual([4 * s, 4 * s, undefined]);
		expect(starts(result.track)).toEqual([0, 6 * s, 10 * s]);
		expectUnchanged({ mutated: track, snapshot });
	});

	test("removes pre-existing transitions and undoes their shifts first", () => {
		const track = buildTrack([
			buildClip({
				id: "a",
				startSeconds: 0,
				durationSeconds: 10,
				transitionOut: buildTransition({
					durationSeconds: 1,
					isOverlap: true,
					id: "old-a",
				}),
			}),
			buildClip({
				id: "b",
				startSeconds: 9,
				durationSeconds: 8,
				transitionOut: buildTransition({
					durationSeconds: 1,
					isOverlap: true,
					id: "old-b",
				}),
			}),
			buildClip({ id: "c", startSeconds: 16, durationSeconds: 30 }),
		]);
		const snapshot = structuredClone(track);
		let counter = 0;

		const result = applyTransitionToAll({
			track,
			preset: buildPreset({ isOverlap: false }),
			duration: mt(5 * s),
			makeId: () => `generated-${++counter}`,
		});

		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(starts(result.track)).toEqual([0, 10 * s, 18 * s]);
		expect(durations(result.track)).toEqual([4 * s, 4 * s, undefined]);
		expect(result.track.elements[0]?.transitionOut?.id).toBe("generated-1");
		expect(result.track.elements[1]?.transitionOut?.id).toBe("generated-2");
		expectUnchanged({ mutated: track, snapshot });
	});
});

describe("removeAllTransitions", () => {
	test("removes every overlap transition and restores the end-to-end starts", () => {
		const track = buildTrack([
			buildClip({ id: "a", startSeconds: 0, durationSeconds: 10 }),
			buildClip({ id: "b", startSeconds: 10, durationSeconds: 10 }),
			buildClip({ id: "c", startSeconds: 20, durationSeconds: 10 }),
		]);
		let counter = 0;
		const applied = applyTransitionToAll({
			track,
			preset: buildPreset({ isOverlap: true }),
			duration: mt(0.5 * s),
			makeId: () => `generated-${++counter}`,
		});

		expect(applied.ok).toBe(true);
		if (!applied.ok) return;
		const withTransitions = structuredClone(applied.track);
		const appliedCount = applied.track.elements.filter(
			(element) => element.transitionOut,
		).length;
		expect(appliedCount).toBe(2);

		const result = removeAllTransitions({ track: applied.track });

		expect(result.removedCount).toBe(appliedCount);
		for (const element of result.track.elements) {
			expect(element.transitionOut).toBeUndefined();
		}
		expect(starts(result.track)).toEqual([0, 10 * s, 20 * s]);
		expectUnchanged({ mutated: applied.track, snapshot: withTransitions });
	});

	test("removes non-overlap transitions without moving any clip", () => {
		const track = buildTrack([
			buildClip({ id: "a", startSeconds: 0, durationSeconds: 10 }),
			buildClip({ id: "b", startSeconds: 10, durationSeconds: 10 }),
			buildClip({ id: "c", startSeconds: 20, durationSeconds: 10 }),
		]);
		let counter = 0;
		const applied = applyTransitionToAll({
			track,
			preset: buildPreset({ isOverlap: false }),
			duration: mt(0.5 * s),
			makeId: () => `generated-${++counter}`,
		});

		expect(applied.ok).toBe(true);
		if (!applied.ok) return;
		const withTransitions = structuredClone(applied.track);

		const result = removeAllTransitions({ track: applied.track });

		expect(result.removedCount).toBe(2);
		for (const element of result.track.elements) {
			expect(element.transitionOut).toBeUndefined();
		}
		expect(starts(result.track)).toEqual([0, 10 * s, 20 * s]);
		expectUnchanged({ mutated: applied.track, snapshot: withTransitions });
	});

	test("returns the same track and a zero count when nothing has a transition", () => {
		const track = buildTrack([
			buildClip({ id: "a", startSeconds: 0, durationSeconds: 10 }),
			buildClip({ id: "b", startSeconds: 10, durationSeconds: 10 }),
			buildClip({ id: "c", startSeconds: 20, durationSeconds: 10 }),
		]);
		const snapshot = structuredClone(track);

		const result = removeAllTransitions({ track });

		expect(result.removedCount).toBe(0);
		expect(result.track).toBe(track);
		expectUnchanged({ mutated: track, snapshot });
	});
});

describe("setAllTransitionDurations", () => {
	test("sets the same length on every non-overlap transition without moving clips", () => {
		const track = buildTrack([
			buildClip({ id: "a", startSeconds: 0, durationSeconds: 10 }),
			buildClip({ id: "b", startSeconds: 10, durationSeconds: 10 }),
			buildClip({ id: "c", startSeconds: 20, durationSeconds: 10 }),
		]);
		let counter = 0;
		const applied = applyTransitionToAll({
			track,
			preset: buildPreset({ isOverlap: false }),
			duration: mt(0.5 * s),
			makeId: () => `generated-${++counter}`,
		});

		expect(applied.ok).toBe(true);
		if (!applied.ok) return;
		const withTransitions = structuredClone(applied.track);
		const transitionedCount = applied.track.elements.filter(
			(element) => element.transitionOut,
		).length;

		const result = setAllTransitionDurations({
			track: applied.track,
			duration: mt(1 * s),
		});

		expect(result.changedCount).toBe(transitionedCount);
		expect(result.refusedCount).toBe(0);
		expect(durations(result.track)).toEqual([1 * s, 1 * s, undefined]);
		expect(starts(result.track)).toEqual([0, 10 * s, 20 * s]);
		expectUnchanged({ mutated: applied.track, snapshot: withTransitions });
	});

	test("sets the same length on every overlap transition and keeps them", () => {
		const track = buildTrack([
			buildClip({ id: "a", startSeconds: 0, durationSeconds: 10 }),
			buildClip({ id: "b", startSeconds: 10, durationSeconds: 10 }),
			buildClip({ id: "c", startSeconds: 20, durationSeconds: 10 }),
		]);
		let counter = 0;
		const applied = applyTransitionToAll({
			track,
			preset: buildPreset({ isOverlap: true }),
			duration: mt(0.5 * s),
			makeId: () => `generated-${++counter}`,
		});

		expect(applied.ok).toBe(true);
		if (!applied.ok) return;
		const withTransitions = structuredClone(applied.track);

		const result = setAllTransitionDurations({
			track: applied.track,
			duration: mt(1 * s),
		});

		expect(result.refusedCount).toBe(0);
		expect(durations(result.track)).toEqual([1 * s, 1 * s, undefined]);
		expect(starts(result.track)).toEqual([0, 9 * s, 18 * s]);
		expectUnchanged({ mutated: applied.track, snapshot: withTransitions });
	});

	test("refuses a length the neighbouring clips cannot hold", () => {
		const track = buildTrack([
			buildClip({
				id: "a",
				startSeconds: 0,
				durationSeconds: 10,
				transitionOut: buildTransition({
					durationSeconds: 0.5,
					isOverlap: false,
				}),
			}),
			buildClip({ id: "b", startSeconds: 10, durationSeconds: 0.15 }),
		]);
		const snapshot = structuredClone(track);

		const result = setAllTransitionDurations({
			track,
			duration: mt(60 * s),
		});

		expect(result.changedCount).toBe(0);
		expect(result.refusedCount).toBeGreaterThan(0);
		expect(result.track).toBe(track);
		expectUnchanged({ mutated: track, snapshot });
	});

	test("returns the same track and zero counts when nothing has a transition", () => {
		const track = buildTrack([
			buildClip({ id: "a", startSeconds: 0, durationSeconds: 10 }),
			buildClip({ id: "b", startSeconds: 10, durationSeconds: 10 }),
			buildClip({ id: "c", startSeconds: 20, durationSeconds: 10 }),
		]);
		const snapshot = structuredClone(track);

		const result = setAllTransitionDurations({
			track,
			duration: mt(1 * s),
		});

		expect(result.changedCount).toBe(0);
		expect(result.refusedCount).toBe(0);
		expect(result.track).toBe(track);
		expectUnchanged({ mutated: track, snapshot });
	});
});

describe("reconcileTransitions", () => {
	test("drops a transition when the next clip is no longer adjacent", () => {
		const track = buildTrack([
			buildClip({
				id: "a",
				startSeconds: 0,
				durationSeconds: 10,
				transitionOut: buildTransition({
					durationSeconds: 4,
					isOverlap: false,
				}),
			}),
			buildClip({ id: "b", startSeconds: 11, durationSeconds: 8 }),
		]);
		const snapshot = structuredClone(track);

		const result = reconcileTransitions({ track });

		expect(result.elements[0]?.transitionOut).toBeUndefined();
		expectUnchanged({ mutated: track, snapshot });
	});

	test("clamps a transition that no longer fits the shrunk clip", () => {
		const track = buildTrack([
			buildClip({
				id: "a",
				startSeconds: 0,
				durationSeconds: 10,
				transitionOut: buildTransition({
					durationSeconds: 4,
					isOverlap: false,
				}),
			}),
			buildClip({ id: "b", startSeconds: 10, durationSeconds: 2 }),
		]);
		const snapshot = structuredClone(track);

		const result = reconcileTransitions({ track });

		expect(result.elements[0]?.transitionOut?.duration).toBe(mt(1 * s));
		expectUnchanged({ mutated: track, snapshot });
	});
});
