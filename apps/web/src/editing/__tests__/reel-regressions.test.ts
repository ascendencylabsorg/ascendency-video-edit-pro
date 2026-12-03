import { describe, expect, test } from "bun:test";
import { resolveAnimationPathValueAtTime } from "@/animation";
import type { ScalarAnimationChannel } from "@/animation/types";
import type { EditOperation, EditPlan } from "@/editing/operations";
import { stagePlan } from "@/editing/stage";
import type { SceneTracks, VideoElement } from "@/timeline/types";
import { mediaTimeFromSeconds } from "@/wasm";
import { fakeEditor, protect, title, videoClip } from "./fixtures";

function tracksWith({ video }: { video: VideoElement }): SceneTracks {
	return {
		main: { id: "main", name: "Main", type: "video", muted: false, hidden: false, elements: [video] },
		overlay: [], audio: [],
	};
}

function punch(): EditOperation {
	return {
		kind: "punch_in", target: { trackId: "main", elementId: "video" },
		startSeconds: 4, durationSeconds: 2, scale: 1.25,
	};
}

function planFor({ base, operations }: { base: string; operations: EditOperation[] }): EditPlan {
	return {
		schemaVersion: 1, id: "regression", projectId: "project_1", baseRevisionId: base,
		idempotencyKey: "regression", purpose: "Verify scoped changes", operations, evidence: [],
	};
}

function scaleAt({ video, axis, seconds }: { video: VideoElement; axis: "X" | "Y"; seconds: number }): number {
	const propertyPath = `transform.scale${axis}`;
	const base = video.params[propertyPath];
	return resolveAnimationPathValueAtTime({
		animations: video.animations, propertyPath,
		localTime: mediaTimeFromSeconds({ seconds }), fallbackValue: typeof base === "number" ? base : 1,
	});
}

function ramp({ prefix }: { prefix: string }): ScalarAnimationChannel {
	return { keys: [
		{ id: `${prefix}-start`, time: mediaTimeFromSeconds({ seconds: 0 }), value: 1, segmentToNext: "linear", tangentMode: "broken" },
		{ id: `${prefix}-end`, time: mediaTimeFromSeconds({ seconds: 8 }), value: 1.8, segmentToNext: "linear", tangentMode: "broken" },
	] };
}

