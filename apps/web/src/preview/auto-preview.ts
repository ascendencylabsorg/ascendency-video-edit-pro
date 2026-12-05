import {
	addMediaTime,
	mediaTime,
	minMediaTime,
	type MediaTime,
	TICKS_PER_SECOND,
} from "@/wasm";

/** How much of the newly added material an auto-preview plays before stopping. */
export const AUTO_PREVIEW_MAX_TICKS = 3 * TICKS_PER_SECOND;

type PlaybackLike = {
	seek: (a: { time: MediaTime }) => void;
	play: () => void;
	pause: () => void;
	getIsPlaying: () => boolean;
	onUpdate: (listener: (time: MediaTime) => void) => () => void;
};

/**
 * Show the user what they just added: seek to the span's start, play it, and
 * pause once playback reaches the end (or the auto-preview cap). Does nothing
 * when playback is already running, so it never interrupts the user's own
 * play. The returned cancel stops watching without pausing.
 */
export function playSpan({
	playback,
	start,
	end,
}: {
	playback: PlaybackLike;
	start: MediaTime;
	end: MediaTime;
}): () => void {
	if (playback.getIsPlaying()) {
		return () => {};
	}

	const stopAt = minMediaTime({
		a: end,
		b: addMediaTime({
			a: start,
			b: mediaTime({ ticks: AUTO_PREVIEW_MAX_TICKS }),
		}),
	});

	let unsubscribe: (() => void) | null = null;
	let stopped = false;

	const stop = () => {
		stopped = true;
		unsubscribe?.();
		unsubscribe = null;
	};

	playback.seek({ time: start });
	playback.play();

	unsubscribe = playback.onUpdate((time) => {
		if (stopped || time < stopAt) return;
		playback.pause();
		stop();
	});

	return stop;
}
