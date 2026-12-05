import type { MediaType } from "@/media/types";
import type { ParamValues } from "@/params";
import {
	buildEffectElement,
	buildElementFromMedia,
	buildGraphicElement,
	buildStickerElement,
	buildTextElement,
} from "@/timeline/element-utils";
import type {
	AudioTrack,
	Bookmark,
	OverlayTrack,
	TimelineElement,
	TScene,
	TrackType,
	VideoTrack,
} from "@/timeline/types";
import type { Transition } from "@/transitions/types";
import { mediaTime, ZERO_MEDIA_TIME } from "@/wasm";
import { fromRational } from "./time";
import type { OtioTimeline } from "./types";

export interface ImportMediaAsset {
	id: string;
	name: string;
	type: MediaType;
}

export interface ImportOtioInput {
	timeline: OtioTimeline;
	mediaAssets: ImportMediaAsset[];
	makeId: () => string;
}

export interface ImportOtioResult {
	scene: Omit<TScene, "createdAt" | "updatedAt">;
	warnings: string[];
	unmatched: string[];
}

type ElementTypeName =
	| "video"
	| "image"
	| "audio"
	| "text"
	| "sticker"
	| "graphic"
	| "effect";

const MAX_TEXT_CHARACTERS = 10_000;

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function record(value: unknown): Record<string, unknown> | undefined {
	return isRecord(value) ? value : undefined;
}

/** `"Clip.2"` -> `"Clip"`, so every schema version is accepted. */
function schemaKind(value: unknown): string {
	const target = record(value);
	const schema = target?.OTIO_SCHEMA;
	if (typeof schema !== "string") return "";
	const dot = schema.indexOf(".");
	return dot === -1 ? schema : schema.slice(0, dot);
}

/** RationalTime -> integer ticks; undefined when the value is unusable. */
function ticksOf(value: unknown): number | undefined {
	const time = record(value);
	if (!time) return undefined;
	const { value: amount, rate } = time;
	if (typeof amount !== "number" || typeof rate !== "number") return undefined;
	if (!Number.isFinite(amount) || !Number.isFinite(rate) || rate <= 0) {
		return undefined;
	}
	return fromRational({
		OTIO_SCHEMA: "RationalTime.1",
		value: amount,
		rate,
	});
}

