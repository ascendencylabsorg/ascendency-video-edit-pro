import type { TProject } from "@/project/types";
import type {
	ImageElement,
	TimelineElement,
	TScene,
	UploadAudioElement,
	VideoElement,
} from "@/timeline/types";
import { TICKS_PER_SECOND } from "../fcpxml/time";
import { el, escapeAttr } from "../fcpxml/xml";

export interface XmemlMediaAsset {
	id: string;
	name: string;
	type: "video" | "image" | "audio";
}

export interface ExportSceneToXmemlInput {
	project: TProject;
	scene: TScene;
	mediaAssets: XmemlMediaAsset[];
}

export interface XmemlExportResult {
	xml: string;
	warnings: string[];
}

type MediaElement = VideoElement | ImageElement | UploadAudioElement;

/** Clip kinds that never reach the XML file, in warning order. */
type SkippedKind = "text" | "graphic" | "sticker" | "effect" | "audio";

const SKIPPED_KINDS: readonly SkippedKind[] = [
	"text",
	"graphic",
	"sticker",
	"effect",
	"audio",
];

/** Frame rates Final Cut and Premiere call "NTSC": a whole timebase, flagged. */
const NTSC_RATES = [23.976, 29.97, 59.94];

/**
 * The media element behind a timeline element, or undefined when it points at
 * nothing a file resource can reference. A type predicate cannot name a
 * destructured parameter, so this narrows through its return value instead.
 */
function mediaElementOf({
	element,
}: {
	element: TimelineElement;
}): MediaElement | undefined {
	if (element.type === "video" || element.type === "image") return element;
	if (element.type === "audio" && element.sourceType === "upload") {
		return element;
	}
	return undefined;
}

/** A transition on either edge of a clip; neither edge reaches the XML. */
function carriesTransition({ element }: { element: TimelineElement }): boolean {
	if ("transitionOut" in element && element.transitionOut !== undefined) {
		return true;
	}
	return Object.hasOwn(element, "transitionIn");
}

/**
 * One element whose content is text. `el` only composes child markup, so the
 * content goes through the shared attribute escaper and never into markup raw.
 */
function textEl({ name, text }: { name: string; text: string }): string {
	return `<${name}>${escapeAttr(text)}</${name}>`;
}

interface XmemlRate {
	/** Frames per second as a number, e.g. 29.97002997. */
	fps: number;
	/** Whole frames per second the editors put in <timebase>. */
	timebase: number;
	ntsc: boolean;
}

/** Sequence rate: whole timebase, NTSC flag for the drop-frame families. */
function rateOf({ project }: { project: TProject }): XmemlRate {
	const fps = project.settings.fps.numerator / project.settings.fps.denominator;
	return {
		fps,
		timebase: Math.round(fps),
		ntsc: NTSC_RATES.some((rate) => Math.abs(rate - fps) < 0.01),
	};
}

function rateXml({ rate }: { rate: XmemlRate }): string {
	return el("rate", {}, [
		textEl({ name: "timebase", text: String(rate.timebase) }),
		textEl({ name: "ntsc", text: rate.ntsc ? "TRUE" : "FALSE" }),
	]);
}

function skipWarning({
	kind,
	count,
}: {
	kind: SkippedKind;
	count: number;
}): string {
	return `${count} ${kind} clip${count === 1 ? "" : "s"} ${count === 1 ? "is" : "are"} not in the XML file.`;
}

/**
 * One scene as a Final Cut Pro 7 XML ("xmeml" version 4) document, which both
 * Premiere Pro and Resolve open. Pure: reads only its arguments and returns
 * the XML text plus the things it could not represent.
 */
