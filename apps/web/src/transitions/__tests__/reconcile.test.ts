import { describe, expect, test } from "bun:test";
import type { MediaTime } from "@/wasm";
import type { SceneTracks, VideoElement, VideoTrack } from "@/timeline";
import { reconcileSceneTracks } from "../index";
import type { Transition } from "../types";

const s = 120_000;

// eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- MediaTime is a plain number at runtime.
const mt = (value: number): MediaTime => value as MediaTime;

function buildTransition({
	durationSeconds,
	isOverlap = false,
	id = "transition-1",
}: {
	durationSeconds: number;
	isOverlap?: boolean;
	id?: string;
}): Transition {
	return {
		id,
		presetId: isOverlap ? "crossfade" : "fade",
		duration: mt(durationSeconds * s),
		isOverlap,
	};
}

function buildClip({
	id,
	startSeconds,
	durationSeconds,
	transitionOut,
}: {
	id: string;
	startSeconds: number;
	durationSeconds: number;
	transitionOut?: Transition;
}): VideoElement {
	return {
		id,
		name: id,
		type: "video",
		mediaId: "media-1",
		startTime: mt(startSeconds * s),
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

function buildSceneTracks(main: VideoTrack): SceneTracks {
	return { overlay: [], main, audio: [] };
}

describe("reconcileSceneTracks", () => {
	test("returns the identical object when there are no transitions", () => {
		const tracks = buildSceneTracks(
			buildTrack([
				buildClip({ id: "a", startSeconds: 0, durationSeconds: 10 }),
				buildClip({ id: "b", startSeconds: 10, durationSeconds: 10 }),
			]),
		);

		expect(reconcileSceneTracks(tracks)).toBe(tracks);
	});

	test("returns the identical object when every transition is valid", () => {
		const a = buildClip({
			id: "a",
			startSeconds: 0,
			durationSeconds: 10,
			transitionOut: buildTransition({ durationSeconds: 1 }),
		});
		const b = buildClip({ id: "b", startSeconds: 10, durationSeconds: 10 });
		const tracks = buildSceneTracks(buildTrack([a, b]));

		const result = reconcileSceneTracks(tracks);

		expect(result).toBe(tracks);
		expect(result.main).toBe(tracks.main);
		expect(result.main.elements[0]).toBe(a);
		expect(result.main.elements[1]).toBe(b);
	});

	test("removes a transition whose next clip was deleted", () => {
		const leading = buildClip({ id: "z", startSeconds: 0, durationSeconds: 5 });
		const a = buildClip({
			id: "a",
			startSeconds: 5,
			durationSeconds: 10,
			transitionOut: buildTransition({ durationSeconds: 1 }),
		});
		const tracks = buildSceneTracks(buildTrack([leading, a]));

		const result = reconcileSceneTracks(tracks);

		expect(result).not.toBe(tracks);
		expect(result.main).not.toBe(tracks.main);
		expect(result.main.elements[1]).not.toBe(a);
		expect(result.main.elements[1]?.transitionOut).toBeUndefined();
		expect(result.main.elements[0]).toBe(leading);
		expect(result.overlay).toBe(tracks.overlay);
		expect(result.audio).toBe(tracks.audio);
	});

	test("removes a transition when the next clip moved away leaving a gap", () => {
		const tracks = buildSceneTracks(
			buildTrack([
				buildClip({
					id: "a",
					startSeconds: 0,
					durationSeconds: 10,
					transitionOut: buildTransition({ durationSeconds: 1 }),
				}),
				buildClip({ id: "b", startSeconds: 11, durationSeconds: 10 }),
			]),
		);

		const result = reconcileSceneTracks(tracks);

		expect(result.main.elements[0]?.transitionOut).toBeUndefined();
	});

	test("clamps a transition that is longer than the trimmed clips allow", () => {
		const tracks = buildSceneTracks(
			buildTrack([
				buildClip({
					id: "a",
					startSeconds: 0,
					durationSeconds: 10,
					transitionOut: buildTransition({ durationSeconds: 4 }),
				}),
				buildClip({ id: "b", startSeconds: 10, durationSeconds: 1 }),
			]),
		);

		const result = reconcileSceneTracks(tracks);

		// Half of the shorter (1 s) clip.
		expect(result.main.elements[0]?.transitionOut?.duration).toBe(mt(0.5 * s));
	});

	test("keeps the transition when the outgoing clip is split at its middle", () => {
		const transition = buildTransition({ durationSeconds: 1 });
		const a1 = buildClip({ id: "a1", startSeconds: 0, durationSeconds: 5 });
		const a2 = buildClip({
			id: "a2",
			startSeconds: 5,
			durationSeconds: 5,
			transitionOut: transition,
		});
		const b = buildClip({ id: "b", startSeconds: 10, durationSeconds: 10 });
		const tracks = buildSceneTracks(buildTrack([a1, a2, b]));

		const result = reconcileSceneTracks(tracks);

		expect(result).toBe(tracks);
		expect(result.main.elements[1]?.transitionOut).toBe(transition);
	});

	test("keeps an overlap transition while the next clip sits exactly duration earlier", () => {
		const tracks = buildSceneTracks(
			buildTrack([
				buildClip({
					id: "a",
					startSeconds: 0,
					durationSeconds: 10,
					transitionOut: buildTransition({
						durationSeconds: 1,
						isOverlap: true,
					}),
				}),
				buildClip({ id: "b", startSeconds: 9, durationSeconds: 10 }),
			]),
		);

		const result = reconcileSceneTracks(tracks);

		expect(result).toBe(tracks);
		expect(result.main.elements[0]?.transitionOut?.isOverlap).toBe(true);
	});

	test("removes only the invalid transition out of two", () => {
		const a = buildClip({
			id: "a",
			startSeconds: 0,
			durationSeconds: 10,
			transitionOut: buildTransition({ durationSeconds: 1, id: "t-a" }),
		});
		const b = buildClip({
			id: "b",
			startSeconds: 10,
			durationSeconds: 10,
			transitionOut: buildTransition({ durationSeconds: 1, id: "t-b" }),
		});
		const c = buildClip({ id: "c", startSeconds: 25, durationSeconds: 10 });
		const tracks = buildSceneTracks(buildTrack([a, b, c]));

		const result = reconcileSceneTracks(tracks);

		expect(result.main.elements[0]).toBe(a);
		expect(result.main.elements[0]?.transitionOut?.id).toBe("t-a");
		expect(result.main.elements[1]?.transitionOut).toBeUndefined();
		expect(result.main.elements[2]).toBe(c);
	});
});
