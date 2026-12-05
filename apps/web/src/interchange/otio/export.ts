/* eslint-disable opencut/prefer-object-params -- internal builders mirror the OTIO schema fields. */
import type { TProject } from "@/project/types";
import type {
	Bookmark,
	TimelineElement,
	TimelineTrack,
	TScene,
} from "@/timeline/types";
import { areAdjacent } from "@/transitions/rules";
import type { Transition } from "@/transitions/types";
import { otioRate, toRange, toRational } from "./time";
import type {
	OtioClip,
	OtioEffect,
	OtioExternalReference,
	OtioGap,
	OtioGeneratorReference,
	OtioMarker,
	OtioMediaReference,
	OtioMissingReference,
	OtioStack,
	OtioTimeline,
	OtioTrack,
	OtioTrackItem,
	OtioTransition,
} from "./types";

const EXPORTED_BY = "Ascendency Video Edit Pro";

export interface OtioMediaAsset {
	id: string;
	name: string;
}

export interface ExportSceneToOtioInput {
	project: TProject;
	scene: TScene;
	mediaAssets: OtioMediaAsset[];
}

/** Only video and image clips carry an outgoing transition. */
function transitionOutOf(element: TimelineElement): Transition | undefined {
	if (element.type === "video" || element.type === "image") {
		return element.transitionOut;
	}
	return undefined;
}

function externalReference({
	name,
	targetUrl,
	availableRange,
}: {
	name: string;
	targetUrl: string;
	availableRange: OtioExternalReference["available_range"];
}): OtioExternalReference {
	return {
		OTIO_SCHEMA: "ExternalReference.1",
		name,
		target_url: targetUrl,
		available_range: availableRange,
		available_image_bounds: null,
		metadata: {},
	};
}

function generatorReference({
	name,
	generatorKind,
	parameters,
}: {
	name: string;
	generatorKind: string;
	parameters: Record<string, unknown>;
}): OtioGeneratorReference {
	return {
		OTIO_SCHEMA: "GeneratorReference.1",
		name,
		generator_kind: generatorKind,
		parameters,
		available_range: null,
		available_image_bounds: null,
		metadata: {},
	};
}

function missingReference(name: string): OtioMissingReference {
	return {
		OTIO_SCHEMA: "MissingReference.1",
		name,
		available_range: null,
		available_image_bounds: null,
		metadata: {},
	};
}

function linearTimeWarp(timeScalar: number): OtioEffect {
	return {
		OTIO_SCHEMA: "LinearTimeWarp.1",
		name: "",
		effect_name: "LinearTimeWarp",
		time_scalar: timeScalar,
		enabled: true,
		metadata: {},
	};
}

function availableRange(
	element: TimelineElement,
	rate: number,
): OtioExternalReference["available_range"] {
	return element.sourceDuration === undefined
		? null
		: toRange(0, element.sourceDuration, rate);
}

/** Uploaded media points at its asset's relative path; unknown ids are missing. */
function assetReference(
	element: TimelineElement,
	mediaId: string,
	rate: number,
	assetsById: ReadonlyMap<string, OtioMediaAsset>,
): OtioMediaReference {
	const asset = assetsById.get(mediaId);
	if (!asset) return missingReference(element.name);
	return externalReference({
		name: asset.name,
		targetUrl: asset.name,
		availableRange: availableRange(element, rate),
	});
}

interface ElementDescription {
	sourceRange: OtioClip["source_range"];
	reference: OtioMediaReference;
	effects: OtioEffect[];
}

