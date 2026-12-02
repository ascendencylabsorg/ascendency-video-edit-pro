import { describe, expect, test } from "bun:test";
import { resolveAnimationPathValueAtTime } from "@/animation";
import type { ScalarAnimationChannel } from "@/animation/types";
import { describeOperation } from "@/editing/gateway";
import { editOperationSchema, type EditOperation, type EditPlan } from "@/editing/operations";
import { allTracks, stagePlan } from "@/editing/stage";
import type { SceneTracks, TimelineElement } from "@/timeline/types";
import { mediaTimeFromSeconds, mediaTimeToSeconds } from "@/wasm";
import { fakeEditor, protect, title, videoClip } from "./fixtures";

function tracksForMove(): SceneTracks {
	return {
		main: {
			id: "main", name: "Main", type: "video", muted: false, hidden: false,
			elements: [
				videoClip({ id: "a", start: 0, duration: 4 }),
				videoClip({ id: "b", start: 4, duration: 4 }),
				videoClip({ id: "c", start: 8, duration: 4 }),
			],
		},
		overlay: [{
			id: "text", name: "Captions", type: "text", hidden: false,
			elements: [title({ id: "caption", start: 5, duration: 2, content: "STRONGEST LINE" })],
		}],
		audio: [{
			id: "audio", name: "Voice", type: "audio", muted: false,
			elements: [{
				id: "voice", name: "Voice", type: "audio", sourceType: "upload", mediaId: "voice-media",
				startTime: mediaTimeFromSeconds({ seconds: 4 }),
				duration: mediaTimeFromSeconds({ seconds: 4 }),
				trimStart: mediaTimeFromSeconds({ seconds: 0 }),
				trimEnd: mediaTimeFromSeconds({ seconds: 0 }),
				params: { volume: 0 },
			}],
		}],
	};
}

function move({ start = 4, end = 8, to = 0 } = {}): EditOperation {
	return { kind: "move_range", startSeconds: start, endSeconds: end, toSeconds: to };
}

function planFor({ base, operations }: { base: string; operations: EditOperation[] }): EditPlan {
	return {
		schemaVersion: 1, id: "move", projectId: "project_1", baseRevisionId: base,
		idempotencyKey: "move", purpose: "Open cold on the strongest line", operations, evidence: [],
	};
}

function ordered({ elements }: { elements: TimelineElement[] }): TimelineElement[] {
	return [...elements].sort((left, right) => left.startTime - right.startTime);
}

function timing({ elements }: { elements: TimelineElement[] }) {
	return ordered({ elements }).map((element) => ({
		start: mediaTimeToSeconds({ time: element.startTime }),
		duration: mediaTimeToSeconds({ time: element.duration }),
		trimStart: mediaTimeToSeconds({ time: element.trimStart }),
		trimEnd: mediaTimeToSeconds({ time: element.trimEnd }),
	}));
}

function valueAt({ element, seconds, propertyPath = "opacity" }: {
	element: TimelineElement; seconds: number; propertyPath?: string;
}): number {
	return resolveAnimationPathValueAtTime({
		animations: element.animations, propertyPath,
		localTime: mediaTimeFromSeconds({ seconds }), fallbackValue: 1,
	});
}

