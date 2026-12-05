import { describe, expect, test } from "bun:test";
import { backgroundEffectDefinition, resolveBackgroundParameters } from "@/effects/definitions/background";
import { registerDefaultEffects } from "@/effects/definitions";
import { effectsRegistry } from "@/effects/registry";
import { editOperationSchema, type EditOperation, type EditPlan } from "@/editing/operations";
import { stagePlan } from "@/editing/stage";
import { fakeEditor, sampleTracks } from "./fixtures";

function background(values: Partial<Extract<EditOperation, { kind: "set_background" }>> = {}): Extract<EditOperation, { kind: "set_background" }> {
	return {
		kind: "set_background", target: { trackId: "main", elementId: "a" },
		blur: 0.6, dim: 0.3, desaturate: 0, subjectExposure: 0.2, subjectContrast: 0.1, ...values,
	};
}

function planFor({ baseRevisionId, operations = [background()] }: { baseRevisionId: string; operations?: EditOperation[] }): EditPlan {
	return {
		schemaVersion: 1, id: "background-plan", projectId: "project_1", baseRevisionId,
		idempotencyKey: "background-plan", purpose: "Separate the speaker from the kitchen", operations, evidence: [],
	};
}

describe("background parameters", () => {
	test("registers all six bounded controls and normalizes imported or animated values", () => {
		registerDefaultEffects();
		expect(effectsRegistry.get("background")).toBe(backgroundEffectDefinition);
		expect(backgroundEffectDefinition.params.map(({ key }) => key)).toEqual(["remove", "blur", "dim", "desaturate", "subjectExposure", "subjectContrast"]);
		expect(resolveBackgroundParameters({ blur: 2, dim: -1, desaturate: Infinity, subjectExposure: -2, subjectContrast: "bad" })).toEqual({
			remove: 0, blur: 1, dim: 0, desaturate: 0, subjectExposure: -1, subjectContrast: 0,
		});
	});

	test("accepts endpoints and rejects out-of-range, nonfinite, unknown and wrong-type values", () => {
		for (const key of ["blur", "dim", "desaturate"] as const) {
			for (const value of [0, 1]) expect(editOperationSchema.safeParse(background({ [key]: value })).success).toBe(true);
			for (const value of [-0.01, 1.01, NaN, Infinity]) expect(editOperationSchema.safeParse(background({ [key]: value })).success).toBe(false);
		}
		for (const key of ["subjectExposure", "subjectContrast"] as const) {
			for (const value of [-1, 1]) expect(editOperationSchema.safeParse(background({ [key]: value })).success).toBe(true);
			for (const value of [-1.01, 1.01, NaN, Infinity]) expect(editOperationSchema.safeParse(background({ [key]: value })).success).toBe(false);
		}
		expect(editOperationSchema.safeParse({ ...background(), blur: "0.6" }).success).toBe(false);
		expect(editOperationSchema.safeParse({ ...background(), arbitrary: true }).success).toBe(false);
		const parsed = editOperationSchema.parse({ kind: "set_background", target: { trackId: "main", elementId: "a" } });
		expect(parsed).toEqual(background({ blur: 0, dim: 0, subjectExposure: 0, subjectContrast: 0 }));
	});
});

describe("set_background staging", () => {
	test("stages immutably, keeps other effects and replaces existing background values and animations", () => {
		const before = sampleTracks();
		before.main.elements[0] = {
			...before.main.elements[0],
			effects: [
				{ id: "grade", type: "cinematic-look", enabled: true, params: { look: "warm_analogue@1" } },
				{ id: "bg", type: "background", enabled: false, params: { blur: 0.9 } },
			],
			animations: {
				"effects.bg.blur": { keys: [] },
				"effects.grade.strength": { keys: [] },
			},
		};
		const snapshot = structuredClone(before);
		const after = stagePlan({ tracks: before, operations: [background()] });
		expect(before).toEqual(snapshot);
		expect(after.main.elements[0].effects).toEqual([
			{ id: "grade", type: "cinematic-look", enabled: true, params: { look: "warm_analogue@1" } },
			{ id: "bg", type: "background", enabled: true, params: { remove: 0, blur: 0.6, dim: 0.3, desaturate: 0, subjectExposure: 0.2, subjectContrast: 0.1 } },
		]);
		expect(after.main.elements[0].animations).toEqual({ "effects.grade.strength": { keys: [] } });
		expect(stagePlan({ tracks: before, operations: [background(), background()] })).toEqual(after);
	});

	test("previews without mutation, applies as one transaction, undoes exactly and redoes", () => {
		const { gateway, editor, state, command } = fakeEditor();
		const before = structuredClone(state.tracks);
		const base = gateway.currentRevision();
		const preview = gateway.propose({ plan: planFor({ baseRevisionId: base }), owner: "agent" });
		if (!preview.ok) throw new Error(JSON.stringify(preview));
		expect(state.tracks).toEqual(before);
		expect(command.canUndo()).toBe(false);
		expect(editor.timeline.getPreviewTracks()).toEqual(preview.after);
		expect(preview.changes[0]).toContain("blur 60%, dim 30%");
		expect(gateway.acceptProposal({ proposalId: preview.proposalId, actor: { kind: "agent", id: "test" } }).status).toBe("applied");
		expect(state.tracks).toEqual(preview.after);
		expect(gateway.journal()).toHaveLength(1);
		command.undo();
		expect(state.tracks).toEqual(before);
		expect(gateway.currentRevision()).toBe(base);
		command.redo();
		expect(state.tracks).toEqual(preview.after);
	});

	test("refuses absent, non-video and protected targets without touching the timeline", () => {
		const { gateway, state, command } = fakeEditor();
		const before = structuredClone(state.tracks);
		for (const target of [
			{ trackId: "main", elementId: "missing" },
			{ trackId: "text", elementId: "t" },
			{ trackId: "main", elementId: "c" },
		]) {
			expect(gateway.propose({ plan: planFor({ baseRevisionId: gateway.currentRevision(), operations: [background({ target })] }), owner: "agent" }).ok).toBe(false);
			expect(state.tracks).toEqual(before);
			expect(command.canUndo()).toBe(false);
		}
		expect(() => stagePlan({ tracks: before, operations: [background({ target: { trackId: "text", elementId: "t" } })] })).toThrow("requires a video");
	});
});
