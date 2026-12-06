/**
 * Template matching, as OpenCV's matchTemplate does it: a patch from the first
 * frame is slid over a search window in each later frame and the offset with
 * the smallest sum of squared differences wins. This is the building block of
 * Kdenlive's Motion Tracker.
 *
 * The template is taken from frame 0 once and never re-sampled, so the tracked
 * box cannot drift: every frame is matched against the same pixels.
 */
import { toGray } from "@/stabilise/motion";

/** A greyscale frame: one byte of luma per pixel, row-major. */
export interface GrayFrame {
	data: Uint8Array;
	width: number;
	height: number;
}

/** A rectangle in frame pixels. */
export interface Box {
	x: number;
	y: number;
	w: number;
	h: number;
}

/** Where the template sits on a frame, relative to frame 0. */
export interface Displacement {
	dx: number;
	dy: number;
}

/**
 * RGBA frames (as the samplers return them) to luma frames, via vid.stab's luma
 * weights. `toGray` hands back normalised floats, so scale back to bytes and
 * clamp: a Uint8Array would silently wrap a value outside 0..255.
 */
export function toGrayFrame({
	rgba,
	width,
	height,
}: {
	rgba: Uint8ClampedArray | Uint8Array;
	width: number;
	height: number;
}): GrayFrame {
	const luma = toGray({ rgba, width, height });
	const data = new Uint8Array(luma.length);
	for (let index = 0; index < luma.length; index += 1) {
		// Black is 0 and white is 255, so a saturated patch matches exactly.
		data[index] = Math.min(
			255,
			Math.max(0, Math.round((luma[index] ?? 0) * 255)),
		);
	}
	return { data, width, height };
}

/** Squared differences between the template patch and the frame at `candidate`. */
function ssdAt({
	template,
	frame,
	boxWidth,
	boxHeight,
	frameWidth,
	candidateX,
	candidateY,
	cutoff,
}: {
	template: Uint8Array;
	frame: Uint8Array;
	boxWidth: number;
	boxHeight: number;
	frameWidth: number;
	candidateX: number;
	candidateY: number;
	cutoff: number;
}): number {
	let total = 0;
	for (let row = 0; row < boxHeight; row += 1) {
		const templateLine = row * boxWidth;
		const frameLine = (candidateY + row) * frameWidth + candidateX;
		for (let column = 0; column < boxWidth; column += 1) {
			const difference =
				(frame[frameLine + column] ?? 0) -
				(template[templateLine + column] ?? 0);
			total += difference * difference;
		}
		// No candidate this much worse can win, so stop adding pixels up.
		if (total >= cutoff) return total;
	}
	return total;
}

function readBox({ frame, box }: { frame: GrayFrame; box: Box }): Uint8Array {
	const pixels = new Uint8Array(box.w * box.h);
	for (let row = 0; row < box.h; row += 1) {
		for (let column = 0; column < box.w; column += 1) {
			pixels[row * box.w + column] =
				frame.data[(box.y + row) * frame.width + box.x + column] ?? 0;
		}
	}
	return pixels;
}

/**
 * Tracks the box from frame 0 through every later frame. Each frame is searched
 * within +-`search` whole pixels of the previous frame's match, clipped to keep
 * the box inside the frame. Returns one displacement per frame, the first zero.
 */
export function trackTemplate({
	frames,
	box,
	search = 24,
}: {
	frames: GrayFrame[];
	box: Box;
	search?: number;
}): Displacement[] {
	const first = frames[0];
	if (!first || box.w <= 0 || box.h <= 0) return [];

	const template = readBox({ frame: first, box });
	const maxX = Math.max(0, first.width - box.w);
	const maxY = Math.max(0, first.height - box.h);

	let positionX = Math.min(Math.max(0, box.x), maxX);
	let positionY = Math.min(Math.max(0, box.y), maxY);
	const displacements: Displacement[] = [{ dx: 0, dy: 0 }];

	for (let index = 1; index < frames.length; index += 1) {
		const frame = frames[index];
		if (!frame) {
			displacements.push({
				dx: positionX - box.x,
				dy: positionY - box.y,
			});
			continue;
		}

		let bestX = positionX;
		let bestY = positionY;
		let bestScore = Number.POSITIVE_INFINITY;

		const fromX = Math.max(0, positionX - search);
		const toX = Math.min(maxX, positionX + search);
		const fromY = Math.max(0, positionY - search);
		const toY = Math.min(maxY, positionY + search);

		for (let candidateY = fromY; candidateY <= toY; candidateY += 1) {
			for (let candidateX = fromX; candidateX <= toX; candidateX += 1) {
				const score = ssdAt({
					template,
					frame: frame.data,
					boxWidth: box.w,
					boxHeight: box.h,
					frameWidth: frame.width,
					candidateX,
					candidateY,
					cutoff: bestScore,
				});
				if (score < bestScore) {
					bestScore = score;
					bestX = candidateX;
					bestY = candidateY;
				}
			}
		}

		positionX = bestX;
		positionY = bestY;
		displacements.push({
			dx: positionX - box.x,
			dy: positionY - box.y,
		});
	}

	return displacements;
}
