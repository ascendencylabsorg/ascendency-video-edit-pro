import { describe, expect, test } from "bun:test";
import { getChannel, resolveAnimationPathValueAtTime } from "@/animation";
import type { ScalarAnimationChannel } from "@/animation/types";
import { editOperationSchema, editPlanSchema, type EditOperation, type EditPlan } from "@/editing/operations";
import { revisionOf } from "@/editing/revision";
import { allTracks, stagePlan } from "@/editing/stage";
import type { SceneTracks, TimelineElement } from "@/timeline/types";
import { mediaTimeFromSeconds, mediaTimeToSeconds } from "@/wasm";
import { fakeEditor, protect, title, videoClip } from "./fixtures";

function reelTracks(): SceneTracks {
	return {
		main: {
			id: "main", name: "Main", type: "video", muted: false, hidden: false,
			elements: [
				videoClip({ id: "video", start: 0, duration: 10 }),
				videoClip({ id: "tail", start: 10, duration: 2 }),
			],
		},
		overlay: [{
			id: "text", name: "Captions", type: "text", hidden: false,
			elements: [
				title({ id: "caption", start: 1, duration: 8, content: "KEEP MOVING" }),
				title({ id: "later", start: 10, duration: 1, content: "FINISH STRONG" }),
			],
		}],
		audio: [{
			id: "audio", name: "Voice", type: "audio", muted: false,
			elements: [{
				id: "voice", name: "Voice", type: "audio", sourceType: "upload", mediaId: "voice-media",
				startTime: mediaTimeFromSeconds({ seconds: 2 }),
				duration: mediaTimeFromSeconds({ seconds: 9 }),
				trimStart: mediaTimeFromSeconds({ seconds: 0 }),
				trimEnd: mediaTimeFromSeconds({ seconds: 0 }),
				params: { volume: 0 },
			}],
		}],
	};
}

function timing({ elements }: { elements: TimelineElement[] }) {
	return elements.map((element) => ({
		start: mediaTimeToSeconds({ time: element.startTime }),
		duration: mediaTimeToSeconds({ time: element.duration }),
		trimStart: mediaTimeToSeconds({ time: element.trimStart }),
		trimEnd: mediaTimeToSeconds({ time: element.trimEnd }),
	}));
}

function planFor({ base, operations, key = "reel" }: { base: string; operations: EditOperation[]; key?: string }): EditPlan {
	return {
		schemaVersion: 1, id: key, projectId: "project_1", baseRevisionId: base,
		idempotencyKey: key, purpose: "Tighten and caption the reel", operations, evidence: [],
	};
}

function punch({ startSeconds = 2, durationSeconds = 2, scale = 1.25, returnToOriginal = true } = {}): EditOperation {
	return {
		kind: "punch_in", target: { trackId: "main", elementId: "video" },
		startSeconds, durationSeconds, scale, returnToOriginal,
	};
}

function valueAt({ element, propertyPath, seconds }: { element: TimelineElement; propertyPath: string; seconds: number }): number {
	return resolveAnimationPathValueAtTime({
		animations: element.animations, propertyPath,
		localTime: mediaTimeFromSeconds({ seconds }), fallbackValue: 1,
	});
}

