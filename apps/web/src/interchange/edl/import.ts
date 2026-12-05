import type {
	OtioClip,
	OtioExternalReference,
	OtioGap,
	OtioRationalTime,
	OtioStack,
	OtioTimeRange,
	OtioTimeline,
	OtioTrack,
	OtioTrackItem,
} from "../otio/types";

/** One CMX3600 edit event, in whole frames. */
export interface EdlEvent {
	number: number;
	reel: string;
	track: string;
	sourceIn: number;
	sourceOut: number;
	recordIn: number;
	recordOut: number;
	clipName: string | null;
}

export type ParseEdlResult =
	| { ok: true; title: string; events: EdlEvent[]; warnings: string[] }
	| { ok: false; error: string };

/** An EDL past this size is not one anyone could edit, and not one we read. */
const MAX_EDL_CHARACTERS = 5_000_000;

const DEFAULT_TITLE = "Imported timeline";

const AUDIO_WARNING = "Audio-only events are not imported.";
const DROP_FRAME_WARNING = "Drop-frame timecode read as non-drop.";
const NO_EVENTS_ERROR = "No edit events found in this EDL.";
const TOO_LARGE_ERROR = "This EDL is too large.";

const CLIP_NAME_PREFIX = "* FROM CLIP NAME:";

/**
 * `001  AX       V     C        00:00:01:00 ...`
 *
 * The transition column holds `C` for a cut; a dissolve puts a three-digit
 * duration after its `D`, and a wipe carries one inside its `W###` code.
 */
const EVENT_LINE =
	/^(\d{3,6})\s+(\S+)\s+(\S+)\s+(\S+)(?:\s+(\d{3}))?\s+(\d\d:\d\d:\d\d[:;]\d\d)\s+(\d\d:\d\d:\d\d[:;]\d\d)\s+(\d\d:\d\d:\d\d[:;]\d\d)\s+(\d\d:\d\d:\d\d[:;]\d\d)\s*$/;

const TIMECODE = /^(\d\d):(\d\d):(\d\d)[:;](\d\d)$/;

function timecodeToFrames({
	timecode,
	fps,
}: {
	timecode: string;
	fps: number;
}): number {
	const match = TIMECODE.exec(timecode);
	if (!match) return 0;
	const hours = Number(match[1]);
	const minutes = Number(match[2]);
	const seconds = Number(match[3]);
	const frames = Number(match[4]);
	return ((hours * 60 + minutes) * 60 + seconds) * fps + frames;
}

/**
 * CMX3600 text in, the events it describes out. Pure: reads only its arguments
 * and reports everything it had to leave behind as a warning.
 */
export function parseEdl({
	text,
	fps,
}: {
	text: string;
	fps: number;
}): ParseEdlResult {
	if (text.length > MAX_EDL_CHARACTERS) {
		return { ok: false, error: TOO_LARGE_ERROR };
	}

	const events: EdlEvent[] = [];
	const warnings: string[] = [];
	let title = DEFAULT_TITLE;
	let previous: EdlEvent | undefined;
	let sawEventLine = false;
	let sawDropFrame = false;
	let sawAudioOnly = false;

	for (const rawLine of text.split(/\r?\n/)) {
		const line = rawLine.trim();
		if (line.length === 0) continue;

		const upper = line.toUpperCase();
		if (upper.startsWith("TITLE:")) {
			const named = line.slice("TITLE:".length).trim();
			if (named.length > 0) title = named;
			previous = undefined;
			continue;
		}
		if (upper.startsWith("FCM:")) {
			// "NON-DROP FRAME" is the normal case; only a leading "DROP FRAME"
			// means the timecodes count drop frames.
			const fcm = line
				.slice(line.indexOf(":") + 1)
				.trim()
				.toUpperCase();
			if (!sawDropFrame && fcm.startsWith("DROP FRAME")) {
				warnings.push(DROP_FRAME_WARNING);
				sawDropFrame = true;
			}
			previous = undefined;
			continue;
		}
		if (upper.startsWith(CLIP_NAME_PREFIX)) {
			const name = line.slice(CLIP_NAME_PREFIX.length).trim();
			if (previous !== undefined && name.length > 0) {
				previous.clipName = name;
			}
			continue;
		}

		const match = EVENT_LINE.exec(line);
		if (!match) continue;
		sawEventLine = true;
		previous = undefined;

		const track = match[3] ?? "";
		if (!track.toUpperCase().startsWith("V")) {
			if (!sawAudioOnly) {
				warnings.push(AUDIO_WARNING);
				sawAudioOnly = true;
			}
			continue;
		}

		const number = Number(match[1]);
		const event: EdlEvent = {
			number,
			reel: match[2] ?? "",
			track,
			sourceIn: timecodeToFrames({ timecode: match[6] ?? "", fps }),
			sourceOut: timecodeToFrames({ timecode: match[7] ?? "", fps }),
			recordIn: timecodeToFrames({ timecode: match[8] ?? "", fps }),
			recordOut: timecodeToFrames({ timecode: match[9] ?? "", fps }),
			clipName: null,
		};

		if ((match[4] ?? "").toUpperCase() !== "C") {
			warnings.push(`Event ${number}: only cuts are imported.`);
		}

		events.push(event);
		previous = event;
	}

	if (!sawEventLine) return { ok: false, error: NO_EVENTS_ERROR };

	return { ok: true, title, events, warnings };
}

