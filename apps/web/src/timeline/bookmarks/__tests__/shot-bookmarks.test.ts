import { describe, expect, test } from "bun:test";
import {
	SHOT_BOOKMARK_COLOR,
	SHOT_BOOKMARK_NOTE,
	shotTimesOnTimeline,
} from "../shot-bookmarks";

const PER_SECOND = 120_000;
const s = (seconds: number): number => seconds * PER_SECOND;

const fps30 = { numerator: 30, denominator: 1 };

const clip = () => ({
	startTime: s(1),
	duration: s(5),
	trimStart: s(2),
});

describe("shotTimesOnTimeline", () => {
	test("maps source seconds onto timeline ticks, dropping cuts outside the clip", () => {
		const times = shotTimesOnTimeline({
			cutSeconds: [2.5, 4, 9],
			element: clip(),
			fps: fps30,
		});

		expect(times).toEqual([180_000, 360_000]);
	});

	test("divides by the retime rate", () => {
		const times = shotTimesOnTimeline({
			cutSeconds: [4],
			element: { ...clip(), retime: { rate: 2 } },
			fps: fps30,
		});

		// 120_000 + (480_000 - 240_000) / 2
		expect(times).toEqual([s(2)]);
	});

	test("snaps cuts to the nearest frame", () => {
		const times = shotTimesOnTimeline({
			cutSeconds: [2.51],
			element: clip(),
			fps: fps30,
		});

		expect(times).toEqual([180_000]);
	});

	test("collapses cuts that snap to the same frame", () => {
		const times = shotTimesOnTimeline({
			cutSeconds: [2.5, 2.5, 2.5001],
			element: clip(),
			fps: fps30,
		});

		expect(times).toEqual([180_000]);
	});

	test("drops a cut landing exactly on the clip start", () => {
		const times = shotTimesOnTimeline({
			cutSeconds: [2],
			element: clip(),
			fps: fps30,
		});

		expect(times).toEqual([]);
	});
});

describe("shot bookmark constants", () => {
	test("names and colours shot bookmarks", () => {
		expect(SHOT_BOOKMARK_NOTE).toBe("Shot");
		expect(SHOT_BOOKMARK_COLOR).toBe("#38BDF8");
	});
});