describe("cut_range across real timeline elements", () => {
	test("splits footage, text and audio, removes the middle and ripples every track without mutating its input", () => {
		const before = reelTracks();
		const snapshot = structuredClone(before);
		const after = stagePlan({ tracks: before, operations: [{ kind: "cut_range", startSeconds: 3, endSeconds: 5 }] });
		expect(before).toEqual(snapshot);
		expect(timing({ elements: after.main.elements })).toEqual([
			{ start: 0, duration: 3, trimStart: 0, trimEnd: 7 },
			{ start: 3, duration: 5, trimStart: 5, trimEnd: 0 },
			{ start: 8, duration: 2, trimStart: 0, trimEnd: 0 },
		]);
		expect(after.overlay[0].elements.map((element) => [element.startTime, element.duration])).toEqual([
			[mediaTimeFromSeconds({ seconds: 1 }), mediaTimeFromSeconds({ seconds: 2 })],
			[mediaTimeFromSeconds({ seconds: 3 }), mediaTimeFromSeconds({ seconds: 4 })],
			[mediaTimeFromSeconds({ seconds: 8 }), mediaTimeFromSeconds({ seconds: 1 })],
		]);
		expect(timing({ elements: after.audio[0].elements })).toEqual([
			{ start: 2, duration: 1, trimStart: 0, trimEnd: 8 },
			{ start: 3, duration: 6, trimStart: 3, trimEnd: 0 },
		]);
		const ids = allTracks(after).flatMap((track) => track.elements.map((element) => element.id));
		expect(new Set(ids).size).toBe(ids.length);
	});

	test("multiple cuts use original coordinates regardless of order", () => {
		const before = reelTracks();
		const operations: EditOperation[] = [
			{ kind: "cut_range", startSeconds: 2, endSeconds: 3 },
			{ kind: "cut_range", startSeconds: 7, endSeconds: 9 },
		];
		const after = stagePlan({ tracks: before, operations });
		expect(stagePlan({ tracks: before, operations: [...operations].reverse() })).toEqual(after);
		expect(timing({ elements: after.main.elements })).toEqual([
			{ start: 0, duration: 2, trimStart: 0, trimEnd: 8 },
			{ start: 2, duration: 4, trimStart: 3, trimEnd: 3 },
			{ start: 6, duration: 1, trimStart: 9, trimEnd: 0 },
			{ start: 7, duration: 2, trimStart: 0, trimEnd: 0 },
		]);
	});

	test("overlapping and duplicate cuts remove their union once", () => {
		const tracks = reelTracks();
		const union = stagePlan({ tracks, operations: [{ kind: "cut_range", startSeconds: 2, endSeconds: 6 }] });
		const overlapping = stagePlan({ tracks, operations: [
			{ kind: "cut_range", startSeconds: 2, endSeconds: 4 },
			{ kind: "cut_range", startSeconds: 3, endSeconds: 6 },
			{ kind: "cut_range", startSeconds: 2, endSeconds: 4 },
		] });
		expect(overlapping).toEqual(union);
	});

	test("removes fully covered elements and keeps exact cut boundaries", () => {
		const tracks = reelTracks();
		const after = stagePlan({ tracks, operations: [{ kind: "cut_range", startSeconds: 0, endSeconds: 10 }] });
		expect(after.main.elements).toHaveLength(1);
		expect(after.main.elements[0].id).toBe("tail");
		expect(after.main.elements[0].startTime).toBe(mediaTimeFromSeconds({ seconds: 0 }));
		expect(after.overlay[0].elements).toHaveLength(1);
		expect(after.overlay[0].elements[0].id).toBe("later");
	});

	test("source trims account for a clip's retime rate and existing trims", () => {
		const original = reelTracks();
		const tracks: SceneTracks = {
			...original,
			main: { ...original.main, elements: [{
				...videoClip({ id: "video", start: 0, duration: 10 }),
				retime: { rate: 2 }, trimStart: mediaTimeFromSeconds({ seconds: 3 }),
				trimEnd: mediaTimeFromSeconds({ seconds: 4 }),
				sourceDuration: mediaTimeFromSeconds({ seconds: 27 }),
			}] },
		};
		const after = stagePlan({ tracks, operations: [{ kind: "cut_range", startSeconds: 2, endSeconds: 4 }] });
		expect(timing({ elements: after.main.elements })).toEqual([
			{ start: 0, duration: 2, trimStart: 3, trimEnd: 20 },
			{ start: 2, duration: 6, trimStart: 11, trimEnd: 4 },
		]);
	});

	test("splits and rebases real animation curves and stages deterministically for acceptance", () => {
		const tracks = reelTracks();
		tracks.main.elements[0] = {
			...tracks.main.elements[0],
			animations: { opacity: { keys: [
				{ id: "fade-start", time: mediaTimeFromSeconds({ seconds: 0 }), value: 0, segmentToNext: "linear", tangentMode: "auto" },
				{ id: "fade-end", time: mediaTimeFromSeconds({ seconds: 10 }), value: 1, segmentToNext: "linear", tangentMode: "auto" },
			] } },
		};
		const operations: EditOperation[] = [{ kind: "cut_range", startSeconds: 3, endSeconds: 5 }];
		const after = stagePlan({ tracks, operations });
		expect(stagePlan({ tracks, operations })).toEqual(after);
		expect(valueAt({ element: after.main.elements[0], propertyPath: "opacity", seconds: 2 })).toBeCloseTo(0.2);
		expect(valueAt({ element: after.main.elements[1], propertyPath: "opacity", seconds: 0 })).toBeCloseTo(0.5);
		expect(valueAt({ element: after.main.elements[1], propertyPath: "opacity", seconds: 2 })).toBeCloseTo(0.7);
	});

	test("protection rejects a cut or ripple that would alter protected material and publishes nothing", () => {
		const tracks = reelTracks();
		tracks.main.elements[1] = { ...tracks.main.elements[1], protection: protect("ending") };
		const { gateway, state, editor, command } = fakeEditor({ tracks });
		const snapshot = structuredClone(state.tracks);
		for (const operation of [
			{ kind: "cut_range", startSeconds: 10, endSeconds: 11 },
			{ kind: "cut_range", startSeconds: 2, endSeconds: 3 },
		]) {
			const outcome = gateway.propose({
				plan: { ...planFor({ base: gateway.currentRevision(), operations: [] }), operations: [operation] },
				owner: "agent",
			});
			expect(outcome.ok).toBe(false);
			if (outcome.ok) throw new Error("Expected protected cut to be refused");
			expect(outcome.status).toBe("blocked");
			expect(outcome.issues.some((issue) => issue.code === "protection_violation" || issue.code === "role_violation")).toBe(true);
			expect(state.tracks).toEqual(snapshot);
			expect(editor.timeline.hasProposal()).toBe(false);
			expect(command.canUndo()).toBe(false);
		}
	});

	test("rejects reversed, empty, negative, nonfinite, out-of-timeline and non-strict ranges", () => {
		const { gateway } = fakeEditor({ tracks: reelTracks() });
		for (const operation of [
			{ kind: "cut_range", startSeconds: 5, endSeconds: 2 },
			{ kind: "cut_range", startSeconds: 2, endSeconds: 2 },
			{ kind: "cut_range", startSeconds: -1, endSeconds: 2 },
			{ kind: "cut_range", startSeconds: 0, endSeconds: Infinity },
			{ kind: "cut_range", startSeconds: 11, endSeconds: 20 },
			{ kind: "cut_range", startSeconds: 0, endSeconds: 1, surprise: true },
		]) {
			expect(gateway.validate({ ...planFor({ base: gateway.currentRevision(), operations: [] }), operations: [operation] }).ok).toBe(false);
		}
	});
});

