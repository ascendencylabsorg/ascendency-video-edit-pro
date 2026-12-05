/* eslint-disable opencut/prefer-object-params -- builders mirror the FCPXML element shape. */
import type {
	ImportMediaAsset,
	ImportOtioResult,
} from "@/interchange/otio/import";
import { buildElementFromMedia } from "@/timeline/element-utils";
import type {
	AudioTrack,
	Bookmark,
	ImageElement,
	OverlayTrack,
	TimelineElement,
	TrackType,
	UploadAudioElement,
	VideoElement,
	VideoTrack,
} from "@/timeline/types";
import { ZERO_MEDIA_TIME, mediaTime } from "@/wasm";
import { type XmlElement, parseXml } from "./parse-xml";
import { TICKS_PER_SECOND } from "./time";

export interface ImportFcpxmlInput {
	text: string;
	mediaAssets: ImportMediaAsset[];
	makeId: () => string;
}

export type ImportFcpxmlResult =
	{ ok: true; result: ImportOtioResult } | { ok: false; error: string };

const TIME = /^(-?\d+)(?:\/(\d+))?s$/;
const VERSION = /^(\d+)\.(\d+)$/;

/** The element shapes a media asset can become (text/graphic have no media). */
type MediaElement = VideoElement | ImageElement | UploadAudioElement;

/** Spine and lane children that carry media we can turn into an element. */
const CLIP_KINDS = new Set(["asset-clip", "video", "audio"]);

/** Story elements with no representation in the editor yet. */
const SKIPPED_KINDS = new Set([
	"title",
	"clip",
	"ref-clip",
	"sync-clip",
	"mc-clip",
	"audition",
	"caption",
]);

/**
 * `"0s"` / `"5s"` / `"1001/30000s"` -> integer MediaTime ticks. Rational
 * seconds are the only time form FCPXML writes, so anything else is a file we
 * cannot trust that field from.
 */
export function parseFcpxmlTime(value: string | undefined): number | undefined {
	if (value === undefined) return undefined;
	const match = TIME.exec(value.trim());
	if (match === null) return undefined;

	const numerator = Number(match[1]);
	const denominator = match[2] === undefined ? 1 : Number(match[2]);
	if (!Number.isFinite(numerator) || !Number.isFinite(denominator)) {
		return undefined;
	}
	if (denominator === 0) return undefined;

	return Math.round((numerator / denominator) * TICKS_PER_SECOND);
}

/** Whole seconds for a human warning, never used for an FCPXML time attribute. */
function secondsOf(ticks: number): string {
	const seconds = ticks / TICKS_PER_SECOND;
	return Number.isInteger(seconds)
		? String(seconds)
		: String(Number(seconds.toFixed(3)));
}

function unreadableWarning(name: string): string {
	return `Skipped "${name}": unreadable time.`;
}

function unsupportedWarning({
	kind,
	name,
	time,
}: {
	kind: string;
	name: string;
	time: number;
}): string {
	return `Skipped ${kind} "${name}" at ${secondsOf(time)}s: not supported yet.`;
}

