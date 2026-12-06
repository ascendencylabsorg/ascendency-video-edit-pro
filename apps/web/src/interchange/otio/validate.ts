/* eslint-disable opencut/prefer-object-params -- parseOtio takes the file text, not a bag of options. */

/**
 * Parse untrusted OpenTimelineIO text into a timeline we can import.
 *
 * A `.otio` file may come from any editor (or from anyone). Nothing here
 * trusts the JSON: sizes are capped, walking is iterative, and any item we
 * cannot represent is dropped with a warning instead of failing the import.
 */

import type { OtioTimeline, OtioTrack, OtioTrackItem } from "./types";

/** 50M characters of JSON is far beyond any real edit, and still parseable. */
const MAX_CHARACTERS = 50_000_000;

/** Objects nested deeper than this are treated as hostile rather than odd. */
const MAX_DEPTH = 64;

/** A timeline with more objects than this is not a timeline anyone can edit. */
const MAX_OBJECTS = 100_000;

const TOO_LARGE = "Timeline is too large to import.";

export type ParseOtioResult =
	| { ok: true; timeline: OtioTimeline; warnings: string[] }
	| { ok: false; error: string };

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** `"Clip.2"` -> `"Clip"`. Any version number is accepted. */
export function schemaKind(value: unknown): string {
	if (!isRecord(value)) return "";
	const schema = value.OTIO_SCHEMA;
	if (typeof schema !== "string") return "";
	const dot = schema.indexOf(".");
	return dot === -1 ? schema : schema.slice(0, dot);
}

function schemaName(value: unknown): string {
	if (!isRecord(value)) return "unknown";
	return typeof value.OTIO_SCHEMA === "string" ? value.OTIO_SCHEMA : "unknown";
}

/**
 * Depth and object caps, walked with an explicit stack. Arrays add a level so a
 * document cannot hide depth behind thousands of nested `[[]]` wrappers.
 */
function exceedsCaps(root: unknown): boolean {
	const stack: { value: unknown; depth: number }[] = [
		{ value: root, depth: 1 },
	];
	let objects = 0;

	while (stack.length > 0) {
		const entry = stack.pop();
		if (entry === undefined) break;
		const { value, depth } = entry;

		if (Array.isArray(value)) {
			if (depth > MAX_DEPTH) return true;
			for (const child of value) {
				stack.push({ value: child, depth: depth + 1 });
			}
			continue;
		}
		if (!isRecord(value)) continue;

		if (depth > MAX_DEPTH) return true;

		objects += 1;
		if (objects > MAX_OBJECTS) return true;

		for (const child of Object.values(value)) {
			stack.push({ value: child, depth: depth + 1 });
		}
	}

	return false;
}

function isTrackItem(value: unknown): value is OtioTrackItem {
	const kind = schemaKind(value);
	return kind === "Clip" || kind === "Gap" || kind === "Transition";
}

/** Drop compound clips and items we have no representation for. */
function pruneTrack({
	track,
	warnings,
}: {
	track: OtioTrack;
	warnings: string[];
}): void {
	const name = typeof track.name === "string" ? track.name : "";
	const children = Array.isArray(track.children) ? track.children : [];

	track.children = children.filter((item: unknown) => {
		if (isTrackItem(item)) return true;
		if (schemaKind(item) === "Stack") {
			warnings.push(`Skipped a nested stack (compound clip) on track ${name}.`);
		} else {
			warnings.push(
				`Skipped an unsupported item (${schemaName(item)}) on track ${name}.`,
			);
		}
		return false;
	});
}

/** Mutates the parsed tree: the document is ours once `JSON.parse` returns. */
function pruneTimeline(timeline: OtioTimeline, warnings: string[]): void {
	const stack = timeline.tracks;
	const tracks = Array.isArray(stack.children) ? stack.children : [];

	for (const track of tracks) {
		if (schemaKind(track) !== "Track") {
			warnings.push(`Skipped an unsupported track (${schemaName(track)}).`);
			continue;
		}
		pruneTrack({ track, warnings });
	}
}

/** A document we can walk: timeline, stack, track children. */
function isTimelineDocument(value: unknown): value is OtioTimeline {
	const schema = isRecord(value) ? value.OTIO_SCHEMA : undefined;
	return (
		typeof schema === "string" &&
		schema.startsWith("Timeline.") &&
		isRecord(value) &&
		isRecord(value.tracks) &&
		schemaKind(value.tracks) === "Stack"
	);
}

export function parseOtio(text: string): ParseOtioResult {
	if (typeof text !== "string") {
		return { ok: false, error: "This file is not valid OpenTimelineIO JSON." };
	}
	if (text.length > MAX_CHARACTERS) {
		return { ok: false, error: "File is too large to import." };
	}

	let root: unknown;
	try {
		root = JSON.parse(text);
	} catch {
		return { ok: false, error: "This file is not valid OpenTimelineIO JSON." };
	}

	if (!isTimelineDocument(root)) {
		return {
			ok: false,
			error: "This file does not contain an OTIO timeline.",
		};
	}

	if (exceedsCaps(root)) {
		return { ok: false, error: TOO_LARGE };
	}

	const warnings: string[] = [];
	pruneTimeline(root, warnings);

	return { ok: true, timeline: root, warnings };
}
