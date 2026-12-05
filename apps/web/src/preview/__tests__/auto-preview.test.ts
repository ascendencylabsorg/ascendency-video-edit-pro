import { describe, expect, test } from "bun:test";
import { AUTO_PREVIEW_MAX_TICKS, playSpan } from "../auto-preview";
import { mediaTimeFromSeconds, type MediaTime } from "@/wasm";

const ticks = (seconds: number) => mediaTimeFromSeconds({ seconds });

/** Records every playback call and lets the test push update ticks by hand. */
function fakePlayback({ isPlaying = false }: { isPlaying?: boolean } = {}) {
	const calls: string[] = [];
	const seeks: MediaTime[] = [];
	const listeners = new Set<(time: MediaTime) => void>();
	let playing = isPlaying;
	let pauses = 0;
	let unsubscribes = 0;

	return {
		calls,
		seeks,
		get pauses() {
			return pauses;
		},
		get unsubscribes() {
			return unsubscribes;
		},
		get listenerCount() {
			return listeners.size;
		},
		playback: {
			seek({ time }: { time: MediaTime }) {
				calls.push("seek");
				seeks.push(time);
			},
			play() {
				calls.push("play");
				playing = true;
			},
			pause() {
				calls.push("pause");
				pauses += 1;
				playing = false;
			},
			getIsPlaying: () => playing,
			onUpdate(listener: (time: MediaTime) => void) {
				calls.push("onUpdate");
				listeners.add(listener);
				return () => {
					unsubscribes += 1;
					listeners.delete(listener);
				};
			},
		},
		/** Deliver one playback update to every live listener, like the frame loop. */
		emit(time: MediaTime) {
			for (const listener of [...listeners]) listener(time);
		},
	};
}

describe("playSpan", () => {
	test("seeks to the start, plays, and pauses once at the end", () => {
		const fake = fakePlayback();
		const start = ticks(2);
		const end = ticks(4);

		playSpan({ playback: fake.playback, start, end });

		expect(fake.calls.slice(0, 2)).toEqual(["seek", "play"]);
		expect(fake.seeks).toEqual([start]);

		fake.emit(ticks(3));
		expect(fake.pauses).toBe(0);

		fake.emit(end);
		expect(fake.pauses).toBe(1);
		expect(fake.listenerCount).toBe(0);

		fake.emit(ticks(5));
		expect(fake.pauses).toBe(1);
	});
});

test("a span longer than the cap pauses at the cap, not the end", () => {
	const fake = fakePlayback();
	const start = ticks(1);

	playSpan({ playback: fake.playback, start, end: ticks(9) });

	fake.emit(ticks(2));
	expect(fake.pauses).toBe(0);

	fake.emit(ticks(4));
	expect(fake.pauses).toBe(1);

	expect(ticks(1) + AUTO_PREVIEW_MAX_TICKS).toBe(ticks(4));
});

test("when playback is already running it neither seeks nor plays", () => {
	const fake = fakePlayback({ isPlaying: true });

	const cancel = playSpan({
		playback: fake.playback,
		start: ticks(0),
		end: ticks(2),
	});

	expect(fake.calls).toEqual([]);
	cancel();
	expect(fake.unsubscribes).toBe(0);
	expect(fake.pauses).toBe(0);
});

test("cancelling before the end unsubscribes and never pauses", () => {
	const fake = fakePlayback();
	const start = ticks(0);
	const end = ticks(2);

	const cancel = playSpan({ playback: fake.playback, start, end });

	fake.emit(ticks(1));
	cancel();

	expect(fake.unsubscribes).toBe(1);
	expect(fake.listenerCount).toBe(0);

	fake.emit(end);
	expect(fake.pauses).toBe(0);
});