function rational({
	frames,
	fps,
}: {
	frames: number;
	fps: number;
}): OtioRationalTime {
	return { OTIO_SCHEMA: "RationalTime.1", value: frames, rate: fps };
}

function gap({ frames, fps }: { frames: number; fps: number }): OtioGap {
	return {
		OTIO_SCHEMA: "Gap.1",
		name: "",
		source_range: {
			OTIO_SCHEMA: "TimeRange.1",
			start_time: rational({ frames: 0, fps }),
			duration: rational({ frames, fps }),
		},
		effects: [],
		markers: [],
		enabled: true,
		metadata: {},
	};
}

/** The clip name is all an EDL has to match the project's media against. */
function clip({
	event,
	durationFrames,
	fps,
}: {
	event: EdlEvent;
	durationFrames: number;
	fps: number;
}): OtioClip {
	const name = event.clipName ?? event.reel;
	const sourceRange: OtioTimeRange = {
		OTIO_SCHEMA: "TimeRange.1",
		start_time: rational({ frames: event.sourceIn, fps }),
		duration: rational({ frames: durationFrames, fps }),
	};
	const reference: OtioExternalReference = {
		OTIO_SCHEMA: "ExternalReference.1",
		name,
		target_url: name,
		available_range: null,
		available_image_bounds: null,
		metadata: {},
	};

	return {
		OTIO_SCHEMA: "Clip.2",
		name,
		source_range: sourceRange,
		media_references: { DEFAULT_MEDIA: reference },
		active_media_reference_key: "DEFAULT_MEDIA",
		effects: [],
		markers: [],
		enabled: true,
		metadata: {},
	};
}

/**
 * One video track that reads record time from the earliest event. Pure: reads
 * only its arguments, so it can be handed straight to `importOtioTimeline`.
 */
export function edlToOtio({
	title,
	events,
	fps,
}: {
	title: string;
	events: EdlEvent[];
	fps: number;
}): OtioTimeline {
	const ordered = [...events].sort((a, b) => a.recordIn - b.recordIn);
	const origin = ordered[0]?.recordIn ?? 0;
	const children: OtioTrackItem[] = [];
	let cursor = 0;

	for (const event of ordered) {
		const placed = Math.max(0, event.recordIn - origin, cursor);
		if (placed > cursor) children.push(gap({ frames: placed - cursor, fps }));

		const durationFrames = Math.max(0, event.sourceOut - event.sourceIn);
		children.push(clip({ event, durationFrames, fps }));
		cursor = placed + durationFrames;
	}

	const track: OtioTrack = {
		OTIO_SCHEMA: "Track.1",
		name: "Main",
		kind: "Video",
		source_range: null,
		effects: [],
		markers: [],
		enabled: true,
		metadata: {},
		children,
	};

	const stack: OtioStack = {
		OTIO_SCHEMA: "Stack.1",
		name: title,
		source_range: null,
		effects: [],
		markers: [],
		enabled: true,
		metadata: {},
		children: [track],
	};

	return {
		OTIO_SCHEMA: "Timeline.1",
		name: title,
		global_start_time: null,
		tracks: stack,
		metadata: {},
	};
}
