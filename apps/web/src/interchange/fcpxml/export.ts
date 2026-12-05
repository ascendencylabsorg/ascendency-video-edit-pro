/* eslint-disable opencut/prefer-object-params -- builders mirror the FCPXML element shape. */
import type { TProject } from "@/project/types";
import type {
	AudioElement,
	Bookmark,
	ImageElement,
	TimelineElement,
	TScene,
	UploadAudioElement,
	VideoElement,
} from "@/timeline/types";
import { transitionWindows } from "@/transitions/render-plan";
import type { FcpxmlFrameRate } from "./time";
import { framesToTime, TICKS_PER_SECOND, ticksToTime } from "./time";
import { el } from "./xml";

export interface FcpxmlMediaAsset {
	id: string;
	name: string;
	type: "video" | "image" | "audio";
}

export interface ExportSceneToFcpxmlInput {
	project: TProject;
	scene: TScene;
	mediaAssets: FcpxmlMediaAsset[];
}

export interface FcpxmlExportResult {
	xml: string;
	warnings: string[];
}

type MediaElement = VideoElement | ImageElement | UploadAudioElement;

/** Elements that point at a media asset we can reference from a resource. */
function isMediaElement(element: TimelineElement): element is MediaElement {
	if (element.type === "video" || element.type === "image") return true;
	return element.type === "audio" && element.sourceType === "upload";
}

interface AssetRecord {
	id: string;
	ref: string;
	name: string;
	type: "video" | "image" | "audio";
	sourceDuration?: number;
}

/** One asset per media id, in first-use order; ids are r2, r3, ... */
function buildAssets(
	elements: readonly MediaElement[],
	mediaAssets: readonly FcpxmlMediaAsset[],
): Map<string, AssetRecord> {
	const listed = new Map(mediaAssets.map((asset) => [asset.id, asset]));
	const records = new Map<string, AssetRecord>();

	for (const element of elements) {
		const existing = records.get(element.mediaId);
		if (existing) {
			if (
				existing.sourceDuration === undefined &&
				element.sourceDuration !== undefined
			) {
				existing.sourceDuration = element.sourceDuration;
			}
			continue;
		}

		const asset = listed.get(element.mediaId);
		records.set(element.mediaId, {
			id: element.mediaId,
			ref: `r${records.size + 2}`,
			name: asset?.name ?? element.name,
			type: asset?.type ?? element.type,
			sourceDuration: element.sourceDuration,
		});
	}

	return records;
}

function assetXml(record: AssetRecord, fps: FcpxmlFrameRate): string {
	return el(
		"asset",
		{
			id: record.ref,
			name: record.name,
			start: "0s",
			duration:
				record.sourceDuration === undefined
					? undefined
					: ticksToTime(record.sourceDuration, fps),
			hasVideo: record.type === "audio" ? "0" : "1",
			hasAudio: record.type === "image" ? "0" : "1",
			format: record.type === "audio" ? undefined : "r1",
		},
		[
			el("media-rep", {
				kind: "original-media",
				src: `./Media/${encodeURIComponent(record.name)}`,
			}),
		],
	);
}

function assetOf(
	assets: ReadonlyMap<string, AssetRecord>,
	id: string,
): AssetRecord {
	const record = assets.get(id);
	if (!record) throw new Error(`no FCPXML asset for media id ${id}`);
	return record;
}

interface SpineNode {
	element?: VideoElement | ImageElement;
	kind: "gap" | "asset-clip" | "video";
	offset: number;
	duration: number;
	/** Start of this element's local timeline, in ticks. */
	start: number;
	anchors: string[];
	markers: string[];
}

function gapNode(offset: number, duration: number): SpineNode {
	return {
		kind: "gap",
		offset,
		duration,
		start: 0,
		anchors: [],
		markers: [],
	};
}

/** Main track in time order, with gaps for holes. Clips keep their own offset. */
function buildSpine(mainElements: readonly (VideoElement | ImageElement)[]): {
	nodes: SpineNode[];
	end: number;
} {
	const nodes: SpineNode[] = [];
	let cursor = 0;

	for (const element of mainElements) {
		if (element.startTime > cursor) {
			nodes.push(gapNode(cursor, element.startTime - cursor));
			cursor = element.startTime;
		}

		const isImage = element.type === "image";
		nodes.push({
			element,
			kind: isImage ? "video" : "asset-clip",
			offset: element.startTime,
			duration: element.duration,
			start: isImage ? 0 : element.trimStart,
			anchors: [],
			markers: [],
		});
		cursor = Math.max(cursor, element.startTime + element.duration);
	}

	return { nodes, end: cursor };
}

