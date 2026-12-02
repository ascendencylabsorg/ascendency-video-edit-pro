import { describe, expect, test } from "bun:test";
import { planHash, type EditPlan } from "@/editing/operations";
import { revisionOf } from "@/editing/revision";
import { LOOK_EFFECT_TYPE, findElement } from "@/editing/stage";
import { fakeEditor, protect, sampleTracks } from "./fixtures";

function warmerPlan({ base, key = "req_1" }: { base: string; key?: string }): EditPlan {
	return {
		schemaVersion: 1,
		id: `plan_${key}`,
		projectId: "project_1",
		baseRevisionId: base,
		idempotencyKey: key,
		purpose: "Make the selected clips warmer",
		operations: [
			{ kind: "apply_look", target: { trackId: "main", elementId: "a" }, look: { id: "warm_analogue", version: 1 }, parameters: { strength: 0.65 }, scope: "footage_only" },
			{ kind: "apply_look", target: { trackId: "main", elementId: "b" }, look: { id: "warm_analogue", version: 1 }, parameters: { strength: 0.65 }, scope: "footage_only" },
		],
		evidence: [{ kind: "explicit_selection", elementIds: ["a", "b"] }],
	};
}

const lookOf = ({ tracks, elementId }: { tracks: ReturnType<typeof sampleTracks>; elementId: string }) => {
	const element = findElement({ tracks, trackId: "main", elementId })?.element;
	return element && "effects" in element ? element.effects?.find((effect) => effect.type === LOOK_EFFECT_TYPE) : undefined;
};

describe("revisions", () => {
	test("are content-addressed: equal state, equal revision; any change, a new one", () => {
		const a = sampleTracks();
		const b = sampleTracks();
		expect(revisionOf({ tracks: a })).toBe(revisionOf({ tracks: b }));
		b.main.elements[0] = { ...b.main.elements[0], name: "Renamed" };
		expect(revisionOf({ tracks: a })).not.toBe(revisionOf({ tracks: b }));
	});

	test("ignore runtime-only audio buffers", () => {
		const tracks = sampleTracks();
		const withBuffer = { ...tracks, audio: [{ id: "au", name: "A", type: "audio" as const, muted: false, elements: [] }] };
		const withRuntime = JSON.parse(JSON.stringify(withBuffer));
		withRuntime.audio[0].buffer = { runtime: true };
		expect(revisionOf({ tracks: withBuffer })).toBe(revisionOf({ tracks: withRuntime }));
	});
});

