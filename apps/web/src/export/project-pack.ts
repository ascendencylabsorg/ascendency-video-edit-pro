import {
	buildTimelineFile,
	safeFileBase,
	type TimelineFileAsset,
	type TimelineFileKind,
} from "@/interchange/timeline-file";
import type { TProject } from "@/project/types";
import {
	captionLinesFromTracks,
	writeSrt,
	writeVtt,
	type CaptionLine,
} from "@/subtitles/write";
import type { TScene } from "@/timeline/types";
import { buildZip, type ZipFile } from "./zip";

/** The interchange files every pack carries, in the order they are written. */
const PACK_KINDS: TimelineFileKind[] = ["otio", "fcpxml", "xmeml", "edl"];

/** What each interchange file opens in, for the README. */
const KIND_READERS: Record<TimelineFileKind, string> = {
	otio: "OpenTimelineIO: DaVinci Resolve and other editors with an OTIO adapter",
	fcpxml: "Final Cut Pro (FCPXML) and DaVinci Resolve",
	xmeml: "Premiere Pro and DaVinci Resolve (Final Cut Pro 7 XML)",
	edl: "any editor that reads CMX 3600 EDLs",
};

const README_NAME = "README.txt";

const textEncoder = new TextEncoder();

export interface BuildProjectPackInput {
	project: TProject;
	scene: TScene;
	mediaAssets: TimelineFileAsset[];
	/** Cues for captions.srt / captions.vtt; defaults to the scene's captions. */
	captions?: CaptionLine[];
}

export interface ProjectPack {
	filename: string;
	/** Backed by its own ArrayBuffer, ready for a Blob. */
	bytes: Uint8Array<ArrayBuffer>;
	warnings: string[];
}

function textBytes({ text }: { text: string }): Uint8Array {
	return textEncoder.encode(text);
}

function readmeText({ lines }: { lines: string[] }): string {
	return `${lines.join("\n")}\n`;
}

/**
 * The timeline as one downloadable pack: every interchange file, the captions
 * and a README, zipped. Media files are not embedded, only referenced.
 */
export function buildProjectPack({
	project,
	scene,
	mediaAssets,
	captions,
}: BuildProjectPackInput): ProjectPack {
	const files: ZipFile[] = [];
	const warnings: string[] = [];
	const readmeLines: string[] = [
		`${project.metadata.name} project pack`,
		"",
		"Media files are not included; relink them in your editor.",
		"",
	];

	for (const kind of PACK_KINDS) {
		const file = buildTimelineFile({ kind, project, scene, mediaAssets });
		files.push({ name: file.filename, bytes: textBytes({ text: file.text }) });
		warnings.push(...file.warnings.map((warning) => `${kind}: ${warning}`));
		readmeLines.push(`${file.filename} - ${KIND_READERS[kind]}`);
	}

	const cues = captions ?? captionLinesFromTracks({ tracks: scene.tracks });
	if (cues.length > 0) {
		files.push({
			name: "captions.srt",
			bytes: textBytes({ text: writeSrt({ lines: cues }) }),
		});
		files.push({
			name: "captions.vtt",
			bytes: textBytes({ text: writeVtt({ lines: cues }) }),
		});
		readmeLines.push("captions.srt - subtitles for YouTube and most editors");
		readmeLines.push("captions.vtt - subtitles for web players");
	}

	files.push({
		name: README_NAME,
		bytes: textBytes({ text: readmeText({ lines: readmeLines }) }),
	});

	return {
		filename: `${safeFileBase(project.metadata.name)} pack.zip`,
		bytes: buildZip({ files }),
		warnings,
	};
}