/** Basename of a URL or path, decoded and lower-cased for matching. */
function basenameOf(value: string): string {
	let path = value;
	const scheme = path.indexOf("://");
	if (scheme !== -1) path = path.slice(scheme + 3);
	const firstSlash = path.indexOf("/");
	if (firstSlash !== -1) path = path.slice(firstSlash + 1);
	path = path.split(/[?#]/)[0] ?? path;
	path = path.replaceAll("\\", "/");
	const segments = path.split("/");
	const last = segments[segments.length - 1] ?? "";
	try {
		return decodeURIComponent(last).toLowerCase();
	} catch {
		return last.toLowerCase();
	}
}

function childrenNamed(node: XmlElement, name: string): XmlElement[] {
	return node.children.filter((child) => child.name === name);
}

function firstNamed(node: XmlElement, name: string): XmlElement | undefined {
	return node.children.find((child) => child.name === name);
}

function findAll(node: XmlElement, name: string): XmlElement[] {
	const found: XmlElement[] = [];
	const stack: XmlElement[] = [node];
	while (stack.length > 0) {
		const current = stack.pop();
		if (current === undefined) continue;
		for (const child of current.children) {
			if (child.name === name) found.push(child);
			stack.push(child);
		}
	}
	return found;
}

/** Asset id -> the name and media URL the file recorded for it. */
interface FcpxmlAsset {
	name: string;
	src?: string;
	duration?: number;
}

function readAssets(
	resources: XmlElement | undefined,
): Map<string, FcpxmlAsset> {
	const assets = new Map<string, FcpxmlAsset>();
	if (resources === undefined) return assets;

	for (const element of findAll(resources, "asset")) {
		const id = element.attributes.id;
		if (id === undefined || assets.has(id)) continue;
		// 1.9+ nests the URL in <media-rep>; 1.8 puts it on the asset itself.
		const mediaRep = firstNamed(element, "media-rep");
		const src = mediaRep?.attributes.src ?? element.attributes.src;
		const asset: FcpxmlAsset = { name: element.attributes.name ?? "" };
		if (src !== undefined) asset.src = src;
		const duration = parseFcpxmlTime(element.attributes.duration);
		if (duration !== undefined) asset.duration = duration;
		assets.set(id, asset);
	}

	return assets;
}

/** Match each FCPXML asset to a media asset by URL basename, then by name. */
function matchAssets({
	mediaAssets,
	entries,
}: {
	mediaAssets: readonly ImportMediaAsset[];
	entries: ReadonlyMap<string, FcpxmlAsset>;
}): Map<string, ImportMediaAsset> {
	const byBasename = new Map<string, ImportMediaAsset>();
	const byName = new Map<string, ImportMediaAsset>();
	for (const asset of mediaAssets) {
		const key = basenameOf(asset.name);
		if (!byBasename.has(key)) byBasename.set(key, asset);
		const nameKey = asset.name.toLowerCase();
		if (!byName.has(nameKey)) byName.set(nameKey, asset);
	}

	const matched = new Map<string, ImportMediaAsset>();
	for (const [id, entry] of entries) {
		const found =
			(entry.src === undefined
				? undefined
				: byBasename.get(basenameOf(entry.src))) ??
			(entry.name.length === 0
				? undefined
				: (byBasename.get(entry.name.toLowerCase()) ??
					byName.get(entry.name.toLowerCase())));
		if (found !== undefined) matched.set(id, found);
	}
	return matched;
}

interface WalkContext {
	entries: Map<string, FcpxmlAsset>;
	matched: Map<string, ImportMediaAsset>;
	lanes: Map<number, TimelineElement[]>;
	main: (VideoElement | ImageElement)[];
	bookmarks: Bookmark[];
	warnings: string[];
	unmatched: string[];
	makeId: () => string;
	usedIds: Set<string>;
}

/** FCPXML asset id -> media asset, reporting the ones we cannot place. */
function lookupAsset(
	ref: string | undefined,
	context: WalkContext,
): ImportMediaAsset | undefined {
	if (ref === undefined) return undefined;

	const matched = context.matched.get(ref);
	if (matched !== undefined) return matched;

	const entry = context.entries.get(ref);
	context.unmatched.push(entry?.src ?? entry?.name ?? ref);
	return undefined;
}

function laneElements(context: WalkContext, lane: number): TimelineElement[] {
	const existing = context.lanes.get(lane);
	if (existing !== undefined) return existing;
	const created: TimelineElement[] = [];
	context.lanes.set(lane, created);
	return created;
}

interface ClipTiming {
	/** Position inside the parent time, in ticks. */
	offset: number;
	/** Local timeline start, i.e. the source in point. */
	start: number;
	duration: number;
}

function readTiming(
	element: XmlElement,
	fallbackOffset: number,
): ClipTiming | undefined {
	const offset =
		element.attributes.offset === undefined
			? fallbackOffset
			: parseFcpxmlTime(element.attributes.offset);
	const start =
		element.attributes.start === undefined
			? 0
			: parseFcpxmlTime(element.attributes.start);
	const duration = parseFcpxmlTime(element.attributes.duration);
	if (offset === undefined || start === undefined || duration === undefined) {
		return undefined;
	}
	return { offset, start, duration };
}

function buildMediaElement({
	asset,
	name,
	timing,
	startTime,
	mediaType,
	hidden,
	sourceDuration,
	context,
}: {
	asset: ImportMediaAsset;
	name: string;
	timing: ClipTiming;
	startTime: number;
	mediaType: ImportMediaAsset["type"];
	hidden: boolean;
	sourceDuration?: number;
	context: WalkContext;
}): MediaElement {
	const built = buildElementFromMedia({
		mediaId: asset.id,
		mediaType,
		name: name.length > 0 ? name : asset.name,
		duration: mediaTime({ ticks: timing.duration }),
		startTime: mediaTime({ ticks: startTime }),
	});
	const id = context.makeId();
	context.usedIds.add(id);

	const element: TimelineElement = { ...built, id };
	element.trimStart = mediaTime({ ticks: Math.max(0, timing.start) });
	element.trimEnd = ZERO_MEDIA_TIME;
	if (sourceDuration !== undefined) {
		element.sourceDuration = mediaTime({ ticks: sourceDuration });
	}
	if (hidden && "hidden" in element) element.hidden = true;
	// eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- a media type only ever builds a media element.
	return element as MediaElement;
}

function readMarkers({
	element,
	position,
	start,
	context,
}: {
	element: XmlElement;
	position: number;
	start: number;
	context: WalkContext;
}): void {
	for (const marker of childrenNamed(element, "marker")) {
		const markerStart = parseFcpxmlTime(marker.attributes.start);
		if (markerStart === undefined) continue;
		const time = Math.max(0, position + (markerStart - start));
		const bookmark: Bookmark = { time: mediaTime({ ticks: time }) };
		const note = marker.attributes.value ?? marker.attributes.note;
		if (note !== undefined && note.length > 0) bookmark.note = note;
		context.bookmarks.push(bookmark);
	}
}

/** Anchored children: lane > 0 overlays, lane < 0 audio, lane 0 the main track. */
function walkAnchored({
	parent,
	timing,
	context,
}: {
	parent: XmlElement;
	timing: ClipTiming;
	context: WalkContext;
}): void {
	for (const child of parent.children) {
		const kind = child.name;
		if (kind === "marker" || kind === "transition") continue;
		const name = child.attributes.name ?? "";

		const laneValue = child.attributes.lane;
		const lane = laneValue === undefined ? 0 : Number(laneValue);
		if (!Number.isInteger(lane)) continue;

		if (SKIPPED_KINDS.has(kind)) {
			const offset = parseFcpxmlTime(child.attributes.offset) ?? 0;
			context.warnings.push(
				unsupportedWarning({
					kind,
					name,
					time: timing.offset + (offset - timing.start),
				}),
			);
			continue;
		}
		if (!CLIP_KINDS.has(kind)) continue;

		const inner = readTiming(child, 0);
		if (inner === undefined) {
			context.warnings.push(unreadableWarning(name));
			continue;
		}

		const asset = lookupAsset(child.attributes.ref, context);
		if (asset === undefined) continue;

		if (lane > 0 && asset.type === "audio") {
			context.warnings.push(
				`Skipped audio clip "${name.length > 0 ? name : asset.name}" on a video track; it needs an audio track.`,
			);
			continue;
		}

		const startTime = timing.offset + (inner.offset - timing.start);
		const element = buildMediaElement({
			asset,
			name,
			timing: inner,
			startTime,
			mediaType: lane < 0 ? "audio" : asset.type,
			hidden: child.attributes.enabled === "0",
			sourceDuration: context.entries.get(child.attributes.ref ?? "")?.duration,
			context,
		});

		if (lane === 0) {
			if (element.type !== "audio") context.main.push(element);
			else laneElements(context, -1).push(element);
		} else {
			laneElements(context, lane).push(element);
		}

		readMarkers({
			element: child,
			position: startTime,
			start: inner.start,
			context,
		});
	}
}

function walkSpine(spine: XmlElement, context: WalkContext): void {
	let cursor = 0;
	let previous: VideoElement | ImageElement | undefined;

	for (const child of spine.children) {
		const kind = child.name;
		const name = child.attributes.name ?? "";

		if (kind === "gap") {
			const timing = readTiming(child, cursor);
			if (timing === undefined) {
				context.warnings.push(
					unreadableWarning(name.length > 0 ? name : "gap"),
				);
				continue;
			}
			readMarkers({
				element: child,
				position: timing.offset,
				start: timing.start,
				context,
			});
			cursor = timing.offset + timing.duration;
			previous = undefined;
			continue;
		}

		if (kind === "transition") {
			const duration = parseFcpxmlTime(child.attributes.duration);
			if (duration === undefined) {
				context.warnings.push(
					unreadableWarning(name.length > 0 ? name : "transition"),
				);
				continue;
			}
			if (previous === undefined) {
				context.warnings.push("Skipped a transition with no clip before it.");
				continue;
			}
			const transitionName = name.length > 0 ? name : "transition";
			if (transitionName !== "fade" && transitionName !== "Cross Dissolve") {
				context.warnings.push(
					`Transition "${transitionName}" imported as Fade.`,
				);
			}
			previous.transitionOut = {
				id: context.makeId(),
				presetId: "fade",
				duration: mediaTime({ ticks: duration }),
				isOverlap: false,
			};
			continue;
		}

		if (SKIPPED_KINDS.has(kind)) {
			const offset = parseFcpxmlTime(child.attributes.offset) ?? cursor;
			context.warnings.push(unsupportedWarning({ kind, name, time: offset }));
			const duration = parseFcpxmlTime(child.attributes.duration);
			if (duration !== undefined) cursor = offset + duration;
			previous = undefined;
			continue;
		}

		if (!CLIP_KINDS.has(kind)) continue;

		const timing = readTiming(child, cursor);
		if (timing === undefined) {
			context.warnings.push(unreadableWarning(name));
			previous = undefined;
			continue;
		}

		const asset = lookupAsset(child.attributes.ref, context);
		if (asset === undefined) {
			// Cursor unaffected: the file still says where the next clip starts.
			previous = undefined;
			continue;
		}

		const element = buildMediaElement({
			asset,
			name,
			timing,
			startTime: timing.offset,
			mediaType: kind === "audio" ? "audio" : asset.type,
			hidden: child.attributes.enabled === "0",
			sourceDuration: context.entries.get(child.attributes.ref ?? "")?.duration,
			context,
		});

		if (element.type === "audio") {
			// A spine audio clip has no main-track slot in the editor; the first
			// audio track holds it instead of dropping it.
			laneElements(context, -1).push(element);
			previous = undefined;
		} else {
			context.main.push(element);
			previous = element;
		}

		readMarkers({
			element: child,
			position: timing.offset,
			start: timing.start,
			context,
		});
		walkAnchored({ parent: child, timing, context });
		cursor = timing.offset + timing.duration;
	}
}

/** Element mix decides which overlay track shape can hold it. */
function overlayType(elements: TimelineElement[]): TrackType {
	if (elements.length === 0) return "video";
	if (elements.every((element) => element.type === "text")) return "text";
	if (elements.every((element) => element.type === "effect")) return "effect";
	if (
		elements.every(
			(element) => element.type === "sticker" || element.type === "graphic",
		)
	) {
		return "graphic";
	}
	return "video";
}

function toOverlayTrack({
	id,
	name,
	elements,
}: {
	id: string;
	name: string;
	elements: TimelineElement[];
}): OverlayTrack {
	const type = overlayType(elements);
	const track = {
		id,
		name,
		type,
		elements,
		hidden: false,
		...(type === "video" ? { muted: false } : {}),
	};
	// eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- the element mix decides which overlay shape holds it.
	return track as unknown as OverlayTrack;
}

/** Markers arrive in file order; bookmarks are sorted and unique by time. */
function sortedBookmarks(bookmarks: Bookmark[]): Bookmark[] {
	const sorted = [...bookmarks].sort((a, b) => a.time - b.time);
	const seen = new Set<number>();
	const unique: Bookmark[] = [];
	for (const bookmark of sorted) {
		if (seen.has(bookmark.time)) continue;
		seen.add(bookmark.time);
		unique.push(bookmark);
	}
	return unique;
}

function supportedVersion(version: string | undefined): boolean {
	if (version === undefined) return false;
	const match = VERSION.exec(version.trim());
	if (match === null) return false;
	const major = Number(match[1]);
	const minor = Number(match[2]);
	return major === 1 && minor >= 8 && minor <= 11;
}

interface LocatedTimeline {
	sequence: XmlElement;
	name: string;
}

/** First library>event>project>sequence, else a top-level event>project>sequence. */
function findTimeline(root: XmlElement): LocatedTimeline | undefined {
	const events: XmlElement[] = [];
	for (const child of root.children) {
		if (child.name === "library") {
			events.push(...childrenNamed(child, "event"));
		} else if (child.name === "event") {
			events.push(child);
		}
	}

	for (const event of events) {
		for (const project of childrenNamed(event, "project")) {
			const sequence = firstNamed(project, "sequence");
			if (sequence === undefined) continue;
			const name = project.attributes.name ?? event.attributes.name ?? "";
			return { sequence, name };
		}
	}

	return undefined;
}

/**
 * One FCPXML document as a scene. Pure: reads only its arguments and returns
 * the scene plus everything it could not represent.
 */
export function importFcpxml({
	text,
	mediaAssets,
	makeId,
}: ImportFcpxmlInput): ImportFcpxmlResult {
	const parsed = parseXml(text);
	if (!parsed.ok) return { ok: false, error: parsed.error };

	const root = parsed.root;
	if (root.name !== "fcpxml" || !supportedVersion(root.attributes.version)) {
		return {
			ok: false,
			error: "Only Final Cut Pro XML 1.8 to 1.11 can be imported.",
		};
	}

	const located = findTimeline(root);
	if (located === undefined) {
		return { ok: false, error: "This file has no project timeline." };
	}
	const spine = firstNamed(located.sequence, "spine");
	if (spine === undefined) {
		return { ok: false, error: "This file has no project timeline." };
	}

	const entries = readAssets(firstNamed(root, "resources"));
	const context: WalkContext = {
		entries,
		matched: matchAssets({ mediaAssets, entries }),
		lanes: new Map(),
		main: [],
		bookmarks: [],
		warnings: [],
		unmatched: [],
		makeId,
		usedIds: new Set(),
	};

	walkSpine(spine, context);

	// eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- main only ever receives imported video/image elements.
	const mainTrack = {
		id: makeId(),
		name: "Main",
		type: "video",
		elements: context.main,
		muted: false,
		hidden: false,
	} as unknown as VideoTrack;

	// Highest lane is the top layer, which is overlay[0].
	const overlayLanes = [...context.lanes.keys()]
		.filter((lane) => lane > 0)
		.sort((a, b) => b - a);
	const overlay = overlayLanes.map((lane, index) =>
		toOverlayTrack({
			id: makeId(),
			name: `Overlay ${index + 1}`,
			elements: context.lanes.get(lane) ?? [],
		}),
	);

	// Lane -1 is the first audio track.
	const audioLanes = [...context.lanes.keys()]
		.filter((lane) => lane < 0)
		.sort((a, b) => b - a);
	const audio = audioLanes.map((lane, index) => {
		const track = {
			id: makeId(),
			name: `Audio ${index + 1}`,
			type: "audio",
			elements: context.lanes.get(lane) ?? [],
			muted: false,
		};
		// eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- audio lanes only receive audio elements.
		return track as unknown as AudioTrack;
	});

	const sceneName =
		located.name.trim().length > 0 ? located.name : "Imported timeline";

	return {
		ok: true,
		result: {
			scene: {
				id: makeId(),
				name: sceneName,
				isMain: false,
				tracks: { main: mainTrack, overlay, audio },
				bookmarks: sortedBookmarks(context.bookmarks),
			},
			warnings: context.warnings,
			unmatched: context.unmatched,
		},
	};
}
