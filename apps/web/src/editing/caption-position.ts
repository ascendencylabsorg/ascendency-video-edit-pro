import { isScalarChannel } from "@/animation/interpolation";
import { isLeafChannelData } from "@/animation/channel-data";
import { getTextMeasurementContext, measureTextElement } from "@/text/measure-element";
import type { TextCanvasContext } from "@/text/layout";
import { isFontReady } from "@/fonts/google-fonts";
import type { TextElement } from "@/timeline/types";
import type { InsertCaptionLineOperation } from "./caption-operation";
import { StagingError } from "./stage";

/** Measure every word state, including box/scale, outline, shadow and the entrance envelope. */
export function positionCaptionStates({ elements, operation, canvas, index, ctx }: {
	elements: TextElement[];
	operation: InsertCaptionLineOperation;
	canvas: { width: number; height: number };
	index: number;
	ctx?: TextCanvasContext;
}): TextElement[] {
	if (!operation.avoid) return elements;
	if (!ctx && typeof document !== "undefined" && elements.some((element) => !isFontReady({
		family: String(element.params.fontFamily),
		weight: element.params.fontWeight === "normal" ? 400 : element.params.fontWeight === "bold" ? 700 : Number(element.params.fontWeight),
	}))) {
		throw new StagingError({ operationIndex: index, message: "Load the caption font before measuring face avoidance" });
	}
	let context: TextCanvasContext;
	try { context = ctx ?? getTextMeasurementContext(); } catch {
		throw new StagingError({ operationIndex: index, message: "Face avoidance requires a loaded font and canvas measurement context" });
	}
	const rects = elements.map((element) => measureTextElement({ element, canvasHeight: canvas.height, localTime: 0, ctx: context }).visualRect);
	const left = Math.min(0, ...rects.map((rect) => rect.left));
	const right = Math.max(0, ...rects.map((rect) => rect.left + rect.width));
	const top = Math.min(0, ...rects.map((rect) => rect.top));
	const bottom = Math.max(0, ...rects.map((rect) => rect.top + rect.height)) + (operation.animation === "slide_up" ? canvas.height * 0.025 : 0);
	const x = Number(elements[0].params["transform.positionX"]) + canvas.width / 2;
	const originalY = Number(elements[0].params["transform.positionY"]) + canvas.height / 2;
	const face = {
		left: operation.avoid.x * canvas.width, right: (operation.avoid.x + operation.avoid.w) * canvas.width,
		top: operation.avoid.y * canvas.height, bottom: (operation.avoid.y + operation.avoid.h) * canvas.height,
	};
	const margin = canvas.height * 0.02;
	const candidates = [originalY, face.top - margin - bottom, face.bottom + margin - top]
		.sort((a, b) => Math.abs(a - originalY) - Math.abs(b - originalY));
	const y = candidates.find((candidate) => x + left >= 0 && x + right <= canvas.width &&
		candidate + top >= margin && candidate + bottom <= canvas.height - margin &&
		(x + right <= face.left || x + left >= face.right || candidate + bottom <= face.top || candidate + top >= face.bottom));
	if (y === undefined) {
		throw new StagingError({ operationIndex: index, message: "Caption cannot fit on canvas without overlapping the supplied face region; shorten it or reduce fontSize" });
	}
	const delta = y - originalY;
	return elements.map((element) => {
		const channel = element.animations?.["transform.positionY"];
		const animations = channel && isLeafChannelData(channel) && isScalarChannel(channel) ? {
			...element.animations, "transform.positionY": { ...channel, keys: channel.keys.map((key) => ({ ...key, value: key.value + delta })) },
		} : element.animations;
		return { ...element, params: { ...element.params, "transform.positionY": Number(element.params["transform.positionY"]) + delta }, animations };
	});
}
