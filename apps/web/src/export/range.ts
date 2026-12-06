import {
	ZERO_MEDIA_TIME,
	clampMediaTime,
	mediaTime,
	mediaTimeToSeconds,
	type MediaTime,
} from "@/wasm";

export type ExportRange = { start: MediaTime; end: MediaTime };

/** Span covering every given clip, or null when there is nothing to cover. */
export function selectionExportRange({
	elements,
}: {
	elements: { startTime: MediaTime; duration: MediaTime }[];
}): ExportRange | null {
	if (elements.length === 0) return null;

	let start = Number.POSITIVE_INFINITY;
	let end = Number.NEGATIVE_INFINITY;
	for (const { startTime, duration } of elements) {
		start = Math.min(start, startTime);
		end = Math.max(end, startTime + duration);
	}

	return {
		start: mediaTime({ ticks: start }),
		end: mediaTime({ ticks: end }),
	};
}

/** Fit a range inside [0, totalDuration]; null when nothing is left to export. */
export function clampExportRange({
	range,
	totalDuration,
}: {
	range: ExportRange;
	totalDuration: MediaTime;
}): ExportRange | null {
	const start = clampMediaTime({
		time: range.start,
		min: ZERO_MEDIA_TIME,
		max: totalDuration,
	});
	const end = clampMediaTime({
		time: range.end,
		min: ZERO_MEDIA_TIME,
		max: totalDuration,
	});
	if (end <= start) return null;
	return { start, end };
}

/** Absolute timeline ticks of every whole frame that starts inside the range. */
export function frameTimes({
	range,
	ticksPerFrame,
}: {
	range: ExportRange;
	ticksPerFrame: number;
}): MediaTime[] {
	const frameCount = Math.floor((range.end - range.start) / ticksPerFrame);
	const times: MediaTime[] = [];
	for (let index = 0; index < frameCount; index++) {
		times.push(mediaTime({ ticks: range.start + index * ticksPerFrame }));
	}
	return times;
}

/** Copy of every channel limited to the samples the range covers. */
export function sliceChannels({
	channels,
	sampleRate,
	range,
}: {
	channels: Float32Array[];
	sampleRate: number;
	range: ExportRange;
}): Float32Array[] {
	const start = Math.max(
		0,
		Math.round(mediaTimeToSeconds({ time: range.start }) * sampleRate),
	);
	const end = Math.round(mediaTimeToSeconds({ time: range.end }) * sampleRate);
	return channels.map((channel) => channel.slice(start, end));
}