function textOf(value: unknown): string {
	return typeof value === "string" ? value : "";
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

function assetsByName(
	mediaAssets: ImportMediaAsset[],
): Map<string, ImportMediaAsset> {
	const byName = new Map<string, ImportMediaAsset>();
	for (const asset of mediaAssets) {
		const key = basenameOf(asset.name);
		if (!byName.has(key)) byName.set(key, asset);
	}
	return byName;
}

interface Timing {
	trimStart: number;
	/** Source duration in ticks; drives the clip length before retime. */
	sourceDuration: number;
	timelineDuration: number;
	rate?: number;
	/** `available_range.duration` when the clip carries one. */
	availableDuration?: number;
}

function readTiming({
	clip,
	name,
	warnings,
}: {
	clip: Record<string, unknown>;
	name: string;
	warnings: string[];
}): Timing {
	const sourceRange = record(clip.source_range);
	const trimStart = ticksOf(sourceRange?.start_time) ?? 0;
	const sourceDuration = ticksOf(sourceRange?.duration) ?? 0;
	const reference = activeReference(clip);
	const availableDuration = ticksOf(
		record(reference?.available_range)?.duration,
	);

	const effects = Array.isArray(clip.effects) ? clip.effects : [];
	let rate: number | undefined;
	for (const effect of effects) {
		if (schemaKind(effect) !== "LinearTimeWarp") continue;
		const scalar = record(effect)?.time_scalar;
		if (typeof scalar !== "number" || !Number.isFinite(scalar) || scalar <= 0) {
			warnings.push(
				`Ignored a time warp with an invalid speed on clip "${name}".`,
			);
			continue;
		}
		rate = scalar;
		break;
	}

	return {
		trimStart,
		sourceDuration,
		timelineDuration:
			rate === undefined ? sourceDuration : Math.round(sourceDuration / rate),
		rate,
		availableDuration,
	};
}

function readElementType(value: unknown): ElementTypeName | undefined {
	switch (value) {
		case "video":
		case "image":
		case "audio":
		case "text":
		case "sticker":
		case "graphic":
		case "effect":
			return value;
		default:
			return undefined;
	}
}

function nextId({
	given,
	makeId,
	usedIds,
}: {
	given: unknown;
	makeId: () => string;
	usedIds: Set<string>;
}): string {
	if (typeof given === "string" && given.length > 0 && !usedIds.has(given)) {
		usedIds.add(given);
		return given;
	}
	const id = makeId();
	usedIds.add(id);
	return id;
}

function activeReference(
	clip: Record<string, unknown>,
): Record<string, unknown> | undefined {
	const references = record(clip.media_references);
	if (!references) return undefined;
	const key =
		typeof clip.active_media_reference_key === "string"
			? clip.active_media_reference_key
			: "DEFAULT_MEDIA";
	return record(references[key]) ?? record(references.DEFAULT_MEDIA);
}

/** The asset an external reference points at, or undefined when unmatched. */
function matchedAsset({
	reference,
	assets,
}: {
	reference: Record<string, unknown> | undefined;
	assets: Map<string, ImportMediaAsset>;
}): ImportMediaAsset | undefined {
	if (schemaKind(reference) !== "ExternalReference") return undefined;
	const targetUrl = reference?.target_url;
	if (typeof targetUrl !== "string") return undefined;
	return assets.get(basenameOf(targetUrl));
}

function referenceName(reference: Record<string, unknown> | undefined): string {
	return reference === undefined ? "" : textOf(reference.name);
}

function paramsOf(value: unknown): Record<string, unknown> | undefined {
	return record(value);
}

/** Default params come from the existing builders; stored params win. */
function withParams({
	element,
	params,
}: {
	element: TimelineElement;
	params: Record<string, unknown> | undefined;
}): TimelineElement {
	if (params === undefined) return element;
	// eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- keys and values come from a file we already validated as OTIO.
	element.params = { ...element.params, ...params } as ParamValues;
	return element;
}

function applyClipTiming({
	element,
	name,
	timing,
	startTime,
	hidden,
}: {
	element: TimelineElement;
	name: string;
	timing: Timing;
	startTime: number;
	hidden: boolean;
}): TimelineElement {
	element.startTime = mediaTime({ ticks: startTime });
	element.duration = mediaTime({ ticks: timing.timelineDuration });
	element.trimStart = mediaTime({ ticks: timing.trimStart });
	element.trimEnd = ZERO_MEDIA_TIME;
	if (timing.availableDuration !== undefined) {
		element.sourceDuration = mediaTime({ ticks: timing.availableDuration });
	}
	if (timing.rate !== undefined) {
		if (element.type === "video" || element.type === "audio") {
			element.retime = { rate: timing.rate };
		}
	}
	if (hidden && "hidden" in element) {
		element.hidden = true;
	}
	if (name.length > 0) element.name = name;
	return element;
}

interface ClipInput {
	clip: Record<string, unknown>;
	timing: Timing;
	startTime: number;
	trackKind: "Video" | "Audio";
	assets: Map<string, ImportMediaAsset>;
	makeId: () => string;
	usedIds: Set<string>;
	warnings: string[];
	unmatched: string[];
}

function restoreFromAscendency({
	input,
	ascendency,
	type,
}: {
	input: ClipInput;
	ascendency: Record<string, unknown>;
	type: ElementTypeName;
}): TimelineElement | null {
	const { clip, timing, startTime, trackKind, assets, warnings } = input;
	const reference = activeReference(clip);
	const name = textOf(clip.name) || referenceName(reference);
	const hidden = clip.enabled === false;
	const params = paramsOf(ascendency.params);

	if (type === "video" || type === "image" || type === "audio") {
		const asset = matchedAsset({ reference, assets });
		if (!asset) {
			const targetUrl = reference?.target_url;
			if (typeof targetUrl === "string") input.unmatched.push(targetUrl);
			return null;
		}
		if (trackKind === "Video" && asset.type === "audio") {
			warnings.push(
				`Skipped audio clip "${name}" on a video track; it needs an audio track.`,
			);
			return null;
		}
		const element: TimelineElement = {
			...buildElementFromMedia({
				mediaId: asset.id,
				// Our own export records the element type; an audio track still
				// holds audio whatever the stored type says.
				mediaType: trackKind === "Audio" ? "audio" : type,
				name: name || asset.name,
				duration: mediaTime({ ticks: timing.timelineDuration }),
				startTime: mediaTime({ ticks: startTime }),
			}),
			id: nextId({
				given: ascendency.elementId,
				makeId: input.makeId,
				usedIds: input.usedIds,
			}),
		};
		return applyClipTiming({
			element: withParams({ element, params }),
			name,
			timing,
			startTime,
			hidden,
		});
	}

	if (type === "text") {
		const element: TimelineElement = {
			...buildTextElement({
				raw: { name: name || undefined },
				startTime: mediaTime({ ticks: startTime }),
			}),
			id: nextId({
				given: ascendency.elementId,
				makeId: input.makeId,
				usedIds: input.usedIds,
			}),
		};
		return applyClipTiming({
			element: withParams({ element, params }),
			name,
			timing,
			startTime,
			hidden,
		});
	}

	const referenceId = textOf(record(reference?.parameters)?.id);
	if (referenceId.length === 0) {
		warnings.push(`Skipped clip "${name}": its generator has no id.`);
		return null;
	}

	let built: TimelineElement;
	if (type === "sticker") {
		built = {
			...buildStickerElement({
				stickerId: referenceId,
				name: name || undefined,
				startTime: mediaTime({ ticks: startTime }),
			}),
			id: nextId({
				given: ascendency.elementId,
				makeId: input.makeId,
				usedIds: input.usedIds,
			}),
		};
	} else if (type === "graphic") {
		built = {
			...buildGraphicElement({
				definitionId: referenceId,
				name: name || undefined,
				startTime: mediaTime({ ticks: startTime }),
			}),
			id: nextId({
				given: ascendency.elementId,
				makeId: input.makeId,
				usedIds: input.usedIds,
			}),
		};
	} else {
		built = {
			...buildEffectElement({
				effectType: referenceId,
				startTime: mediaTime({ ticks: startTime }),
				duration: mediaTime({ ticks: timing.timelineDuration }),
			}),
			id: nextId({
				given: ascendency.elementId,
				makeId: input.makeId,
				usedIds: input.usedIds,
			}),
		};
	}

	return applyClipTiming({
		element: withParams({ element: built, params }),
		name,
		timing,
		startTime,
		hidden,
	});
}

/** Clip -> element without any Ascendency metadata to lean on. */
function elementFromReference(input: ClipInput): TimelineElement | null {
	const { clip, timing, startTime, trackKind, assets, warnings } = input;
	const reference = activeReference(clip);
	const kind = schemaKind(reference);
	const name = textOf(clip.name) || referenceName(reference);
	const hidden = clip.enabled === false;

	if (kind === "ExternalReference") {
		const asset = matchedAsset({ reference, assets });
		if (!asset) {
			const targetUrl = reference?.target_url;
			if (typeof targetUrl === "string") input.unmatched.push(targetUrl);
			return null;
		}
		if (trackKind === "Video" && asset.type === "audio") {
			warnings.push(
				`Skipped audio clip "${name}" on a video track; it needs an audio track.`,
			);
			return null;
		}
		const element: TimelineElement = {
			...buildElementFromMedia({
				mediaId: asset.id,
				mediaType: trackKind === "Audio" ? "audio" : asset.type,
				name: name || asset.name,
				duration: mediaTime({ ticks: timing.timelineDuration }),
				startTime: mediaTime({ ticks: startTime }),
			}),
			id: nextId({
				given: undefined,
				makeId: input.makeId,
				usedIds: input.usedIds,
			}),
		};
		return applyClipTiming({
			element,
			name,
			timing,
			startTime,
			hidden,
		});
	}

	if (kind === "GeneratorReference") {
		const generatorKind = textOf(reference?.generator_kind);
		if (generatorKind !== "Text") {
			warnings.push(
				`Skipped a "${generatorKind || "unknown"}" generator clip "${name}".`,
			);
			return null;
		}
		const content = textOf(record(reference?.parameters)?.content).slice(
			0,
			MAX_TEXT_CHARACTERS,
		);
		const element: TimelineElement = {
			...buildTextElement({
				raw: {
					name: name || undefined,
					params: { content },
				},
				startTime: mediaTime({ ticks: startTime }),
			}),
			id: nextId({
				given: undefined,
				makeId: input.makeId,
				usedIds: input.usedIds,
			}),
		};
		return applyClipTiming({
			element,
			name,
			timing,
			startTime,
			hidden,
		});
	}

	if (kind === "MissingReference") {
		warnings.push(`Skipped clip "${name}": its media reference is missing.`);
		return null;
	}

	warnings.push(`Skipped clip "${name}": unsupported media reference.`);
	return null;
}

function clipToElement(input: ClipInput): TimelineElement | null {
	const ascendency = record(record(input.clip.metadata)?.ascendency);
	const type =
		ascendency === undefined
			? undefined
			: readElementType(ascendency.type);
	if (ascendency !== undefined && type !== undefined) {
		return restoreFromAscendency({ input, ascendency, type });
	}
	return elementFromReference(input);
}

function attachTransition({
	item,
	elements,
	trackKind,
	isMain,
	makeId,
	warnings,
}: {
	item: Record<string, unknown>;
	elements: TimelineElement[];
	trackKind: "Video" | "Audio";
	isMain: boolean;
	makeId: () => string;
	warnings: string[];
}): void {
	if (!isMain || trackKind !== "Video") {
		warnings.push(
			"Skipped a transition: transitions only apply to the main video track.",
		);
		return;
	}
	const previous = elements[elements.length - 1];
	if (previous === undefined) {
		warnings.push("Skipped a transition with no clip before it.");
		return;
	}
	if (previous.type !== "video" && previous.type !== "image") {
		warnings.push("Skipped a transition after a non-video element.");
		return;
	}

	const ascendency = record(record(item.metadata)?.ascendency);
	const presetId = textOf(ascendency?.presetId) || "fade";
	const duration = (ticksOf(item.in_offset) ?? 0) + (ticksOf(item.out_offset) ?? 0);
	const params = record(ascendency?.params);

	const transition: Transition = {
		id: makeId(),
		presetId,
		duration: mediaTime({ ticks: Math.max(0, duration) }),
		isOverlap: ascendency?.isOverlap === true,
	};
	if (params !== undefined) {
		// eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- transition params are plain numbers from our own exporter.
		transition.params = params as Transition["params"];
	}

	previous.transitionOut = transition;
}

function buildElements({
	track,
	isMain,
	trackKind,
	assets,
	makeId,
	usedIds,
	warnings,
	unmatched,
}: {
	track: Record<string, unknown>;
	isMain: boolean;
	trackKind: "Video" | "Audio";
	assets: Map<string, ImportMediaAsset>;
	makeId: () => string;
	usedIds: Set<string>;
	warnings: string[];
	unmatched: string[];
}): TimelineElement[] {
	const children = Array.isArray(track.children) ? track.children : [];
	const elements: TimelineElement[] = [];
	let cursor = 0;

	for (const child of children) {
		const item = record(child);
		if (!item) continue;
		const kind = schemaKind(item);

		if (kind === "Gap") {
			cursor += ticksOf(record(item.source_range)?.duration) ?? 0;
			continue;
		}
		if (kind === "Transition") {
			attachTransition({
				item,
				elements,
				trackKind,
				isMain,
				makeId,
				warnings,
			});
			continue;
		}
		if (kind !== "Clip") continue;

		const name = textOf(item.name);
		const timing = readTiming({ clip: item, name, warnings });
		const element = clipToElement({
			clip: item,
			timing,
			startTime: cursor,
			trackKind,
			assets,
			makeId,
			usedIds,
			warnings,
			unmatched,
		});
		if (element) elements.push(element);
		cursor += timing.timelineDuration;
	}

	return elements;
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
	hidden,
}: {
	id: string;
	name: string;
	elements: TimelineElement[];
	hidden: boolean;
}): OverlayTrack {
	const type = overlayType(elements);
	const track = {
		id,
		name,
		type,
		elements,
		hidden,
		...(type === "video" ? { muted: false } : {}),
	};
	// eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- the element mix decides which overlay shape holds it.
	return track as unknown as OverlayTrack;
}

