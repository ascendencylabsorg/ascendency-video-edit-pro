import { z } from "@/utils/zod";
import { shadowSchema, strokeSchema, textStyleSchema } from "./text-operation";
import { isBannedFont, BANNED_FONT_MESSAGE } from "./text-presets";
import { mediaTimeFromSeconds } from "@/wasm";

const fraction = z.number().finite().min(0).max(1);
const color = z.string().regex(/^#[0-9a-fA-F]{6}$/);
const seconds = z.number().finite().min(0).max(86_400);

export const insertCaptionLineSchema = z.object({
	kind: z.literal("insert_caption_line"),
	words: z.array(z.object({
		text: z.string().trim().min(1).max(100).regex(/^\S+$/, "Each entry must contain one word"),
		startSeconds: seconds, endSeconds: seconds, emphasis: color.optional(),
		// Start a new line after this word (two-line caption cards).
		breakAfter: z.boolean().optional(),
		// A second type voice for this word (e.g. an italic serif accent inside a sans caption); scale is a real size step.
		font: z.object({
			family: z.string().trim().min(1).max(100).optional(),
			italic: z.boolean().optional(),
			weight: z.enum(["normal", "bold", "800", "900"]).optional(),
			scale: z.number().finite().min(0.5).max(2).optional(),
		}).strict().optional(),
	}).strict()).min(1).max(100),
	style: textStyleSchema,
	// reveal: each word appears as it is spoken (Captions-app cards); the card's full layout is reserved up front.
	// revealOpacity: how visible unspoken words are in reveal mode (0 = hidden until spoken; 0.35 = the card shows dimmed).
	highlight: z.object({
		color: color.optional(), mode: z.enum(["fill", "box", "scale", "reveal"]),
		revealOpacity: z.number().finite().min(0).max(0.9).optional(),
	}).strict().optional(),
	position: z.object({ x: fraction, y: fraction }).strict().optional(),
	avoid: z.object({ x: fraction, y: fraction, w: fraction.positive(), h: fraction.positive() }).strict().optional(),
	animation: z.enum(["none", "pop", "fade", "slide_up"]).optional(),
	track: z.string().min(1).max(200).optional(),
	allowBannedFont: z.boolean().optional(),
	// Default is a dark outline; a soft drop shadow with no outline is the Captions-app look.
	stroke: strokeSchema.optional(),
	shadow: shadowSchema.optional(),
}).strict().superRefine((operation, context) => {
	const issue = ({ path, message }: { path: (string | number)[]; message: string }) => context.addIssue({ code: "custom", path, message });
	if (!operation.allowBannedFont && isBannedFont({ fontFamily: operation.style.fontFamily })) {
		issue({ path: ["style", "fontFamily"], message: BANNED_FONT_MESSAGE });
	}
	for (const [index, word] of operation.words.entries()) {
		if (!operation.allowBannedFont && isBannedFont({ fontFamily: word.font?.family })) {
			issue({ path: ["words", index, "font", "family"], message: BANNED_FONT_MESSAGE });
		}
		if (mediaTimeFromSeconds({ seconds: word.endSeconds }) <= mediaTimeFromSeconds({ seconds: word.startSeconds })) {
			issue({ path: ["words", index], message: "Word end must follow start by at least one timeline tick" });
		}
		if (index > 0 && word.startSeconds < operation.words[index - 1].endSeconds) {
			issue({ path: ["words", index], message: "Words must be chronological and non-overlapping" });
		}
	}
	if (operation.words.length && operation.words.at(-1)!.endSeconds - operation.words[0].startSeconds > 3600) {
		issue({ path: ["words"], message: "Caption span must not exceed 3600 seconds" });
	}
	if (operation.words.map((word) => word.text).join(" ").length > 1000) {
		issue({ path: ["words"], message: "Caption content must not exceed 1000 characters" });
	}
	if ("preset" in operation.style && operation.style.preset === "hook_title" && (operation.words.length < 2 || operation.words.length > 5)) {
		issue({ path: ["words"], message: "hook_title requires 2–5 words" });
	}
	if (operation.avoid && (operation.avoid.x + operation.avoid.w > 1 || operation.avoid.y + operation.avoid.h > 1)) {
		issue({ path: ["avoid"], message: "Face rectangle must fit inside the canvas" });
	}
});

export type InsertCaptionLineOperation = z.infer<typeof insertCaptionLineSchema>;