describe("punch_in", () => {
	test("uses equal X/Y keyframes, local clip time, and returns to 1 after the span", () => {
		const tracks = reelTracks();
		tracks.main.elements = [videoClip({ id: "video", start: 5, duration: 10 })];
		const after = stagePlan({ tracks, operations: [punch({ startSeconds: 7 })] });
		const element = after.main.elements[0];
		const x = getChannel({ animations: element.animations, propertyPath: "transform.scaleX" });
		const y = getChannel({ animations: element.animations, propertyPath: "transform.scaleY" });
		expect(x).toBeDefined();
		expect(x?.keys.map(({ time, value }) => ({ time, value }))).toEqual(y?.keys.map(({ time, value }) => ({ time, value })));
		expect(valueAt({ element, propertyPath: "transform.scaleX", seconds: 1 })).toBe(1);
		expect(valueAt({ element, propertyPath: "transform.scaleX", seconds: 3 })).toBe(1.25);
		expect(valueAt({ element, propertyPath: "transform.scaleY", seconds: 5 })).toBe(1);
	});

	test("hold mode keeps the selected linked scale after the span", () => {
		const after = stagePlan({ tracks: reelTracks(), operations: [punch({ returnToOriginal: false })] });
		for (const propertyPath of ["transform.scaleX", "transform.scaleY"]) {
			expect(valueAt({ element: after.main.elements[0], propertyPath, seconds: 8 })).toBe(1.25);
		}
	});

	test("two nonoverlapping punches preserve both events", () => {
		const after = stagePlan({ tracks: reelTracks(), operations: [punch(), punch({ startSeconds: 6, scale: 1.5 })] });
		const element = after.main.elements[0];
		for (const propertyPath of ["transform.scaleX", "transform.scaleY"]) {
			expect(valueAt({ element, propertyPath, seconds: 3 })).toBe(1.25);
			expect(valueAt({ element, propertyPath, seconds: 5 })).toBe(1);
			expect(valueAt({ element, propertyPath, seconds: 7 })).toBe(1.5);
			expect(valueAt({ element, propertyPath, seconds: 9 })).toBe(1);
		}
	});

	test("three punches in descending or ascending time order retain the same linked curves", () => {
		const tracks = reelTracks();
		const operations = [punch({ startSeconds: 1 }), punch({ startSeconds: 4, scale: 1.4 }), punch({ startSeconds: 7, scale: 1.6 })];
		const forward = stagePlan({ tracks, operations });
		const reverse = stagePlan({ tracks, operations: [...operations].reverse() });
		for (const propertyPath of ["transform.scaleX", "transform.scaleY"]) {
			// Boundary key identities differ by edit order; the rendered curves must agree.
			for (let tick = 0; tick < 1000; tick++) {
				const seconds = tick / 100;
				expect(valueAt({ element: forward.main.elements[0], propertyPath, seconds }))
					.toBeCloseTo(valueAt({ element: reverse.main.elements[0], propertyPath, seconds }), 8);
			}
			for (const [seconds, scale] of [[2, 1.25], [5, 1.4], [8, 1.6], [9.5, 1]]) {
				expect(valueAt({ element: forward.main.elements[0], propertyPath, seconds })).toBe(scale);
			}
		}
	});

	test("a cut through the zoom preserves linked scale on both surviving fragments", () => {
		const operations: EditOperation[] = [
			punch({ startSeconds: 2, durationSeconds: 4, scale: 1.4 }),
			{ kind: "cut_range", startSeconds: 3, endSeconds: 4 },
		];
		const after = stagePlan({ tracks: reelTracks(), operations });
		for (const element of after.main.elements.slice(0, 2)) {
			const x = getChannel({ animations: element.animations, propertyPath: "transform.scaleX" });
			const y = getChannel({ animations: element.animations, propertyPath: "transform.scaleY" });
			expect(x?.keys.map(({ time, value }) => ({ time, value }))).toEqual(y?.keys.map(({ time, value }) => ({ time, value })));
		}
		for (const propertyPath of ["transform.scaleX", "transform.scaleY"]) {
			expect(valueAt({ element: after.main.elements[0], propertyPath, seconds: 2.5 })).toBe(1.4);
			expect(valueAt({ element: after.main.elements[1], propertyPath, seconds: 0.5 })).toBe(1.4);
			expect(valueAt({ element: after.main.elements[1], propertyPath, seconds: 3 })).toBe(1);
		}
	});

	test("enforces scale and time bounds, video-only targets and strict keys", () => {
		const { gateway } = fakeEditor({ tracks: reelTracks() });
		for (const operation of [
			punch({ scale: 1.049 }), punch({ scale: 1.601 }), punch({ scale: NaN }),
			punch({ startSeconds: -1 }), punch({ durationSeconds: 0 }), punch({ startSeconds: 9, durationSeconds: 2 }),
			{ ...punch(), target: { trackId: "text", elementId: "caption" } },
			{ ...punch(), scaleY: 1.5 },
		]) {
			expect(gateway.validate(planFor({ base: gateway.currentRevision(), operations: [operation] })).ok).toBe(false);
		}
		for (const scale of [1.05, 1.6]) expect(editOperationSchema.safeParse(punch({ scale })).success).toBe(true);
	});
});

