import { z } from "@/utils/zod";
import { canonicalJson, fingerprint } from "./revision";
import { insertTextSchema } from "./text-operation";
import { insertCaptionLineSchema } from "./caption-operation";
import { isBannedFont, BANNED_FONT_MESSAGE } from "./text-presets";
import { insertMediaSchema } from "./media-operation";
import { duckMusicSchema } from "./audio-operation";

/**
 * The shared editing vocabulary. People and agents change a project only through these typed, serialisable
 * operations; every one is validated against the live project before it can be previewed or applied.
 */

const id = z.string().min(1).max(200);
export const elementRefSchema = z.object({ trackId: id, elementId: id }).strict();
const paramValueSchema = z.union([z.number().finite(), z.string().max(5000), z.boolean()]);

export const lookParametersSchema = z
	.object({
		strength: z.number().min(0).max(1).optional(),
		exposure: z.number().min(-2).max(2).optional(),
		temperature: z.number().min(-1).max(1).optional(),
		tint: z.number().min(-1).max(1).optional(),
		contrast: z.number().min(-1).max(1).optional(),
		saturation: z.number().min(-1).max(1).optional(),
	})
	.strict();
export type LookParameters = z.infer<typeof lookParametersSchema>;

export const applyLookSchema = z
	.object({
		kind: z.literal("apply_look"),
		target: elementRefSchema,
		look: z.object({ id, version: z.number().int().positive() }).strict(),
		parameters: lookParametersSchema,
		scope: z.literal("footage_only"),
	})
	.strict();

export const removeLookSchema = z.object({ kind: z.literal("remove_look"), target: elementRefSchema }).strict();

export const setBackgroundSchema = z.object({
	kind: z.literal("set_background"),
	target: elementRefSchema,
	blur: z.number().finite().min(0).max(1).default(0),
	dim: z.number().finite().min(0).max(1).default(0),
	desaturate: z.number().finite().min(0).max(1).default(0),
	subjectExposure: z.number().finite().min(-1).max(1).default(0),
	subjectContrast: z.number().finite().min(-1).max(1).default(0),
}).strict();

export const setParamsSchema = z
	.object({
		kind: z.literal("set_params"),
		allowBannedFont: z.boolean().optional(),
		target: elementRefSchema,
		params: z.record(z.string().min(1).max(100), paramValueSchema).refine((params) => Object.keys(params).length <= 50, "At most 50 parameters"),
	})
	.strict().refine((operation) => operation.allowBannedFont || !isBannedFont({ fontFamily: operation.params.fontFamily }),
		BANNED_FONT_MESSAGE);

const seconds = z.number().finite().min(0).max(86_400);
export const cutRangeSchema = z.object({
	kind: z.literal("cut_range"),
	startSeconds: seconds,
	endSeconds: seconds,
	audioCrossfadeSeconds: z.number().finite().min(0).max(0.4).optional(),
	jCutSeconds: z.number().finite().min(0).max(0.4).optional(),
}).strict().refine((cut) => cut.endSeconds - cut.startSeconds >= 0.001, "A cut must last at least 0.001 seconds");

export const moveRangeSchema = z.object({
	kind: z.literal("move_range"),
	startSeconds: seconds,
	endSeconds: seconds,
	toSeconds: seconds,
}).strict().refine((move) => move.endSeconds - move.startSeconds >= 0.001, "A move must last at least 0.001 seconds");

export const punchInSchema = z.object({
	kind: z.literal("punch_in"),
	target: elementRefSchema,
	startSeconds: seconds,
	durationSeconds: z.number().finite().min(0.01).max(3600),
	scale: z.number().finite().min(1.05).max(1.6),
	easing: z.enum(["linear", "ease_in_out"]).optional(),
	/** Return to 1 within the span (default); false holds the zoom afterwards. */
	returnToOriginal: z.boolean().optional(),
	/** Zoom-in/out time (default 0.12 s). 0 is a hard framing cut: wide to medium on the frame, no visible zoom. */
	rampSeconds: z.number().finite().min(0).max(1).optional(),
}).strict().refine((punch) => punch.startSeconds + punch.durationSeconds <= 86_400, "The span must end within 24 hours");

export const editOperationSchema = z.discriminatedUnion("kind", [
	applyLookSchema, removeLookSchema, setParamsSchema, cutRangeSchema, moveRangeSchema, insertTextSchema, insertCaptionLineSchema, punchInSchema,
	insertMediaSchema, duckMusicSchema, setBackgroundSchema,
]);
export type EditOperation = z.infer<typeof editOperationSchema>;

export const MAX_PLAN_BYTES = 1_048_576;
export const editPlanSchema = z
	.object({
		schemaVersion: z.literal(1),
		id,
		projectId: id,
		baseRevisionId: z.string().regex(/^rev_[0-9a-f]{16}$/),
		idempotencyKey: id,
		purpose: z.string().min(1).max(500),
		operations: z.array(editOperationSchema).min(1).max(400),
		evidence: z
			.array(z.object({ kind: z.literal("explicit_selection"), elementIds: z.array(id).max(200) }).strict())
			.max(10),
	})
	.strict()
	.refine((plan) => new TextEncoder().encode(JSON.stringify(plan)).byteLength <= MAX_PLAN_BYTES, "Plan exceeds 1 MiB");
export type EditPlan = z.infer<typeof editPlanSchema>;

/** Identity of what a plan does: same project, base and operations give the same hash. */
export function planHash(plan: Pick<EditPlan, "projectId" | "baseRevisionId" | "operations">): string {
	return `plan_${fingerprint(canonicalJson({ p: plan.projectId, b: plan.baseRevisionId, o: plan.operations }))}`;
}