/** The spine item whose span holds `time`, or the last one for out-of-range times. */
function containingNode(
	nodes: readonly SpineNode[],
	time: number,
): SpineNode | undefined {
	const found = nodes.find(
		(node) => time >= node.offset && time < node.offset + node.duration,
	);
	return found ?? nodes[nodes.length - 1];
}

function enabledAttr(
	element: VideoElement | ImageElement | MediaElement,
): string | undefined {
	return "hidden" in element && element.hidden ? "0" : undefined;
}

function anchoredXml(
	element: MediaElement,
	lane: number,
	offsetTicks: number,
	assets: ReadonlyMap<string, AssetRecord>,
	fps: FcpxmlFrameRate,
): string {
	const record = assetOf(assets, element.mediaId);

	if (element.type === "image") {
		return el("video", {
			ref: record.ref,
			name: element.name,
			offset: ticksToTime(offsetTicks, fps),
			start: "0s",
			duration: ticksToTime(element.duration, fps),
			lane,
			enabled: enabledAttr(element),
		});
	}

	return el("asset-clip", {
		ref: record.ref,
		name: element.name,
		offset: ticksToTime(offsetTicks, fps),
		start: ticksToTime(element.trimStart, fps),
		duration: ticksToTime(element.duration, fps),
		lane,
		enabled: enabledAttr(element),
	});
}

function markerXml(
	bookmark: Bookmark,
	offsetTicks: number,
	fps: FcpxmlFrameRate,
): string {
	return el("marker", {
		start: ticksToTime(offsetTicks, fps),
		duration:
			bookmark.duration === undefined
				? undefined
				: ticksToTime(bookmark.duration, fps),
		value: bookmark.note ?? "Marker",
		note: bookmark.note,
	});
}

function renderNode(
	node: SpineNode,
	assets: ReadonlyMap<string, AssetRecord>,
	fps: FcpxmlFrameRate,
): string {
	const children = [...node.anchors, ...node.markers];

	if (node.kind === "gap") {
		return el(
			"gap",
			{
				name: "Gap",
				offset: ticksToTime(node.offset, fps),
				start: "0s",
				duration: ticksToTime(node.duration, fps),
			},
			children,
		);
	}

	const element = node.element;
	if (!element) throw new Error("spine clip without an element");
	const record = assetOf(assets, element.mediaId);

	if (node.kind === "video") {
		return el(
			"video",
			{
				ref: record.ref,
				name: element.name,
				offset: ticksToTime(node.offset, fps),
				start: "0s",
				duration: ticksToTime(node.duration, fps),
				enabled: enabledAttr(element),
			},
			children,
		);
	}

	return el(
		"asset-clip",
		{
			ref: record.ref,
			name: element.name,
			offset: ticksToTime(node.offset, fps),
			start: ticksToTime(element.trimStart, fps),
			duration: ticksToTime(node.duration, fps),
			enabled: enabledAttr(element),
		},
		children,
	);
}

/** Whole seconds for a human warning, never used for an FCPXML time attribute. */
function secondsOf(ticks: number): string {
	const seconds = ticks / TICKS_PER_SECOND;
	return Number.isInteger(seconds)
		? String(seconds)
		: String(Number(seconds.toFixed(3)));
}

function skipWarning(element: TimelineElement): string {
	return `Skipped ${element.type} element "${element.name}" at ${secondsOf(element.startTime)}s: not supported in FCPXML export yet.`;
}

function retimeWarning(element: VideoElement | AudioElement): string {
	return `Speed change on "${element.name}" not exported yet.`;
}

/**
 * One scene as an FCPXML 1.10 document. Pure: reads only its arguments and
 * returns the XML text plus the things it could not represent.
 */
