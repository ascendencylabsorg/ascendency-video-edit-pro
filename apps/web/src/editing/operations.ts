import { z } from "@/utils/zod";
import { canonicalJson, fingerprint } from "./revision";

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

export const setParamsSchema = z
	.object({
		kind: z.literal("set_params"),
		target: elementRefSchema,
		params: z.record(z.string().min(1).max(100), paramValueSchema),
	})
	.strict();

export const editOperationSchema = z.discriminatedUnion("kind", [applyLookSchema, removeLookSchema, setParamsSchema]);
export type EditOperation = z.infer<typeof editOperationSchema>;

export const editPlanSchema = z
	.object({
		schemaVersion: z.literal(1),
		id,
		projectId: id,
		baseRevisionId: z.string().regex(/^rev_[0-9a-f]{16}$/),
		idempotencyKey: id,
		purpose: z.string().min(1).max(500),
		operations: z.array(editOperationSchema).min(1).max(50),
		evidence: z
			.array(z.object({ kind: z.literal("explicit_selection"), elementIds: z.array(id).max(200) }).strict())
			.max(10),
	})
	.strict();
export type EditPlan = z.infer<typeof editPlanSchema>;

/** Identity of what a plan does: same project, base and operations give the same hash. */
export function planHash(plan: Pick<EditPlan, "projectId" | "baseRevisionId" | "operations">): string {
	return `plan_${fingerprint(canonicalJson({ p: plan.projectId, b: plan.baseRevisionId, o: plan.operations }))}`;
}