function describeElement(
	element: TimelineElement,
	rate: number,
	assetsById: ReadonlyMap<string, OtioMediaAsset>,
): ElementDescription {
	switch (element.type) {
		case "video": {
			const sourceDuration =
				element.retime === undefined
					? element.duration
					: element.duration * element.retime.rate;
			return {
				sourceRange: toRange(element.trimStart, sourceDuration, rate),
				reference: assetReference(element, element.mediaId, rate, assetsById),
				effects:
					element.retime === undefined
						? []
						: [linearTimeWarp(element.retime.rate)],
			};
		}
		case "image":
			return {
				sourceRange: toRange(element.trimStart, element.duration, rate),
				reference: assetReference(element, element.mediaId, rate, assetsById),
				effects: [],
			};
		case "audio": {
			const sourceRange = toRange(element.trimStart, element.duration, rate);
			if (element.sourceType === "library") {
				return {
					sourceRange,
					reference: externalReference({
						name: element.name,
						targetUrl: element.sourceUrl,
						availableRange: availableRange(element, rate),
					}),
					effects: [],
				};
			}
			return {
				sourceRange,
				reference: assetReference(element, element.mediaId, rate, assetsById),
				effects: [],
			};
		}
		case "text":
			return {
				sourceRange: toRange(0, element.duration, rate),
				reference: generatorReference({
					name: element.name,
					generatorKind: "Text",
					parameters: { content: String(element.params.content ?? "") },
				}),
				effects: [],
			};
		case "sticker":
			return {
				sourceRange: toRange(0, element.duration, rate),
				reference: generatorReference({
					name: element.name,
					generatorKind: "Sticker",
					parameters: { id: element.stickerId },
				}),
				effects: [],
			};
		case "graphic":
			return {
				sourceRange: toRange(0, element.duration, rate),
				reference: generatorReference({
					name: element.name,
					generatorKind: "Graphic",
					parameters: { id: element.definitionId },
				}),
				effects: [],
			};
		case "effect":
			return {
				sourceRange: toRange(0, element.duration, rate),
				reference: generatorReference({
					name: element.name,
					generatorKind: "Effect",
					parameters: { id: element.effectType },
				}),
				effects: [],
			};
	}
}

function buildClip(
	element: TimelineElement,
	rate: number,
	assetsById: ReadonlyMap<string, OtioMediaAsset>,
	overlapTicks: number,
): OtioClip {
	const { sourceRange, reference, effects } = describeElement(
		element,
		rate,
		assetsById,
	);

	const ascendency: Record<string, unknown> = {
		elementId: element.id,
		type: element.type,
		params: element.params ?? {},
	};
	if (overlapTicks > 0) ascendency.overlapTicks = overlapTicks;

	return {
		OTIO_SCHEMA: "Clip.2",
		name: element.name,
		source_range: sourceRange,
		media_references: { DEFAULT_MEDIA: reference },
		active_media_reference_key: "DEFAULT_MEDIA",
		effects,
		markers: [],
		enabled: "hidden" in element ? !element.hidden : true,
		metadata: { ascendency },
	};
}

function buildGap(durationTicks: number, rate: number): OtioGap {
	return {
		OTIO_SCHEMA: "Gap.1",
		name: "",
		source_range: toRange(0, durationTicks, rate),
		effects: [],
		markers: [],
		enabled: true,
		metadata: {},
	};
}

function buildTransition(transition: Transition, rate: number): OtioTransition {
	const half = Math.floor(transition.duration / 2);
	const outTicks = transition.isOverlap ? transition.duration - half : half;

	return {
		OTIO_SCHEMA: "Transition.1",
		name: transition.presetId,
		transition_type:
			transition.presetId === "fade" ? "SMPTE_Dissolve" : "Custom",
		in_offset: toRational(half, rate),
		out_offset: toRational(outTicks, rate),
		enabled: true,
		metadata: {
			ascendency: {
				presetId: transition.presetId,
				params: transition.params ?? {},
				isOverlap: transition.isOverlap,
				transitionId: transition.id,
			},
		},
	};
}

/**
 * Time order with gaps for holes. Overlaps are only legal when the previous
 * clip carries an overlap transition into this one; anything else is kept and
 * annotated with `overlapTicks` so the import can report it.
 */
