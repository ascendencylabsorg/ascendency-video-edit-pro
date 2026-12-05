import { edlToOtio, parseEdl } from "@/interchange/edl/import";
import { importFcpxml } from "@/interchange/fcpxml/import";
import {
	importOtioTimeline,
	type ImportMediaAsset,
	type ImportOtioResult,
} from "@/interchange/otio/import";
import { parseOtio } from "@/interchange/otio/validate";
import { parseXmeml, xmemlToOtio } from "@/interchange/xmeml/import";
import type { TScene } from "@/timeline/types";

/** A timeline file larger than this is not one anyone could edit, and not one we read. */
export const MAX_TIMELINE_FILE_BYTES = 50_000_000;

export type TimelineImportKind = "otio" | "fcpxml" | "xmeml" | "edl";

export interface ImportTimelineFileTextInput {
	text: string;
	kind: TimelineImportKind;
	fileName: string;
	mediaAssets: ImportMediaAsset[];
	makeId: () => string;
}

export type ImportTimelineFileTextResult =
	| {
			ok: true;
			scene: Omit<TScene, "createdAt" | "updatedAt">;
			warnings: string[];
			unmatched: string[];
	  }
	| { ok: false; error: string };

/** Which importer a file name belongs to, from its extension alone. */
export function kindFromFileName({
	name,
}: {
	name: string;
}): TimelineImportKind | undefined {
	const lower = name.toLowerCase();
	if (lower.endsWith(".otio")) return "otio";
	if (lower.endsWith(".fcpxml") || lower.endsWith(".xml")) return "fcpxml";
	if (lower.endsWith(".edl")) return "edl";
	return undefined;
}

/** How much of the file is read to tell the two XML formats apart. */
const XML_KIND_PEEK = 2000;

/**
 * Which importer a file belongs to. The extension decides, except that both
 * Final Cut Pro 7 XML and FCPXML are ".xml": the root element tells them apart.
 */
export function kindFromFile({
	name,
	text,
}: {
	name: string;
	text: string;
}): TimelineImportKind | undefined {
	const kind = kindFromFileName({ name });
	if (kind !== "fcpxml") return kind;
	const head = text.slice(0, XML_KIND_PEEK);
	return head.includes("<xmeml") ? "xmeml" : kind;
}

/** `"My edit.fcpxml"` -> `"My edit"`; a file with no extension keeps its whole name. */
function nameWithoutExtension({ fileName }: { fileName: string }): string {
	const dot = fileName.lastIndexOf(".");
	return dot === -1 ? fileName : fileName.slice(0, dot);
}

/** What the importers call a timeline that carries no name of its own. */
const NAMELESS_TIMELINE = "Imported timeline";

/** An EDL has no frame rate of its own, so it is read at a fixed one. */
const EDL_FRAME_RATE_WARNING = "EDL read at 30 fps.";

/**
 * The imported scene decides its name when it has one; otherwise the file does.
 * A scene is never named nothing. A timeline the importers had to name
 * themselves did not really carry a name, so the file's name is better.
 */
function sceneNameFor({
	importedName,
	fileName,
}: {
	importedName: string;
	fileName: string;
}): string {
	const imported = importedName.trim();
	if (imported.length > 0 && imported !== NAMELESS_TIMELINE) {
		return importedName;
	}
	const fromFile = nameWithoutExtension({ fileName }).trim();
	return fromFile.length > 0 ? fromFile : NAMELESS_TIMELINE;
}

/**
 * Untrusted timeline text in, a scene ready to be added to the project out.
 * Pure: reads only its arguments, and never makes the imported scene main.
 */
export function importTimelineFileText({
	text,
	kind,
	fileName,
	mediaAssets,
	makeId,
}: ImportTimelineFileTextInput): ImportTimelineFileTextResult {
	let imported: ImportOtioResult;
	let warnings: string[];

	if (kind === "edl") {
		// An EDL carries no frame rate of its own, and the project's is not part
		// of this input, so it is read at the only rate we can assume.
		const fps = 30;
		const parsed = parseEdl({ text, fps });
		if (!parsed.ok) return { ok: false, error: parsed.error };
		imported = importOtioTimeline({
			timeline: edlToOtio({ title: parsed.title, events: parsed.events, fps }),
			mediaAssets,
			makeId,
		});
		warnings = [
			EDL_FRAME_RATE_WARNING,
			...parsed.warnings,
			...imported.warnings,
		];
	} else if (kind === "otio") {
		const parsed = parseOtio(text);
		if (!parsed.ok) return { ok: false, error: parsed.error };
		imported = importOtioTimeline({
			timeline: parsed.timeline,
			mediaAssets,
			makeId,
		});
		warnings = [...parsed.warnings, ...imported.warnings];
	} else if (kind === "xmeml") {
		const parsed = parseXmeml({ text });
		if (!parsed.ok) return { ok: false, error: parsed.error };
		imported = importOtioTimeline({
			timeline: xmemlToOtio({
				title: parsed.title,
				events: parsed.events,
				fps: parsed.fps,
			}),
			mediaAssets,
			makeId,
		});
		warnings = [...parsed.warnings, ...imported.warnings];
	} else {
		const result = importFcpxml({ text, mediaAssets, makeId });
		if (!result.ok) return { ok: false, error: result.error };
		imported = result.result;
		warnings = [...imported.warnings];
	}

	return {
		ok: true,
		scene: {
			...imported.scene,
			name: sceneNameFor({ importedName: imported.scene.name, fileName }),
			isMain: false,
		},
		warnings,
		unmatched: imported.unmatched,
	};
}