describe("move_range in original timeline coordinates", () => {
	test("a cold open moves video, captions and audio together without changing duration or input", () => {
		const before = tracksForMove();
		const snapshot = structuredClone(before);
		const after = stagePlan({ tracks: before, operations: [move()] });
		expect(before).toEqual(snapshot);
		expect(ordered({ elements: after.main.elements }).map((element) => element.id)).toEqual(["b", "a", "c"]);
		expect(timing({ elements: after.main.elements }).map(({ start, duration }) => [start, duration])).toEqual([[0, 4], [4, 4], [8, 4]]);
		expect(after.overlay[0].elements[0].startTime).toBe(mediaTimeFromSeconds({ seconds: 1 }));
		expect(after.overlay[0].elements[0].params.content).toBe("STRONGEST LINE");
		expect(after.audio[0].elements[0].startTime).toBe(mediaTimeFromSeconds({ seconds: 0 }));
		expect(after.audio[0].elements[0].duration).toBe(mediaTimeFromSeconds({ seconds: 4 }));
		expect(Math.max(...allTracks(after).flatMap((track) => track.elements.map((element) => element.startTime + element.duration))))
			.toBe(mediaTimeFromSeconds({ seconds: 12 }));
	});

	test("moving earlier into the middle splits source and destination boundaries", () => {
		const tracks = tracksForMove();
		tracks.main.elements = [videoClip({ id: "video", start: 0, duration: 12 })];
		const after = stagePlan({ tracks, operations: [move({ start: 6, end: 10, to: 2 })] });
		expect(timing({ elements: after.main.elements })).toEqual([
			{ start: 0, duration: 2, trimStart: 0, trimEnd: 10 },
			{ start: 2, duration: 4, trimStart: 6, trimEnd: 2 },
			{ start: 6, duration: 4, trimStart: 2, trimEnd: 6 },
			{ start: 10, duration: 2, trimStart: 10, trimEnd: 0 },
		]);
		expect(timing({ elements: after.overlay[0].elements })).toEqual([
			{ start: 2, duration: 1, trimStart: 1, trimEnd: 0 },
			{ start: 9, duration: 1, trimStart: 0, trimEnd: 1 },
		]);
		expect(timing({ elements: after.audio[0].elements })).toEqual([
			{ start: 2, duration: 2, trimStart: 2, trimEnd: 0 },
			{ start: 8, duration: 2, trimStart: 0, trimEnd: 2 },
		]);
	});

	test("gaps move with their original span without collapsing spacing or the occupied tail", () => {
		const tracks = tracksForMove();
		tracks.main.elements = [
			videoClip({ id: "first", start: 0, duration: 2 }),
			videoClip({ id: "middle", start: 4, duration: 2 }),
			videoClip({ id: "tail", start: 10, duration: 2 }),
		];
		tracks.overlay = [];
		tracks.audio = [];
		const after = stagePlan({ tracks, operations: [move({ start: 4, end: 8, to: 0 })] });
		expect(ordered({ elements: after.main.elements }).map((element) => [
			element.id, mediaTimeToSeconds({ time: element.startTime }), mediaTimeToSeconds({ time: element.duration }),
		])).toEqual([["middle", 0, 2], ["first", 4, 2], ["tail", 10, 2]]);
	});

	test("moving later inserts before the original destination anchor after closing the source gap", () => {
		const tracks = tracksForMove();
		tracks.main.elements = [videoClip({ id: "video", start: 0, duration: 12 })];
		const after = stagePlan({ tracks, operations: [move({ start: 2, end: 4, to: 9 })] });
		expect(timing({ elements: after.main.elements })).toEqual([
			{ start: 0, duration: 2, trimStart: 0, trimEnd: 10 },
			{ start: 2, duration: 5, trimStart: 4, trimEnd: 3 },
			{ start: 7, duration: 2, trimStart: 2, trimEnd: 8 },
			{ start: 9, duration: 3, trimStart: 9, trimEnd: 0 },
		]);
	});

	test("the original end is an append destination; inclusive source destinations are no-ops", () => {
		const tracks = tracksForMove();
		const after = stagePlan({ tracks, operations: [move({ start: 0, end: 4, to: 12 })] });
		expect(ordered({ elements: after.main.elements }).map((element) => element.id)).toEqual(["b", "c", "a"]);
		for (const to of [4, 6, 8]) expect(stagePlan({ tracks, operations: [move({ to })] })).toEqual(tracks);
	});

	test("successive moves select original content and use original anchors even after earlier moves", () => {
		const tracks = tracksForMove();
		tracks.main.elements = Array.from({ length: 6 }, (_, index) => videoClip({ id: String(index), start: index, duration: 1 }));
		tracks.overlay = [];
		tracks.audio = [];
		const after = stagePlan({ tracks, operations: [
			move({ start: 4, end: 5, to: 0 }),
			move({ start: 1, end: 3, to: 4 }),
		] });
		expect(ordered({ elements: after.main.elements }).map((element) => element.id)).toEqual(["1", "2", "4", "0", "3", "5"]);
	});

	test("edge splits retain retime, source trims, Bezier curves and deterministic distinct IDs", () => {
		const curve: ScalarAnimationChannel = { keys: [
			{
				id: "fade-start", time: mediaTimeFromSeconds({ seconds: 0 }), value: 0,
				segmentToNext: "bezier", tangentMode: "broken",
				rightHandle: { dt: mediaTimeFromSeconds({ seconds: 3 }), dv: 0.7 },
			},
			{
				id: "fade-end", time: mediaTimeFromSeconds({ seconds: 12 }), value: 1,
				segmentToNext: "linear", tangentMode: "broken",
				leftHandle: { dt: mediaTimeFromSeconds({ seconds: -2 }), dv: -0.4 },
			},
		] };
		const original = {
			...videoClip({ id: "video", start: 0, duration: 12 }),
			retime: { rate: 2 }, trimStart: mediaTimeFromSeconds({ seconds: 3 }),
			trimEnd: mediaTimeFromSeconds({ seconds: 4 }), sourceDuration: mediaTimeFromSeconds({ seconds: 31 }),
			animations: { opacity: curve },
		};
		const tracks = tracksForMove();
		tracks.main.elements = [original];
		const operations = [move({ start: 6, end: 10, to: 2 })];
		const after = stagePlan({ tracks, operations });
		expect(stagePlan({ tracks, operations })).toEqual(after);
		expect(timing({ elements: after.main.elements })).toEqual([
			{ start: 0, duration: 2, trimStart: 3, trimEnd: 24 },
			{ start: 2, duration: 4, trimStart: 15, trimEnd: 8 },
			{ start: 6, duration: 4, trimStart: 7, trimEnd: 16 },
			{ start: 10, duration: 2, trimStart: 23, trimEnd: 4 },
		]);
		for (const [index, element] of ordered({ elements: after.main.elements }).entries()) {
			expect("retime" in element ? element.retime : undefined).toEqual({ rate: 2 });
			const originalStart = [0, 6, 2, 10][index];
			const duration = mediaTimeToSeconds({ time: element.duration });
			for (const seconds of [0, duration / 4, duration / 2, duration - 0.01]) {
				expect(valueAt({ element, seconds })).toBeCloseTo(valueAt({ element: original, seconds: originalStart + seconds }), 5);
			}
		}
		const ids = allTracks(after).flatMap((track) => track.elements.map((element) => element.id));
		expect(new Set(ids).size).toBe(ids.length);
	});

	test("rejects invalid, nonfinite, out-of-timeline and non-strict move ranges", () => {
		const { gateway, state, command } = fakeEditor({ tracks: tracksForMove() });
		const before = structuredClone(state.tracks);
		for (const operation of [
			move({ start: 8, end: 4 }), move({ end: 4 }), move({ start: -1 }),
			move({ end: Infinity }), move({ to: NaN }), move({ to: -1 }),
			move({ end: 13 }), move({ to: 13 }),
			{ ...move(), surprise: true },
		]) {
			const outcome = gateway.validate(planFor({ base: gateway.currentRevision(), operations: [operation] }));
			expect(outcome.ok).toBe(false);
		}
		expect(editOperationSchema.safeParse(move()).success).toBe(true);
		expect(state.tracks).toEqual(before);
		expect(command.canUndo()).toBe(false);
	});

	test("describes a cold open and an original middle destination in editorial language", () => {
		expect(describeOperation({ operation: move({ start: 12.5, end: 16.5 }), element: undefined }))
			.toBe("Moved 12.50–16.50 s to the start");
		expect(describeOperation({ operation: move({ start: 6, end: 8, to: 2 }), element: undefined }))
			.toContain("2.00");
	});
});