export function exportSceneToXmeml({
	project,
	scene,
	mediaAssets,
}: ExportSceneToXmemlInput): XmemlExportResult {
	const rate = rateOf({ project });
	/** Timeline ticks as whole frames at the sequence rate. */
	const toFrames = ({ ticks }: { ticks: number }): number =>
		Math.round((ticks * rate.fps) / TICKS_PER_SECOND);

	const warnings: string[] = [];
	const skipped: Record<SkippedKind, number> = {
		text: 0,
		graphic: 0,
		sticker: 0,
		effect: 0,
		audio: 0,
	};

	const listed = new Map(mediaAssets.map((asset) => [asset.id, asset]));
	/** Media id -> file id, in first-use order; later uses are short refs. */
	const files = new Map<string, string>();
	let clipNumber = 0;
	let contentEnd = 0;

	const countSkip = ({ element }: { element: TimelineElement }): void => {
		switch (element.type) {
			case "text":
			case "graphic":
			case "sticker":
			case "effect":
			case "audio":
				skipped[element.type] += 1;
				break;
			default:
				break;
		}
	};

	const fileXml = ({ element }: { element: MediaElement }): string => {
		const existing = files.get(element.mediaId);
		if (existing !== undefined) return el("file", { id: existing });

		const fileId = `file-${files.size + 1}`;
		files.set(element.mediaId, fileId);
		const name = listed.get(element.mediaId)?.name ?? element.name;

		return el("file", { id: fileId }, [
			textEl({ name: "name", text: name }),
			textEl({ name: "pathurl", text: `file://localhost/${encodeURI(name)}` }),
		]);
	};

	const clipItemXml = ({ element }: { element: MediaElement }): string => {
		clipNumber += 1;
		contentEnd = Math.max(contentEnd, element.startTime + element.duration);

		const start = toFrames({ ticks: element.startTime });
		const length = toFrames({ ticks: element.duration });
		const inPoint = toFrames({ ticks: element.trimStart });
		const sourceLength =
			element.sourceDuration === undefined
				? length
				: toFrames({ ticks: element.sourceDuration });

		return el("clipitem", { id: `clipitem-${clipNumber}` }, [
			textEl({ name: "name", text: element.name }),
			textEl({ name: "duration", text: String(sourceLength) }),
			rateXml({ rate }),
			textEl({ name: "start", text: String(start) }),
			textEl({ name: "end", text: String(start + length) }),
			textEl({ name: "in", text: String(inPoint) }),
			textEl({ name: "out", text: String(inPoint + length) }),
			fileXml({ element }),
		]);
	};

	const trackXml = ({
		elements,
	}: {
		elements: readonly TimelineElement[];
	}): string | undefined => {
		const items: string[] = [];
		for (const element of elements) {
			const media = mediaElementOf({ element });
			if (media === undefined) {
				countSkip({ element });
				continue;
			}
			items.push(clipItemXml({ element: media }));
		}
		if (items.length === 0) return undefined;
		return el("track", {}, items);
	};

	const tracksOf = ({
		tracks,
	}: {
		tracks: readonly { elements: TimelineElement[] }[];
	}): string[] => {
		const rendered: string[] = [];
		for (const track of tracks) {
			const xml = trackXml({ elements: track.elements });
			if (xml !== undefined) rendered.push(xml);
		}
		return rendered;
	};

	// Premiere numbers the bottom video track V1, so the main track comes first
	// and the overlays follow from the bottom of the stack up.
	const videoTrackList: { elements: TimelineElement[] }[] = [
		scene.tracks.main,
		...[...scene.tracks.overlay].reverse(),
	];
	const videoTracks = tracksOf({ tracks: videoTrackList });
	const audioTracks = tracksOf({ tracks: scene.tracks.audio });

	const allElements: TimelineElement[] = [];
	for (const element of scene.tracks.main.elements) allElements.push(element);
	for (const track of scene.tracks.overlay) {
		for (const element of track.elements) allElements.push(element);
	}
	for (const track of scene.tracks.audio) {
		for (const element of track.elements) allElements.push(element);
	}

	const hasSpeedCurve = allElements.some(
		(element) =>
			(element.type === "video" || element.type === "audio") &&
			element.retime?.curve !== undefined,
	);
	const hasTransition = allElements.some((element) =>
		carriesTransition({ element }),
	);
	const hasEffects = allElements.some(
		(element) =>
			"effects" in element &&
			element.effects !== undefined &&
			element.effects.length > 0,
	);

	for (const kind of SKIPPED_KINDS) {
		if (skipped[kind] > 0) {
			warnings.push(skipWarning({ kind, count: skipped[kind] }));
		}
	}
	if (hasSpeedCurve) warnings.push("Speed curves are not in the XML file.");
	if (hasTransition) warnings.push("Transitions are not in the XML file.");
	if (hasEffects) warnings.push("Effects are not in the XML file.");

	const videoXml = el("video", {}, [
		el("format", {}, [
			el("samplecharacteristics", {}, [
				textEl({
					name: "width",
					text: String(project.settings.canvasSize.width),
				}),
				textEl({
					name: "height",
					text: String(project.settings.canvasSize.height),
				}),
			]),
		]),
		...videoTracks,
	]);

	const sequenceXml = el("sequence", { id: "sequence-1" }, [
		textEl({ name: "name", text: project.metadata.name }),
		textEl({ name: "duration", text: String(toFrames({ ticks: contentEnd })) }),
		rateXml({ rate }),
		el("media", {}, [videoXml, el("audio", {}, audioTracks)]),
	]);

	const xml = [
		'<?xml version="1.0" encoding="UTF-8"?>',
		"<!DOCTYPE xmeml>",
		el("xmeml", { version: "4" }, [sequenceXml]),
	].join("\n");

	return { xml, warnings };
}
