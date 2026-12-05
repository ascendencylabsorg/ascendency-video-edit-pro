import type { TProject } from "@/project/types";
import type {
	ImageElement,
	TimelineElement,
	TScene,
	UploadAudioElement,
	VideoElement,
} from "@/timeline/types";

/** MediaTime ticks per second (`TICKS_PER_SEC` in the Rust time crate). */
const TICKS_PER_SECOND = 120_000;

/** A CMX3600 EDL starts its record column at one hour. */
const RECORD_START_SECONDS = 3600;

type MediaElement = VideoElement | ImageElement | UploadAudioElement;

export interface ExportSceneToEdlInput {
	project: TProject;
	scene: TScene;
}

export interface EdlExportResult {
	text: string;
	warnings: string[];
}

/** Elements that point at a media asset we can reference from an event. */
function isMediaElement(element: TimelineElement): element is MediaElement {
	if (element.type === "video" || element.type === "image") return true;
	return element.type === "audio" && element.sourceType === "upload";
}

/** Whole frames as non-drop timecode: "HH:MM:SS:FF". */
export function edlTimecode({
	frames,
	fps,
}: {
	frames: number;
	fps: number;
}): string {
	const totalSeconds = Math.floor(frames / fps);
	const parts = [
		Math.floor(totalSeconds / 3600),
		Math.floor(totalSeconds / 60) % 60,
		totalSeconds % 60,
		frames % fps,
	];

	return parts.map((part) => String(part).padStart(2, "0")).join(":");
}

/** One CMX3600 event line; the columns are fixed width by spec. */
function eventLine({
	number,
	sourceIn,
	sourceOut,
	recordIn,
	recordOut,
}: {
	number: string;
	sourceIn: string;
	sourceOut: string;
	recordIn: string;
	recordOut: string;
}): string {
	return `${number}  ${"AX".padEnd(8)} ${"V".padEnd(5)} ${"C" + " ".repeat(8)}${sourceIn} ${sourceOut} ${recordIn} ${recordOut}`;
}

function retimeWarning(name: string): string {
	return `Speed change on "${name}" not exported yet.`;
}

/**
 * One scene as a CMX3600 EDL. Pure: reads only its arguments and returns the
 * text plus the things it could not represent.
 */
export function exportSceneToEdl({
	project,
	scene,
}: ExportSceneToEdlInput): EdlExportResult {
	const ratio =
		project.settings.fps.numerator / project.settings.fps.denominator;
	const fps = Math.round(ratio);
	const warnings: string[] = [];

	if (!Number.isInteger(ratio)) {
		warnings.push(
			`Frame rate ${ratio.toFixed(3)} written as ${fps} fps non-drop.`,
		);
	}

	const toFrames = (ticks: number): number =>
		Math.round((ticks * fps) / TICKS_PER_SECOND);

	const events = [...scene.tracks.main.elements]
		.filter(isMediaElement)
		.sort((a, b) => a.startTime - b.startTime);

	const lines = [`TITLE: ${project.metadata.name}`, "FCM: NON-DROP FRAME", ""];

	const recordStart = RECORD_START_SECONDS * fps;

	events.forEach((element, index) => {
		const sourceIn = toFrames(element.trimStart);
		const sourceOut = sourceIn + toFrames(element.duration);
		const recordIn = recordStart + toFrames(element.startTime);
		const recordOut = recordIn + toFrames(element.duration);

		lines.push(
			eventLine({
				number: String(index + 1).padStart(3, "0"),
				sourceIn: edlTimecode({ frames: sourceIn, fps }),
				sourceOut: edlTimecode({ frames: sourceOut, fps }),
				recordIn: edlTimecode({ frames: recordIn, fps }),
				recordOut: edlTimecode({ frames: recordOut, fps }),
			}),
			`* FROM CLIP NAME: ${element.name}`,
			"",
		);

		if (
			element.type === "video" &&
			element.retime &&
			element.retime.rate !== 1
		) {
			warnings.push(retimeWarning(element.name));
		}
	});

	const hasOtherTracks =
		scene.tracks.overlay.some((track) => track.elements.length > 0) ||
		scene.tracks.audio.some((track) => track.elements.length > 0);
	if (hasOtherTracks) warnings.push("Only the main track is in the EDL.");

	return { text: `${lines.join("\n")}\n`, warnings };
}
