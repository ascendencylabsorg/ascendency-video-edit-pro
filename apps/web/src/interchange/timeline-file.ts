import type { TProject } from "@/project/types";
import type { TScene } from "@/timeline/types";
import { exportSceneToEdl } from "./edl/export";
import { exportSceneToFcpxml } from "./fcpxml/export";
import type { FcpxmlMediaAsset } from "./fcpxml/export";
import { exportSceneToOtio } from "./otio/export";
import { exportSceneToXmeml } from "./xmeml/export";

export type TimelineFileKind = "otio" | "fcpxml" | "edl" | "xmeml";

export const TIMELINE_FILE_LABELS: Record<TimelineFileKind, string> = {
	otio: "OpenTimelineIO",
	fcpxml: "Final Cut Pro XML",
	edl: "EDL",
	xmeml: "Premiere / Resolve XML",
};

export const TIMELINE_FILE_MIME: Record<TimelineFileKind, string> = {
	otio: "application/json",
	fcpxml: "application/xml",
	edl: "text/plain",
	xmeml: "application/xml",
};

/** The download extension; xmeml is the FCP7 XML that Premiere and Resolve open. */
export const TIMELINE_FILE_EXTENSIONS: Record<TimelineFileKind, string> = {
	otio: ".otio",
	fcpxml: ".fcpxml",
	edl: ".edl",
	xmeml: ".xml",
};

export interface TimelineFileAsset {
	id: string;
	name: string;
	type: string;
}

export interface BuildTimelineFileInput {
	kind: TimelineFileKind;
	project: TProject;
	scene: TScene;
	mediaAssets: TimelineFileAsset[];
}

export interface TimelineFile {
	filename: string;
	text: string;
	mimeType: string;
	warnings: string[];
}

const MAX_FILE_BASE_LENGTH = 120;

/** Path separators and characters Windows and POSIX both refuse in a name. */
const INVALID_FILENAME_CHARACTERS = /[/\\:*?"<>|]/g;

// eslint-disable-next-line no-control-regex -- control characters are exactly what we need to strip.
const CONTROL_CHARACTERS = /[\u0000-\u001F]/g;

/** A download name that is safe on every platform, always non-empty. */
export function safeFileBase(name: string): string {
	const sanitized = name
		.trim()
		.replace(INVALID_FILENAME_CHARACTERS, "-")
		.replace(CONTROL_CHARACTERS, "-")
		.replace(/-+/g, "-")
		.replace(/^[.\s]+|[.\s]+$/g, "");

	if (sanitized.length === 0) return "timeline";
	return sanitized.slice(0, MAX_FILE_BASE_LENGTH);
}

/** FCPXML only understands these three media kinds; anything else is dropped. */
function isFcpxmlMediaAsset(
	asset: TimelineFileAsset,
): asset is FcpxmlMediaAsset {
	return (
		asset.type === "video" || asset.type === "image" || asset.type === "audio"
	);
}

/**
 * One scene as the text of an interchange file. Pure: reads only its arguments
 * and returns the filename, the file body and anything the exporter could not
 * represent.
 */
export function buildTimelineFile({
	kind,
	project,
	scene,
	mediaAssets,
}: BuildTimelineFileInput): TimelineFile {
	const filename = `${safeFileBase(project.metadata.name)}${TIMELINE_FILE_EXTENSIONS[kind]}`;
	const mimeType = TIMELINE_FILE_MIME[kind];

	if (kind === "otio") {
		const timeline = exportSceneToOtio({
			project,
			scene,
			mediaAssets: mediaAssets.map(({ id, name }) => ({ id, name })),
		});
		return {
			filename,
			text: JSON.stringify(timeline, null, 2),
			mimeType,
			warnings: [],
		};
	}

	if (kind === "edl") {
		const { text, warnings } = exportSceneToEdl({ project, scene });
		return { filename, text, mimeType, warnings };
	}

	if (kind === "xmeml") {
		const { xml, warnings } = exportSceneToXmeml({
			project,
			scene,
			mediaAssets: mediaAssets.filter(isFcpxmlMediaAsset),
		});
		return { filename, text: xml, mimeType, warnings };
	}

	const { xml, warnings } = exportSceneToFcpxml({
		project,
		scene,
		mediaAssets: mediaAssets.filter(isFcpxmlMediaAsset),
	});
	return { filename, text: xml, mimeType, warnings };
}
