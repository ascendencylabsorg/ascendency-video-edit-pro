import { safeFileBase } from "@/interchange/timeline-file";

/** Where an export's cover image comes from. */
export type CoverSource = "none" | "playhead" | "image";

const COVER_IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

const DEFAULT_MAX_EDGE = 1920;

/** The download name for a cover image: "<video name> cover.jpg". */
export function coverFileName({
	projectName,
	extension,
}: {
	projectName: string;
	extension: "jpg" | "png";
}): string {
	return `${safeFileBase(projectName)} cover.${extension}`;
}

/** The cover's pixel size: same aspect, longest edge at most `maxEdge`. */
export function coverSize({
	width,
	height,
	maxEdge = DEFAULT_MAX_EDGE,
}: {
	width: number;
	height: number;
	maxEdge?: number;
}): { width: number; height: number } {
	const safeWidth = Math.max(1, width);
	const safeHeight = Math.max(1, height);
	const longest = Math.max(safeWidth, safeHeight);
	const scale = longest > maxEdge ? maxEdge / longest : 1;

	return {
		width: Math.max(1, Math.round(safeWidth * scale)),
		height: Math.max(1, Math.round(safeHeight * scale)),
	};
}

/** Only the image types a cover can be stored as. */
export function isCoverImageType({ mimeType }: { mimeType: string }): boolean {
	return COVER_IMAGE_TYPES.has(mimeType);
}

/** Encodes a canvas as a cover image. */
export async function captureCoverFromCanvas({
	canvas,
	mimeType = "image/jpeg",
	quality = 0.92,
}: {
	canvas: HTMLCanvasElement;
	mimeType?: string;
	quality?: number;
}): Promise<Blob> {
	const blob = await new Promise<Blob | null>((resolve) => {
		canvas.toBlob((result) => resolve(result), mimeType, quality);
	});

	if (!blob) {
		throw new Error("That frame could not be made into a cover image");
	}

	return blob;
}