describe("T17 preservation regressions", () => {
	test("a punch preserves a static uniform scale before its span and returns to 1 afterwards", () => {
		const video: VideoElement = {
			...videoClip({ id: "video", start: 0, duration: 10 }),
			params: { "transform.scaleX": 1.4, "transform.scaleY": 1.4 },
		};
		const before = structuredClone(video);
		const result = stagePlan({ tracks: tracksWith({ video }), operations: [punch()] }).main.elements[0];
		if (result.type !== "video") throw new Error("Expected video");
		expect(video).toEqual(before);
		for (const axis of ["X", "Y"] as const) {
			for (const seconds of [0, 1, 3, 3.99]) expect(scaleAt({ video: result, axis, seconds })).toBeCloseTo(1.4, 8);
			expect(scaleAt({ video: result, axis, seconds: 5 })).toBe(1.25);
			expect(scaleAt({ video: result, axis, seconds: 7 })).toBe(1);
		}
	});

	test("a punch preserves the pre-span curve, including equal curves with distinct key IDs", () => {
		const video: VideoElement = {
			...videoClip({ id: "video", start: 0, duration: 10 }),
			animations: { "transform.scaleX": ramp({ prefix: "x" }), "transform.scaleY": ramp({ prefix: "y" }) },
		};
		const { gateway } = fakeEditor({ tracks: tracksWith({ video }) });
		const outcome = gateway.validate(planFor({ base: gateway.currentRevision(), operations: [punch()] }));
		if (!outcome.ok) throw new Error(JSON.stringify(outcome));
		const result = outcome.after.main.elements[0];
		if (result.type !== "video") throw new Error("Expected video");
		for (const axis of ["X", "Y"] as const) {
			for (const seconds of [0, 1, 2.5, 3.99]) {
				expect(scaleAt({ video: result, axis, seconds })).toBeCloseTo(scaleAt({ video, axis, seconds }), 6);
			}
			expect(scaleAt({ video: result, axis, seconds: 5 })).toBe(1.25);
			expect(scaleAt({ video: result, axis, seconds: 7 })).toBe(1);
		}
	});

	test("a punch preserves a pre-span Bezier curve with nondefault handles", () => {
		const curve: ScalarAnimationChannel = { keys: [
			{
				id: "curve-start", time: mediaTimeFromSeconds({ seconds: 0 }), value: 1,
				segmentToNext: "bezier", tangentMode: "broken",
				rightHandle: { dt: mediaTimeFromSeconds({ seconds: 2 }), dv: 0.6 },
			},
			{
				id: "curve-end", time: mediaTimeFromSeconds({ seconds: 8 }), value: 1.8,
				segmentToNext: "linear", tangentMode: "broken",
				leftHandle: { dt: mediaTimeFromSeconds({ seconds: -1 }), dv: -0.5 },
			},
		] };
		const video: VideoElement = {
			...videoClip({ id: "video", start: 0, duration: 10 }),
			animations: { "transform.scaleX": curve, "transform.scaleY": curve },
		};
		const result = stagePlan({ tracks: tracksWith({ video }), operations: [punch()] }).main.elements[0];
		if (result.type !== "video") throw new Error("Expected video");
		for (const axis of ["X", "Y"] as const) {
			for (const seconds of [1, 2.5, 3.99]) {
				expect(scaleAt({ video: result, axis, seconds })).toBeCloseTo(scaleAt({ video, axis, seconds }), 6);
			}
		}
	});

	test("cutting a text element preserves and rebases discrete colour keyframes", () => {
		const tracks = tracksWith({ video: videoClip({ id: "video", start: 0, duration: 10 }) });
		tracks.overlay = [{
			id: "text", name: "Captions", type: "text", hidden: false,
			elements: [{
				...title({ id: "caption", start: 0, duration: 10, content: "KEEP GOING" }),
				animations: { color: { keys: [
					{ id: "white", time: mediaTimeFromSeconds({ seconds: 1 }), value: "#ffffff" },
					{ id: "red", time: mediaTimeFromSeconds({ seconds: 3 }), value: "#ff0000" },
					{ id: "green", time: mediaTimeFromSeconds({ seconds: 7 }), value: "#00ff00" },
				] } },
			}],
		}];
		const result = stagePlan({ tracks, operations: [{ kind: "cut_range", startSeconds: 4, endSeconds: 6 }] });
		const [left, right] = result.overlay[0].elements;
		for (const { element, seconds, expected } of [
			{ element: left, seconds: 0, expected: "#ffffff" },
			{ element: left, seconds: 3.5, expected: "#ff0000" },
			{ element: right, seconds: 0, expected: "#ff0000" },
			{ element: right, seconds: 0.5, expected: "#ff0000" },
			{ element: right, seconds: 1, expected: "#00ff00" },
			{ element: right, seconds: 3, expected: "#00ff00" },
		]) {
			expect(resolveAnimationPathValueAtTime({
				animations: element.animations, propertyPath: "color",
				localTime: mediaTimeFromSeconds({ seconds }), fallbackValue: "#000000",
			})).toBe(expected);
		}
	});

	test("unequal base scale is refused without changing the timeline or history", () => {
		const video: VideoElement = {
			...videoClip({ id: "video", start: 0, duration: 10 }),
			params: { "transform.scaleX": 1.4, "transform.scaleY": 1.2 },
		};
		const { gateway, state, editor, command } = fakeEditor({ tracks: tracksWith({ video }) });
		const before = structuredClone(state.tracks);
		const outcome = gateway.propose({ plan: planFor({ base: gateway.currentRevision(), operations: [punch()] }), owner: "agent" });
		expect(outcome.ok).toBe(false);
		if (outcome.ok) throw new Error("Expected unsupported unequal scaling");
		expect(outcome.issues.some((issue) => issue.code === "unsupported_target")).toBe(true);
		expect(state.tracks).toEqual(before);
		expect(editor.timeline.hasProposal()).toBe(false);
		expect(command.canUndo()).toBe(false);
	});

	test("unequal scale curves are refused even when their base params match", () => {
		const x = ramp({ prefix: "x" });
		const video: VideoElement = {
			...videoClip({ id: "video", start: 0, duration: 10 }),
			params: { "transform.scaleX": 1, "transform.scaleY": 1 },
			animations: {
				"transform.scaleX": x,
				"transform.scaleY": { keys: x.keys.map((key) => ({ ...key, value: key.value + 0.1 })) },
			},
		};
		const { gateway, state, command } = fakeEditor({ tracks: tracksWith({ video }) });
		const before = structuredClone(state.tracks);
		const outcome = gateway.validate(planFor({ base: gateway.currentRevision(), operations: [punch()] }));
		expect(outcome.ok).toBe(false);
		if (outcome.ok) throw new Error("Expected unsupported unequal animation");
		expect(outcome.issues.some((issue) => issue.code === "unsupported_target")).toBe(true);
		expect(state.tracks).toEqual(before);
		expect(command.canUndo()).toBe(false);
	});

	test("an earlier operation cannot unlink scale and bypass punch validation in the same plan", () => {
		const video = videoClip({ id: "video", start: 0, duration: 10 });
		const { gateway, state, editor, command } = fakeEditor({ tracks: tracksWith({ video }) });
		const before = structuredClone(state.tracks);
		const outcome = gateway.propose({
			plan: planFor({
				base: gateway.currentRevision(),
				operations: [
					{ kind: "set_params", target: { trackId: "main", elementId: "video" }, params: { "transform.scaleX": 1.4 } },
					punch(),
				],
			}),
			owner: "agent",
		});
		expect(outcome.ok).toBe(false);
		if (outcome.ok) throw new Error("Expected staging to reject scale changed earlier in the plan");
		expect(outcome.status).toBe("invalid");
		expect(outcome.issues.some((issue) => issue.code === "unsupported_target" && issue.operationIndex === 1)).toBe(true);
		expect(state.tracks).toEqual(before);
		expect(editor.timeline.hasProposal()).toBe(false);
		expect(command.canUndo()).toBe(false);
	});

	test("a cut cannot split a media-only protected element and strand protected fragments in undo", () => {
		const video: VideoElement = {
			...videoClip({ id: "video", start: 0, duration: 10 }),
			protection: {
				...protect(undefined),
				locks: { media: true, timing: false, words: false, visual: false, audio: false },
			},
		};
		const { gateway, state, editor, command } = fakeEditor({ tracks: tracksWith({ video }) });
		const before = structuredClone(state.tracks);
		const outcome = gateway.propose({
			plan: planFor({ base: gateway.currentRevision(), operations: [{ kind: "cut_range", startSeconds: 4, endSeconds: 6 }] }),
			owner: "agent",
		});
		expect(outcome.ok).toBe(false);
		if (outcome.ok) throw new Error("Expected protected cut to be blocked");
		expect(outcome.status).toBe("blocked");
		expect(state.tracks).toEqual(before);
		expect(editor.timeline.hasProposal()).toBe(false);
		expect(command.canUndo()).toBe(false);
	});

	test("ripple cannot move an element protected only by a role", () => {
		const protectedEnding: VideoElement = {
			...videoClip({ id: "video", start: 5, duration: 5 }),
			protection: {
				...protect("ending"),
				locks: { media: false, timing: false, words: false, visual: false, audio: false },
			},
		};
		const tracks = tracksWith({ video: protectedEnding });
		tracks.main.elements.unshift(videoClip({ id: "opening", start: 0, duration: 5 }));
		const { gateway, state, command } = fakeEditor({ tracks });
		const before = structuredClone(state.tracks);
		const outcome = gateway.validate(planFor({
			base: gateway.currentRevision(), operations: [{ kind: "cut_range", startSeconds: 1, endSeconds: 2 }],
		}));
		expect(outcome.ok).toBe(false);
		if (outcome.ok) throw new Error("Expected protected role's timing to be preserved");
		expect(outcome.status).toBe("blocked");
		expect(state.tracks).toEqual(before);
		expect(command.canUndo()).toBe(false);
	});

	test("a protection record with no locks or role cannot be split into fragments that undo cannot remove", () => {
		const video: VideoElement = {
			...videoClip({ id: "video", start: 0, duration: 10 }),
			protection: {
				...protect(undefined),
				locks: { media: false, timing: false, words: false, visual: false, audio: false },
			},
		};
		const { gateway, state, editor, command } = fakeEditor({ tracks: tracksWith({ video }) });
		const before = structuredClone(state.tracks);
		const outcome = gateway.propose({
			plan: planFor({ base: gateway.currentRevision(), operations: [{ kind: "cut_range", startSeconds: 4, endSeconds: 6 }] }),
			owner: "agent",
		});
		expect(outcome.ok).toBe(false);
		if (outcome.ok) throw new Error("Expected cut to preserve all protection metadata");
		expect(outcome.status).toBe("blocked");
		expect(state.tracks).toEqual(before);
		expect(editor.timeline.hasProposal()).toBe(false);
		expect(command.canUndo()).toBe(false);
	});
});

describe("hard framing cut (rampSeconds 0)", () => {
	test("the scale steps to the medium framing on the first frame of the span and back on the first frame after it", () => {
		const video = videoClip({ id: "video", start: 0, duration: 10 });
		const operation: EditOperation = {
			kind: "punch_in", target: { trackId: "main", elementId: "video" }, startSeconds: 4, durationSeconds: 2, scale: 1.125, rampSeconds: 0,
		};
		const result = stagePlan({ tracks: tracksWith({ video }), operations: [operation] }).main.elements[0];
		if (result.type !== "video") throw new Error("Expected video");
		for (const axis of ["X", "Y"] as const) {
			expect(scaleAt({ video: result, axis, seconds: 3.99 })).toBe(1);
			expect(scaleAt({ video: result, axis, seconds: 4 })).toBe(1.125);
			expect(scaleAt({ video: result, axis, seconds: 4.04 })).toBe(1.125);
			expect(scaleAt({ video: result, axis, seconds: 5.99 })).toBe(1.125);
			expect(scaleAt({ video: result, axis, seconds: 6 })).toBe(1);
		}
	});
});
