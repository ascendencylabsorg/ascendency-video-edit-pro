import { normalizeEmphasisWord } from "@/text/runs";
import { z } from "@/utils/zod";
import { isBannedFont, TEXT_PRESET_NAMES, BANNED_FONT_MESSAGE } from "./text-presets";

const color = z.string().regex(/^#[0-9a-fA-F]{6}$/, "Use a six-digit hex colour");
const fraction = z.number().finite().min(0).max(1);

const effectColor = z.string().regex(/^#[0-9a-fA-F]{6}(?:[0-9a-fA-F]{2})?$/);
export const strokeSchema = z.object({ enabled: z.boolean(), color: effectColor, width: z.number().finite().min(0).max(0.5) }).strict();
export const shadowSchema = z.object({
	enabled: z.boolean(), color: effectColor, blur: z.number().finite().min(0).max(1),
	offsetX: z.number().finite().min(-1).max(1), offsetY: z.number().finite().min(-1).max(1),
}).strict();
const emphasisSchema = z.object({
	word: z.string().trim().min(1).max(100).regex(/^\S+$/, "Emphasis is one word"), color,
}).strict();

export const textStyleSchema = z.union([
	z.object({ preset: z.enum(TEXT_PRESET_NAMES), fontFamily: z.string().trim().min(1).max(100).optional() }).strict(),
	z.object({
		fontFamily: z.string().trim().min(1).max(100).optional(),
		// Editor units: rendered pixels = fontSize * canvasHeight / 90.
		fontSize: z.number().finite().min(1).max(30).optional(),
		fontWeight: z.enum(["normal", "bold", "800", "900"]).optional(),
		color: color.optional(),
		uppercase: z.boolean().optional(),
		alignment: z.enum(["left", "center", "right"]).optional(),
		backgroundColor: color.optional(),
		backgroundOpacity: fraction.optional(),
		position: z.object({ x: fraction, y: fraction }).strict().optional(),
	}).strict().refine((style) => Object.keys(style).length > 0, "Supply a preset or at least one explicit style field"),
]);

export const insertTextSchema = z.object({
	kind: z.literal("insert_text"),
	startSeconds: z.number().finite().min(0).max(86_400),
	durationSeconds: z.number().finite().min(0.01).max(3_600),
	content: z.string().trim().min(1).max(1_000),
	style: textStyleSchema,
	allowBannedFont: z.boolean().optional(),
	animation: z.enum(["none", "pop", "fade", "slide_up"]).optional(),
	track: z.string().min(1).max(200).optional(),
	// The legacy single-word object remains readable for existing agent plans.
	emphasis: z.union([emphasisSchema, z.array(emphasisSchema).min(1).max(50)]).optional(),
	stroke: strokeSchema.optional(),
	shadow: shadowSchema.optional(),
	background: z.object({ enabled: z.boolean(), color: color.optional(), opacity: fraction.optional() }).strict().optional(),
}).strict().superRefine((operation, context) => {
	if (!operation.allowBannedFont && isBannedFont({ fontFamily: operation.style.fontFamily })) {
		context.addIssue({ code: "custom", path: ["style", "fontFamily"], message: BANNED_FONT_MESSAGE });
	}
	if (operation.startSeconds + operation.durationSeconds > 86_400) {
		context.addIssue({ code: "custom", path: ["durationSeconds"], message: "Text must end within 86400 seconds" });
	}
	if ("preset" in operation.style && operation.style.preset === "hook_title") {
		const count = operation.content.split(/\s+/).length;
		if (count < 2 || count > 5) {
			context.addIssue({ code: "custom", path: ["content"], message: "hook_title requires 2–5 words" });
		}
	}
	const emphasis = operation.emphasis ? (Array.isArray(operation.emphasis) ? operation.emphasis : [operation.emphasis]) : [];
	const seen = new Set<string>();
	for (const [index, entry] of emphasis.entries()) {
		const word = normalizeEmphasisWord({ word: entry.word });
		if (!word || !operation.content.split(/\s+/).some((token) => normalizeEmphasisWord({ word: token }) === word)) {
			context.addIssue({ code: "custom", path: ["emphasis", index, "word"], message: "Emphasis must name a word in content" });
		}
		if (seen.has(word)) context.addIssue({ code: "custom", path: ["emphasis", index], message: "Duplicate emphasis word" });
		seen.add(word);
	}
});

export type InsertTextOperation = z.infer<typeof insertTextSchema>;