describe("EditGateway.apply", () => {
	test("applies a whole plan as one undoable step, with redo restoring the same revision", () => {
		const { gateway, command, state } = fakeEditor();
		const base = gateway.currentRevision();
		const outcome = gateway.apply({ plan: warmerPlan({ base }), actor: { kind: "agent", id: "director" } });
		expect(outcome.status).toBe("applied");
		expect(lookOf({ tracks: state.tracks, elementId: "a" })?.params.look).toBe("warm_analogue@1");
		expect(lookOf({ tracks: state.tracks, elementId: "b" })?.params.strength).toBe(0.65);
		const applied = gateway.currentRevision();

		command.undo();
		expect(gateway.currentRevision()).toBe(base);
		expect(lookOf({ tracks: state.tracks, elementId: "a" })).toBeUndefined();
		command.redo();
		expect(gateway.currentRevision()).toBe(applied);
		expect(command.canUndo()).toBe(true);
	});

	test("leaves the protected title and ending untouched", () => {
		const { gateway, state } = fakeEditor();
		const before = sampleTracks();
		gateway.apply({ plan: warmerPlan({ base: gateway.currentRevision() }), actor: { kind: "agent", id: "director" } });
		expect(state.tracks.overlay).toEqual(before.overlay);
		expect(findElement({ tracks: state.tracks, trackId: "main", elementId: "c" })?.element).toEqual(before.main.elements[2]);
	});

	test("a repeated delivery has no second effect; a reused key with a different plan is refused", () => {
		const { gateway, command } = fakeEditor();
		const plan = warmerPlan({ base: gateway.currentRevision() });
		expect(gateway.apply({ plan, actor: { kind: "agent", id: "director" } }).status).toBe("applied");
		const afterFirst = gateway.currentRevision();
		const second = gateway.apply({ plan, actor: { kind: "agent", id: "director" } });
		expect(second.status).toBe("duplicate");
		expect(gateway.currentRevision()).toBe(afterFirst);
		command.undo();
		expect(command.canUndo()).toBe(false);

		const altered = { ...plan, purpose: "something else", operations: plan.operations.slice(0, 1) };
		expect(gateway.apply({ plan: altered, actor: { kind: "agent", id: "director" } }).status).toBe("conflict");
	});

	test("rejects a plan made against an older revision", () => {
		const { gateway } = fakeEditor();
		const plan = warmerPlan({ base: gateway.currentRevision() });
		gateway.apply({ plan: warmerPlan({ base: gateway.currentRevision(), key: "other" }), actor: { kind: "human", id: "chris" } });
		expect(gateway.apply({ plan, actor: { kind: "agent", id: "director" } }).status).toBe("stale");
	});

	test("a plan that fails part-way changes nothing", () => {
		const { gateway, command } = fakeEditor();
		const base = gateway.currentRevision();
		const plan = warmerPlan({ base });
		plan.operations.push({ kind: "apply_look", target: { trackId: "text", elementId: "t" }, look: { id: "warm_analogue", version: 1 }, parameters: {}, scope: "footage_only" });
		const outcome = gateway.apply({ plan, actor: { kind: "agent", id: "director" } });
		expect(outcome.status).toBe("invalid");
		expect(gateway.currentRevision()).toBe(base);
		expect(command.canUndo()).toBe(false);
	});

	test("protection is enforced on the outcome, whatever the plan claims", () => {
		const { gateway } = fakeEditor();
		const base = gateway.currentRevision();
		const lookOnEnding = warmerPlan({ base });
		lookOnEnding.operations = [{ kind: "apply_look", target: { trackId: "main", elementId: "c" }, look: { id: "warm_analogue", version: 1 }, parameters: {}, scope: "footage_only" }];
		const blocked = gateway.apply({ plan: lookOnEnding, actor: { kind: "agent", id: "director" } });
		expect(blocked.status).toBe("blocked");

		const retitle = warmerPlan({ base, key: "retitle" });
		retitle.operations = [{ kind: "set_params", target: { trackId: "text", elementId: "t" }, params: { content: "Consistency" } }];
		expect(gateway.apply({ plan: retitle, actor: { kind: "agent", id: "director" } }).status).toBe("blocked");
		expect(gateway.currentRevision()).toBe(base);
	});

	test("unknown looks, targets and parameters are rejected with reasons", () => {
		const { gateway } = fakeEditor();
		const base = gateway.currentRevision();
		const bad = warmerPlan({ base });
		bad.operations = [
			{ kind: "apply_look", target: { trackId: "main", elementId: "a" }, look: { id: "made_up", version: 1 }, parameters: {}, scope: "footage_only" },
			{ kind: "set_params", target: { trackId: "main", elementId: "zz" }, params: { opacity: 1 } },
			{ kind: "set_params", target: { trackId: "main", elementId: "b" }, params: { opacity: 7 } },
		];
		const outcome = gateway.apply({ plan: bad, actor: { kind: "agent", id: "director" } });
		expect(outcome.status).toBe("invalid");
		const codes = "issues" in outcome ? outcome.issues.map((issue) => issue.code).sort() : [];
		expect(codes).toEqual(["invalid_param", "unknown_look", "unknown_target"]);
	});

	test("malformed input is refused before anything else", () => {
		const { gateway } = fakeEditor();
		const outcome = gateway.apply({ plan: { schemaVersion: 1, operations: "everything" }, actor: { kind: "agent", id: "x" } });
		expect(outcome.status).toBe("invalid");
	});

	test("records the applied plan in the project journal for later reloads", () => {
		const { gateway, state } = fakeEditor();
		const plan = warmerPlan({ base: gateway.currentRevision() });
		gateway.apply({ plan, actor: { kind: "agent", id: "director" } });
		const entry = state.project.editing?.journal[0];
		expect(entry?.idempotencyKey).toBe("req_1");
		expect(entry?.planHash).toBe(planHash(plan));
		expect(entry?.summary[0]).toContain("Warm Analogue at 65%");
		expect(state.saves).toBeGreaterThan(0);
	});
});

describe("EditGateway.setProtection", () => {
	test("only a person can change protection, and it is undoable", () => {
		const { gateway, command, state } = fakeEditor();
		expect(() =>
			gateway.setProtection({ target: { trackId: "main", elementId: "c" }, protection: null, actor: { kind: "agent", id: "director" } }),
		).toThrow("Only a person");
		gateway.setProtection({ target: { trackId: "main", elementId: "a" }, protection: protect("opening"), actor: { kind: "human", id: "chris" } });
		expect(findElement({ tracks: state.tracks, trackId: "main", elementId: "a" })?.element.protection?.role).toBe("opening");
		command.undo();
		expect(findElement({ tracks: state.tracks, trackId: "main", elementId: "a" })?.element.protection).toBeUndefined();
	});
});