export function exportSceneToFcpxml({
	project,
	scene,
	mediaAssets,
}: ExportSceneToFcpxmlInput): FcpxmlExportResult {
	const fps = project.settings.fps;
	const warnings: string[] = [];

	const mainElements = [...scene.tracks.main.elements].sort(
		(a, b) => a.startTime - b.startTime,
	);

	const exportedMedia: MediaElement[] = [];
	for (const element of mainElements) {
		if (isMediaElement(element)) exportedMedia.push(element);
	}
	for (const track of scene.tracks.overlay) {
		for (const element of track.elements) {
			if (isMediaElement(element)) exportedMedia.push(element);
		}
	}
	for (const track of scene.tracks.audio) {
		for (const element of track.elements) {
			if (isMediaElement(element)) exportedMedia.push(element);
		}
	}
	const assets = buildAssets(exportedMedia, mediaAssets);

	for (const element of mainElements) {
		if (element.type === "video" && element.retime) {
			warnings.push(retimeWarning(element));
		}
	}

	const { nodes, end: spineEnd } = buildSpine(mainElements);

	let contentEnd = spineEnd;
	for (const track of scene.tracks.overlay) {
		for (const element of track.elements) {
			contentEnd = Math.max(contentEnd, element.startTime + element.duration);
		}
	}
	for (const track of scene.tracks.audio) {
		for (const element of track.elements) {
			contentEnd = Math.max(contentEnd, element.startTime + element.duration);
		}
	}
	for (const bookmark of scene.bookmarks) {
		contentEnd = Math.max(contentEnd, bookmark.time + (bookmark.duration ?? 0));
	}
	if (contentEnd > spineEnd) {
		nodes.push(gapNode(spineEnd, contentEnd - spineEnd));
	}

	scene.tracks.overlay.forEach((track, index) => {
		const lane = scene.tracks.overlay.length - index;
		for (const element of track.elements) {
			if (!isMediaElement(element)) {
				warnings.push(skipWarning(element));
				continue;
			}
			const parent = containingNode(nodes, element.startTime);
			if (parent) {
				parent.anchors.push(
					anchoredXml(
						element,
						lane,
						parent.start + (element.startTime - parent.offset),
						assets,
						fps,
					),
				);
			}
			if (element.type === "video" && element.retime) {
				warnings.push(retimeWarning(element));
			}
		}
	});

	scene.tracks.audio.forEach((track, index) => {
		const lane = -(index + 1);
		for (const element of track.elements) {
			if (element.sourceType === "library") {
				warnings.push(skipWarning(element));
				continue;
			}
			const parent = containingNode(nodes, element.startTime);
			if (parent) {
				parent.anchors.push(
					anchoredXml(
						element,
						lane,
						parent.start + (element.startTime - parent.offset),
						assets,
						fps,
					),
				);
			}
			if (element.retime) warnings.push(retimeWarning(element));
		}
	});

	for (const bookmark of scene.bookmarks) {
		const parent = containingNode(nodes, bookmark.time);
		if (!parent) continue;
		parent.markers.push(
			markerXml(bookmark, parent.start + (bookmark.time - parent.offset), fps),
		);
	}

	const spanByFrom = new Map(
		transitionWindows(mainElements).map((span) => [span.fromId, span]),
	);
	const spineChildren: string[] = [];
	for (const node of nodes) {
		spineChildren.push(renderNode(node, assets, fps));

		const element = node.element;
		const span = element ? spanByFrom.get(element.id) : undefined;
		if (element && span) {
			spineChildren.push(
				el("transition", {
					name: element.transitionOut?.presetId ?? "fade",
					offset: ticksToTime(span.start, fps),
					duration: ticksToTime(span.end - span.start, fps),
				}),
			);
		}
	}

	const resourcesXml = el("resources", {}, [
		el("format", {
			id: "r1",
			frameDuration: framesToTime(1, fps),
			width: project.settings.canvasSize.width,
			height: project.settings.canvasSize.height,
		}),
		...[...assets.values()].map((record) => assetXml(record, fps)),
	]);

	const sequenceXml = el(
		"sequence",
		{
			format: "r1",
			duration: ticksToTime(contentEnd, fps),
			tcStart: "0s",
			tcFormat: "NDF",
			audioLayout: "stereo",
			audioRate: "48k",
		},
		[el("spine", {}, spineChildren)],
	);

	const name = project.metadata.name;
	const libraryXml = el("library", {}, [
		el("event", { name }, [el("project", { name }, [sequenceXml])]),
	]);

	const xml = [
		'<?xml version="1.0" encoding="UTF-8"?>',
		"<!DOCTYPE fcpxml>",
		el("fcpxml", { version: "1.10" }, [resourcesXml, libraryXml]),
	].join("\n");

	return { xml, warnings };
}
