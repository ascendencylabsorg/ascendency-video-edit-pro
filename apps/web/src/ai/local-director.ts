import { LOOKS, type LookDefinition } from "@/colour/looks";
import type { EditOperation, LookParameters } from "@/editing/operations";
import type { ElementSummary } from "./context";
import type { DirectorRequest, DirectorResponse, PlanProvider } from "./provider";

/**
 * The built-in director. It interprets colour and look instructions with explicit, inspectable rules and runs
 * entirely on this device. It does not pretend to understand requests outside that scope: it says so.
 */

const SUGGESTIONS = [
	"Make the selected clips warmer",
	"Give this a cool documentary look, keep the title",
	"Black and white, slightly brighter",
	"Moody and dramatic for the night shots",
];

const LOOK_WORDS = /\b(look|grade|colou?r|warm|cool|cold|tone|film|cinematic|mono|black and white|b&w|moody|dramatic|bright|dark|contrast|saturat|vibrant|muted|punchy|golden|steel|night|clean)/i;

type Adjustment = { pattern: RegExp; apply: (p: LookParameters) => LookParameters; reason: string };

const ADJUSTMENTS: Adjustment[] = [
	{ pattern: /\b(brighter|lift|lighter)\b/i, apply: (p) => ({ ...p, exposure: (p.exposure ?? 0) + 0.25 }), reason: "brighter: +0.25 stops" },
	{ pattern: /\b(darker|deeper)\b/i, apply: (p) => ({ ...p, exposure: (p.exposure ?? 0) - 0.25 }), reason: "darker: -0.25 stops" },
	{ pattern: /\b(more contrast|punchy|punchier|crisper)\b/i, apply: (p) => ({ ...p, contrast: (p.contrast ?? 0) + 0.15 }), reason: "more contrast" },
	{ pattern: /\b(softer|flatter|less contrast|gentle)\b/i, apply: (p) => ({ ...p, contrast: (p.contrast ?? 0) - 0.12 }), reason: "softer contrast" },
	{ pattern: /\b(vibrant|more colou?r|saturated|richer)\b/i, apply: (p) => ({ ...p, saturation: (p.saturation ?? 0) + 0.2 }), reason: "more colour" },
	{ pattern: /\b(muted|less colou?r|desaturat\w*)\b/i, apply: (p) => ({ ...p, saturation: (p.saturation ?? 0) - 0.2 }), reason: "less colour" },
	{ pattern: /\b(warmer|warm)\b/i, apply: (p) => ({ ...p, temperature: (p.temperature ?? 0) + 0.1 }), reason: "extra warmth" },
	{ pattern: /\b(cooler|cool|colder)\b/i, apply: (p) => ({ ...p, temperature: (p.temperature ?? 0) - 0.1 }), reason: "extra coolness" },
];

function strengthFor(instruction: string): { strength: number; reason: string } {
	if (/\b(slightly|a little|a touch|subtle|subtly|hint|gently)\b/i.test(instruction)) return { strength: 0.45, reason: "subtle: 45% strength" };
	if (/\b(very|much|really|strong|strongly|a lot|heavily|bold)\b/i.test(instruction)) return { strength: 0.9, reason: "strong: 90% strength" };
	return { strength: 0.65, reason: "default: 65% strength, so the footage keeps its own character" };
}

/** Scores each look by how many of its keywords the instruction contains (longer phrases first). */
export function chooseLook(instruction: string): { look: LookDefinition; matched: string[] } {
	const text = instruction.toLowerCase();
	let best: { look: LookDefinition; matched: string[] } = { look: LOOKS[0], matched: [] };
	for (const look of LOOKS) {
		const matched = look.keywords.filter((keyword) => new RegExp(`\\b${keyword.replace(/[&]/g, "\\$&")}\\b`, "i").test(text));
		if (matched.length > best.matched.length) best = { look, matched };
	}
	return best;
}

function isFootage(element: ElementSummary): boolean {
	return element.type === "video" || element.type === "image";
}

function chooseTargets(request: DirectorRequest): { targets: ElementSummary[]; notes: string[] } {
	const notes: string[] = [];
	const footage = request.context.elements.filter(isFootage);
	const selected = request.context.selected.filter(isFootage);
	const pool = selected.length > 0 ? selected : footage;
	if (selected.length === 0) notes.push("Nothing is selected, so this applies to every clip of footage.");
	for (const element of request.context.selected.filter((candidate) => !isFootage(candidate))) {
		notes.push(`Left "${element.name}" alone: looks grade footage, and titles keep their own colours.`);
	}
	const targets = pool.filter((element) => {
		if (element.protection?.locks.visual) {
			const role = element.protection.role ? ` ${element.protection.role}` : "";
			notes.push(`Left "${element.name}" alone: it is your protected${role} (look and styling locked).`);
			return false;
		}
		return true;
	});
	return { targets, notes };
}

export function proposeLook(request: DirectorRequest): DirectorResponse {
	const instruction = request.instruction.trim();
	if (!LOOK_WORDS.test(instruction)) {
		return {
			kind: "unsupported",
			message: "The built-in director handles looks and colour so far. Cuts, pacing and titles come next; connect Claude Code or Codex for broader requests.",
			suggestions: SUGGESTIONS,
		};
	}
	if (request.context.selected.length > 0 && !request.context.selected.some(isFootage)) {
		return {
			kind: "unsupported",
			message: "Looks grade footage, and nothing you selected is footage. Select one or more clips, or clear the selection to grade every clip.",
			suggestions: SUGGESTIONS,
		};
	}
	const { targets, notes } = chooseTargets(request);
	if (targets.length === 0) {
		return { kind: "unsupported", message: "There is no unprotected footage to change. Select a clip, or relax a protection.", suggestions: SUGGESTIONS };
	}
	const { look, matched } = chooseLook(instruction);
	const { strength, reason: strengthReason } = strengthFor(instruction);
	const applied = ADJUSTMENTS.filter((adjustment) => adjustment.pattern.test(instruction) && !look.keywords.some((k) => adjustment.pattern.test(k)));
	const parameters = applied.reduce<LookParameters>((current, adjustment) => adjustment.apply(current), { strength });

	const operations: EditOperation[] = targets.map((target) => ({
		kind: "apply_look",
		target: { trackId: target.trackId, elementId: target.elementId },
		look: { id: look.id, version: look.version },
		parameters,
		scope: "footage_only",
	}));
	const rationale = [
		matched.length > 0 ? `${look.name}, because you asked for "${matched.join('", "')}".` : `${look.name}, the clean house look, as no specific look was named.`,
		`Strength ${strengthReason}.`,
		...applied.map((adjustment) => `Adjusted for ${adjustment.reason}.`),
		...notes,
	];
	return {
		kind: "proposal",
		rationale,
		plan: {
			schemaVersion: 1,
			id: `plan_${request.requestId}`,
			projectId: request.context.projectId,
			baseRevisionId: request.context.revisionId,
			idempotencyKey: request.requestId,
			purpose: instruction.slice(0, 500),
			operations,
			evidence: [{ kind: "explicit_selection", elementIds: request.context.selected.map((element) => element.elementId) }],
		},
	};
}

export const localDirector: PlanProvider = {
	id: "local-director",
	label: "Built-in director",
	runsOn: "this device",
	propose: (request) => Promise.resolve(proposeLook(request)),
};
