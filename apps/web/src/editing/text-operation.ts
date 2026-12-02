import { z } from "@/utils/zod";

const color = z.string().regex(/^#[0-9a-fA-F]{6}$/, "Use a six-digit hex colour");
const fraction = z.number().finite().min(0).max(1);

export const textStyleSchema = z.union([
	z.object({ preset: z.enum(["captions_bold", "hook_title"]) }).strict(),
	z.object({
		fontFamily: z.string().trim().min(1).max(100).optional(),
		// Editor units: rendered pixels = fontSize * canvasHeight / 90.
		fontSize: z.number().finite().min(1).max(30).optional(),
		fontWeight: z.enum(["normal", "bold"]).optional(),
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
	animation: z.enum(["none", "pop", "fade", "slide_up"]).optional(),
	track: z.string().min(1).max(200).optional(),
	emphasis: z.object({
		word: z.string().trim().min(1).max(100).regex(/^\S+$/, "Emphasis is one word"),
		color,
	}).strict().optional(),
}).strict().superRefine((operation, context) => {
	if (operation.startSeconds + operation.durationSeconds > 86_400) {
		context.addIssue({ code: "custom", path: ["durationSeconds"], message: "Text must end within 86400 seconds" });
	}
	if ("preset" in operation.style && operation.style.preset === "hook_title") {
		const count = operation.content.split(/\s+/).length;
		if (count < 2 || count > 5) {
			context.addIssue({ code: "custom", path: ["content"], message: "hook_title requires 2–5 words" });
		}
	}
	if (operation.emphasis) {
		const normalize = ({ word }: { word: string }) => word.toLocaleLowerCase("en-US").replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
		const emphasized = normalize({ word: operation.emphasis.word });
		if (!emphasized || !operation.content.split(/\s+/).some((word) => normalize({ word }) === emphasized)) {
			context.addIssue({ code: "custom", path: ["emphasis", "word"], message: "Emphasis must name a word in content" });
		}
	}
});

export type InsertTextOperation = z.infer<typeof insertTextSchema>;