describe("mixed reel proposal through the real managers", () => {
	test("previews cuts, 30 captions and two punch-ins, accepts once, undoes exactly and redoes the same result", () => {
		const tracks = reelTracks();
		tracks.main.elements = [videoClip({ id: "video", start: 0, duration: 70 })];
		tracks.overlay = [];
		tracks.audio = [];
		const { gateway, command, state, editor } = fakeEditor({ tracks });
		state.project = { ...state.project, settings: { ...state.project.settings, canvasSize: { width: 1080, height: 1920 } } };
		const before = structuredClone(state.tracks);
		const base = gateway.currentRevision();
		const captions: EditOperation[] = Array.from({ length: 30 }, (_, index) => ({
			kind: "insert_text", startSeconds: index * 2, durationSeconds: 1.5,
			content: `CAPTION ${index + 1}`, style: { preset: "captions_bold" }, animation: "pop",
		}));
		const plan = planFor({ base, operations: [
			{ kind: "cut_range", startSeconds: 61, endSeconds: 62 },
			...captions, punch({ startSeconds: 3 }), punch({ startSeconds: 45 }),
			{ kind: "cut_range", startSeconds: 65, endSeconds: 66 },
		] });
		const preview = gateway.propose({ plan, owner: "agent" });
		if (!preview.ok) throw new Error(JSON.stringify(preview));
		expect(state.tracks).toEqual(before);
		expect(command.canUndo()).toBe(false);
		expect(editor.timeline.hasProposal()).toBe(true);
		expect(editor.timeline.getPreviewTracks()).toEqual(preview.after);
		expect(preview.after.overlay.filter((track) => track.type === "text")).toHaveLength(1);
		expect(preview.after.overlay[0].elements).toHaveLength(30);
		expect(preview.changes).toHaveLength(34);
		expect(preview.changes.some((line) => line.includes("Cut 61.00"))).toBe(true);
		expect(preview.changes.some((line) => line.includes("CAPTION 1"))).toBe(true);
		expect(preview.changes.some((line) => line.includes("Punch-in"))).toBe(true);
		expect(gateway.acceptProposal({ proposalId: preview.proposalId, actor: { kind: "agent", id: "test-agent" } }).status).toBe("applied");
		expect(editor.timeline.hasProposal()).toBe(false);
		expect(state.tracks).toEqual(preview.after);
		expect(gateway.journal()).toHaveLength(1);
		const appliedRevision = gateway.currentRevision();
		command.undo();
		expect(state.tracks).toEqual(before);
		expect(gateway.currentRevision()).toBe(base);
		expect(command.canUndo()).toBe(false);
		command.redo();
		expect(gateway.currentRevision()).toBe(appliedRevision);
	});

	test("discard leaves the timeline and undo history unchanged", () => {
		const { gateway, editor, state, command } = fakeEditor({ tracks: reelTracks() });
		const before = revisionOf({ tracks: state.tracks });
		const preview = gateway.propose({
			plan: planFor({ base: before, operations: [{ kind: "cut_range", startSeconds: 3, endSeconds: 5 }] }), owner: "agent",
		});
		if (!preview.ok) throw new Error(JSON.stringify(preview));
		gateway.discardProposal({ proposalId: preview.proposalId });
		expect(editor.timeline.hasProposal()).toBe(false);
		expect(revisionOf({ tracks: state.tracks })).toBe(before);
		expect(command.canUndo()).toBe(false);
	});

	test("new captions and punch-ins use original times and ripple with the cut", () => {
		const tracks = reelTracks();
		const operations: EditOperation[] = [
			{ kind: "cut_range", startSeconds: 2, endSeconds: 4 },
			{ kind: "insert_text", startSeconds: 6, durationSeconds: 1, content: "KEEP GOING", style: { preset: "captions_bold" } },
			punch({ startSeconds: 6 }),
		];
		const { gateway, state } = fakeEditor({ tracks });
		state.project = { ...state.project, settings: { ...state.project.settings, canvasSize: { width: 1080, height: 1920 } } };
		const outcome = gateway.validate(planFor({ base: gateway.currentRevision(), operations }));
		if (!outcome.ok) throw new Error(JSON.stringify(outcome));
		const caption = outcome.after.overlay.flatMap<TimelineElement>((track) => track.elements).find((element) => element.params.content === "KEEP GOING");
		expect(caption?.startTime).toBe(mediaTimeFromSeconds({ seconds: 4 }));
		const right = outcome.after.main.elements[1];
		expect(right.startTime).toBe(mediaTimeFromSeconds({ seconds: 2 }));
		expect(valueAt({ element: right, propertyPath: "transform.scaleX", seconds: 3 })).toBe(1.25);
	});

	test("allows 400 bounded operations and rejects 401", () => {
		const operation: EditOperation = { kind: "cut_range", startSeconds: 1, endSeconds: 2 };
		const plan = planFor({ base: "rev_0000000000000000", operations: Array.from({ length: 400 }, () => operation) });
		expect(editPlanSchema.safeParse(plan).success).toBe(true);
		expect(editPlanSchema.safeParse({ ...plan, operations: [...plan.operations, operation] }).success).toBe(false);
	});

	test("rejects a plan whose aggregate payload exceeds the byte limit", () => {
		const operation: EditOperation = {
			kind: "set_params", target: { trackId: "text", elementId: "caption" },
			params: Object.fromEntries(Array.from({ length: 50 }, (_, index) => [`field${index}`, "x".repeat(5000)])),
		};
		const plan = planFor({ base: "rev_0000000000000000", operations: Array.from({ length: 5 }, () => operation) });
		expect(editPlanSchema.safeParse(plan).success).toBe(false);
	});
});