describe("move_range protection and atomic proposals", () => {
	test("refuses a move creating an unrepresentable trailing all-track gap", () => {
		const tracks = tracksForMove();
		tracks.main.elements = [videoClip({ id: "video", start: 2, duration: 10 })];
		tracks.overlay = [];
		tracks.audio = [];
		const { gateway, state, editor, command } = fakeEditor({ tracks });
		const before = structuredClone(state.tracks);
		const outcome = gateway.propose({
			plan: planFor({ base: gateway.currentRevision(), operations: [move({ start: 0, end: 2, to: 12 })] }),
			owner: "agent",
		});
		expect(outcome.ok).toBe(false);
		if (outcome.ok) throw new Error("Expected the trailing gap to be refused");
		expect(outcome.status).toBe("invalid");
		expect(outcome.issues.some((issue) => issue.code === "unsupported_target" && issue.message.includes("trailing gap"))).toBe(true);
		expect(state.tracks).toEqual(before);
		expect(editor.timeline.hasProposal()).toBe(false);
		expect(command.canUndo()).toBe(false);
	});

	test("refuses moved, displaced and split protected elements even with timing unlocked", () => {
		for (const id of ["a", "b", "c"]) {
			const tracks = tracksForMove();
			tracks.main.elements = tracks.main.elements.map((element) => element.id === id ? {
				...element,
				protection: { ...protect(undefined), locks: { media: true, timing: false, words: false, visual: false, audio: false } },
			} : element);
			const { gateway, state, editor, command } = fakeEditor({ tracks });
			const before = structuredClone(state.tracks);
			const operation = id === "c" ? move({ start: 6, end: 10, to: 0 }) : move();
			const outcome = gateway.propose({ plan: planFor({ base: gateway.currentRevision(), operations: [operation] }), owner: "agent" });
			expect(outcome.ok).toBe(false);
			if (outcome.ok) throw new Error("Expected protected timing to be refused");
			expect(outcome.status).toBe("blocked");
			expect(outcome.issues.some((issue) => issue.code === "protection_violation")).toBe(true);
			expect(state.tracks).toEqual(before);
			expect(editor.timeline.hasProposal()).toBe(false);
			expect(command.canUndo()).toBe(false);
		}
	});

	test("a role alone protects timing, while an untouched protected ending remains allowed", () => {
		const tracks = tracksForMove();
		tracks.main.elements[0] = {
			...tracks.main.elements[0],
			protection: { ...protect("opening"), locks: { media: false, timing: false, words: false, visual: false, audio: false } },
		};
		const { gateway } = fakeEditor({ tracks });
		const refused = gateway.validate(planFor({ base: gateway.currentRevision(), operations: [move()] }));
		expect(refused.ok).toBe(false);
		if (refused.ok) throw new Error("Expected protected opening to stay at the start");
		expect(refused.status).toBe("blocked");

		const allowedTracks = tracksForMove();
		allowedTracks.main.elements[2] = { ...allowedTracks.main.elements[2], protection: protect("ending") };
		const allowed = fakeEditor({ tracks: allowedTracks });
		const outcome = allowed.gateway.validate(planFor({ base: allowed.gateway.currentRevision(), operations: [move()] }));
		if (!outcome.ok) throw new Error(JSON.stringify(outcome));
		expect(outcome.after.main.elements.find((element) => element.id === "c")).toEqual(allowedTracks.main.elements[2]);
	});

	test("move, original-coordinate cuts, new captions and punch preview then accept as one undo step", () => {
		const tracks = tracksForMove();
		tracks.main.elements = [videoClip({ id: "video", start: 0, duration: 12 })];
		tracks.overlay = [];
		const { gateway, command, state, editor } = fakeEditor({ tracks });
		state.project = { ...state.project, settings: { ...state.project.settings, canvasSize: { width: 1080, height: 1920 } } };
		const before = structuredClone(state.tracks);
		const base = gateway.currentRevision();
		const punch: EditOperation = {
			kind: "punch_in", target: { trackId: "main", elementId: "video" },
			startSeconds: 8, durationSeconds: 2, scale: 1.4,
		};
		const plan = planFor({ base, operations: [
			{ kind: "cut_range", startSeconds: 8.5, endSeconds: 9 },
			move({ start: 8, end: 10, to: 0 }),
			{ kind: "insert_text", startSeconds: 8.25, durationSeconds: 1.5, content: "OPEN COLD", style: { preset: "captions_bold" } },
			punch,
			{ kind: "cut_range", startSeconds: 2, endSeconds: 3 },
			{ kind: "cut_range", startSeconds: 8.5, endSeconds: 8.75 },
		] });
		const preview = gateway.propose({ plan, owner: "agent" });
		if (!preview.ok) throw new Error(JSON.stringify(preview));
		expect(state.tracks).toEqual(before);
		expect(command.canUndo()).toBe(false);
		expect(editor.timeline.getPreviewTracks()).toEqual(preview.after);
		expect(preview.changes).toContain("Moved 8.00–10.00 s to the start");
		expect(timing({ elements: preview.after.main.elements }).map(({ start, duration, trimStart }) => [start, duration, trimStart])).toEqual([
			[0, 0.5, 8], [0.5, 1, 9], [1.5, 2, 0], [3.5, 5, 3], [8.5, 2, 10],
		]);
		expect(timing({ elements: preview.after.overlay[0].elements }).map(({ start, duration }) => [start, duration]))
			.toEqual([[0.25, 0.25], [0.5, 0.75]]);
		expect(preview.after.overlay[0].elements.every((element) => element.params.content === "OPEN COLD")).toBe(true);
		const punched = stagePlan({ tracks, operations: [punch] }).main.elements[0];
		const moved = ordered({ elements: preview.after.main.elements })[1];
		for (const propertyPath of ["transform.scaleX", "transform.scaleY"]) {
			expect(valueAt({ element: moved, seconds: 0.25, propertyPath }))
				.toBeCloseTo(valueAt({ element: punched, seconds: 9.25, propertyPath }), 5);
		}
		expect(gateway.acceptProposal({ proposalId: preview.proposalId, actor: { kind: "agent", id: "test" } }).status).toBe("applied");
		expect(state.tracks).toEqual(preview.after);
		expect(editor.timeline.hasProposal()).toBe(false);
		expect(gateway.journal()).toHaveLength(1);
		command.undo();
		expect(state.tracks).toEqual(before);
		expect(gateway.currentRevision()).toBe(base);
		expect(command.canUndo()).toBe(false);
		command.redo();
		expect(state.tracks).toEqual(preview.after);
	});
});