function readBookmarks(stack: Record<string, unknown>): Bookmark[] {
	const markers = Array.isArray(stack.markers) ? stack.markers : [];
	const bookmarks: Bookmark[] = [];

	for (const marker of markers) {
		const item = record(marker);
		if (!item) continue;
		const range = record(item.marked_range);
		const time = ticksOf(range?.start_time);
		if (time === undefined) continue;
		const duration = ticksOf(range?.duration) ?? 0;
		const note = textOf(item.name);

		const bookmark: Bookmark = { time: mediaTime({ ticks: time }) };
		if (duration > 0) bookmark.duration = mediaTime({ ticks: duration });
		if (note.length > 0) bookmark.note = note;
		bookmarks.push(bookmark);
	}

	return bookmarks;
}

export function importOtioTimeline({
	timeline,
	mediaAssets,
	makeId,
}: ImportOtioInput): ImportOtioResult {
	const warnings: string[] = [];
	const unmatched: string[] = [];
	const usedIds = new Set<string>();
	const assets = assetsByName(mediaAssets);

	const stack = record(timeline.tracks);
	const children = Array.isArray(stack?.children) ? stack.children : [];
	const videoTracks: Record<string, unknown>[] = [];
	const audioTracks: Record<string, unknown>[] = [];

	for (const child of children) {
		const track = record(child);
		if (!track) continue;
		const kind = track.kind;
		if (kind === "Video") {
			videoTracks.push(track);
		} else if (kind === "Audio") {
			audioTracks.push(track);
		} else {
			warnings.push(
				`Skipped a track of an unknown kind ("${textOf(kind)}") named "${textOf(track.name)}".`,
			);
		}
	}

	const builtVideo = videoTracks.map((track, index) => ({
		name: textOf(track.name) || (index === 0 ? "Main" : `Video ${index + 1}`),
		enabled: track.enabled !== false,
		elements: buildElements({
			track,
			isMain: index === 0,
			trackKind: "Video",
			assets,
			makeId,
			usedIds,
			warnings,
			unmatched,
		}),
	}));

	const builtAudio = audioTracks.map((track, index) => ({
		name: textOf(track.name) || `Audio ${index + 1}`,
		enabled: track.enabled !== false,
		elements: buildElements({
			track,
			isMain: false,
			trackKind: "Audio",
			assets,
			makeId,
			usedIds,
			warnings,
			unmatched,
		}),
	}));

	const main = builtVideo[0];
	// eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- main only ever receives imported video/image elements.
	const mainTrack: VideoTrack = {
		id: makeId(),
		name: main?.name ?? "Main",
		type: "video",
		elements: main?.elements ?? [],
		muted: false,
		hidden: main === undefined ? false : !main.enabled,
	} as unknown as VideoTrack;

	// Stack children are bottom first; the editor's overlay[0] is the top layer.
	const overlay = builtVideo
		.slice(1)
		.reverse()
		.map((track) =>
			toOverlayTrack({
				id: makeId(),
				name: track.name,
				elements: track.elements,
				hidden: !track.enabled,
			}),
		);

	// eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- audio tracks only ever receive audio elements here.
	const audio: AudioTrack[] = builtAudio.map((track) => ({
		id: makeId(),
		name: track.name,
		type: "audio",
		elements: track.elements,
		muted: !track.enabled,
	})) as unknown as AudioTrack[];

	const sceneName =
		typeof timeline.name === "string" && timeline.name.trim().length > 0
			? timeline.name
			: "Imported timeline";

	return {
		scene: {
			id: makeId(),
			name: sceneName,
			isMain: false,
			tracks: { main: mainTrack, overlay, audio },
			bookmarks: stack === undefined ? [] : readBookmarks(stack),
		},
		warnings,
		unmatched,
	};
}