const extrapolationCases: { name: string; channel: ScalarAnimationChannel }[] = [
	{
		name: "a held single-key channel",
		channel: { keys: [{ id: "only", time: mediaTimeFromSeconds({ seconds: 2 }), value: 0.4, segmentToNext: "step", tangentMode: "broken" }] },
	},
	{
		name: "linear extrapolation even when the last key has a step segment",
		channel: {
			extrapolation: { before: "linear", after: "linear" },
			keys: [
				{ id: "one", time: mediaTimeFromSeconds({ seconds: 1 }), value: 0.2, segmentToNext: "linear", tangentMode: "broken" },
				{ id: "two", time: mediaTimeFromSeconds({ seconds: 2 }), value: 0.4, segmentToNext: "step", tangentMode: "broken" },
			],
		},
	},
	{
		name: "held extrapolation ignores the last key's unused bezier handle",
		channel: {
			extrapolation: { before: "hold", after: "hold" },
			keys: [
				{ id: "one", time: mediaTimeFromSeconds({ seconds: 1 }), value: 0.2, segmentToNext: "linear", tangentMode: "broken" },
				{
					id: "two", time: mediaTimeFromSeconds({ seconds: 2 }), value: 0.4, segmentToNext: "bezier", tangentMode: "broken",
					rightHandle: { dt: mediaTimeFromSeconds({ seconds: 1 }), dv: 0.5 },
				},
			],
		},
	},
];

describe("cut_range preserves extrapolated animation", () => {
	for (const { name, channel } of extrapolationCases) {
		test(name, () => {
			const tracks = reelTracks();
			const original = { ...tracks.main.elements[0], animations: { opacity: channel } };
			tracks.main.elements[0] = original;
			const after = stagePlan({ tracks, operations: [{ kind: "cut_range", startSeconds: 4, endSeconds: 6 }] });
			for (const seconds of [0, 0.5, 1, 2, 3, 3.5]) {
				expect(valueAt({ element: after.main.elements[0], propertyPath: "opacity", seconds }))
					.toBeCloseTo(valueAt({ element: original, propertyPath: "opacity", seconds }), 5);
			}
			for (const seconds of [0, 1, 2, 3]) {
				expect(valueAt({ element: after.main.elements[1], propertyPath: "opacity", seconds }))
					.toBeCloseTo(valueAt({ element: original, propertyPath: "opacity", seconds: seconds + 6 }), 5);
			}
		});
	}
});