function buildTrackItems(
	elements: readonly TimelineElement[],
	rate: number,
	assetsById: ReadonlyMap<string, OtioMediaAsset>,
): OtioTrackItem[] {
	const ordered = [...elements].sort((a, b) => a.startTime - b.startTime);
	const items: OtioTrackItem[] = [];
	let cursor = 0;

	for (let index = 0; index < ordered.length; index++) {
		const element = ordered[index];
		if (!element) continue;

		const previous = ordered[index - 1];
		const previousTransition =
			previous === undefined ? undefined : transitionOutOf(previous);
		const overlapAllowed =
			previous !== undefined &&
			previousTransition !== undefined &&
			areAdjacent(previous, element, previousTransition);

		if (element.startTime > cursor) {
			items.push(buildGap(element.startTime - cursor, rate));
		}

		const overlapTicks =
			element.startTime < cursor && !overlapAllowed
				? cursor - element.startTime
				: 0;

		items.push(buildClip(element, rate, assetsById, overlapTicks));
		cursor = element.startTime + element.duration;

		const next = ordered[index + 1];
		const transition = transitionOutOf(element);
		if (next !== undefined && transition !== undefined) {
			if (areAdjacent(element, next, transition)) {
				items.push(buildTransition(transition, rate));
			}
		}
	}

	return items;
}

function buildTrack(
	track: TimelineTrack,
	rate: number,
	assetsById: ReadonlyMap<string, OtioMediaAsset>,
): OtioTrack {
	return {
		OTIO_SCHEMA: "Track.1",
		name: track.name,
		kind: track.type === "audio" ? "Audio" : "Video",
		source_range: null,
		effects: [],
		markers: [],
		enabled: track.type === "audio" ? !track.muted : !track.hidden,
		metadata: {},
		children: buildTrackItems(track.elements, rate, assetsById),
	};
}

function buildMarker(bookmark: Bookmark, rate: number): OtioMarker {
	return {
		OTIO_SCHEMA: "Marker.2",
		name: bookmark.note ?? "",
		marked_range: toRange(bookmark.time, bookmark.duration ?? 0, rate),
		color: "RED",
		metadata: { ascendency: { color: bookmark.color ?? null } },
	};
}

/**
 * One scene as an OTIO timeline. Pure: reads only its arguments and returns a
 * plain JSON document. Tracks are bottom first — main, then overlays reversed
 * (overlay[0] is the top layer in the editor), then audio in array order.
 */
export function exportSceneToOtio({
	project,
	scene,
	mediaAssets,
}: ExportSceneToOtioInput): OtioTimeline {
	const rate = otioRate(project.settings.fps);
	const assetsById = new Map(mediaAssets.map((asset) => [asset.id, asset]));

	const overlayTracks = [...scene.tracks.overlay].reverse();
	const tracks: OtioTrack[] = [
		buildTrack(scene.tracks.main, rate, assetsById),
		...overlayTracks.map((track) => buildTrack(track, rate, assetsById)),
		...scene.tracks.audio.map((track) => buildTrack(track, rate, assetsById)),
	];

	const stack: OtioStack = {
		OTIO_SCHEMA: "Stack.1",
		name: scene.name,
		source_range: null,
		effects: [],
		markers: scene.bookmarks.map((bookmark) => buildMarker(bookmark, rate)),
		enabled: true,
		metadata: {},
		children: tracks,
	};

	return {
		OTIO_SCHEMA: "Timeline.1",
		name: `${project.metadata.name} \u2013 ${scene.name}`,
		global_start_time: toRational(0, rate),
		tracks: stack,
		metadata: {
			ascendency: {
				projectId: project.metadata.id,
				sceneId: scene.id,
				canvas: {
					width: project.settings.canvasSize.width,
					height: project.settings.canvasSize.height,
				},
				fps: {
					numerator: project.settings.fps.numerator,
					denominator: project.settings.fps.denominator,
				},
				exportedBy: EXPORTED_BY,
			},
		},
	};
}
