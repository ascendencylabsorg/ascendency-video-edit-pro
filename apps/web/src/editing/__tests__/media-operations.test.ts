import { describe, expect, spyOn, test } from "bun:test";
import { resolveNumberAtTime } from "@/animation/values";
import { PlaybackManager } from "@/core/managers/playback-manager";
import { EditGateway } from "@/editing/gateway";
import { editOperationSchema, type EditOperation, type EditPlan } from "@/editing/operations";
import { canonicalJson } from "@/editing/revision";
import { allTracks, stagePlan } from "@/editing/stage";
import { MEDIA_LIBRARY } from "@/media/library";
import type { MediaAsset } from "@/media/types";
import { storageService } from "@/services/storage/service";
import type { SceneTracks, TimelineElement } from "@/timeline/types";
import { mediaTimeFromSeconds, mediaTimeToSeconds } from "@/wasm";
import { fakeEditor, videoClip } from "./fixtures";

function asset({ id = "music", type = "audio", duration = 12 }: {
	id?: string;
	type?: MediaAsset["type"];
	duration?: number;
} = {}): MediaAsset {
	return {
		id, type, duration, name: `${id}.${type === "image" ? "png" : type === "video" ? "mp4" : "mp3"}`,
		file: new File(["test media fixture"], id),
		...(type !== "audio" ? { width: 1920, height: 1080 } : {}),
	};
}

function tracks(): SceneTracks {
	return {
		main: {
			id: "main", type: "video", name: "Main", muted: false, hidden: false,
			elements: [videoClip({ id: "voice", start: 0, duration: 12 })],
		},
		overlay: [{ id: "overlays", type: "video", name: "B-roll", muted: false, hidden: false, elements: [] }],
		audio: [{ id: "music-track", type: "audio", name: "Music", muted: false, elements: [] }],
	};
}

type Insert = Extract<EditOperation, { kind: "insert_media" }>;

function insertion({ overrides = {} }: { overrides?: Partial<Insert> } = {}): Insert {
	return { kind: "insert_media", source: { assetId: "music" }, startSeconds: 1, durationSeconds: 3, ...overrides };
}

function plan({ base, operations }: { base: string; operations: EditOperation[] }): EditPlan {
	return {
		schemaVersion: 1, id: "media-plan", projectId: "project_1", baseRevisionId: base,
		idempotencyKey: "media-request", purpose: "Music, captions and an illustrated cut", operations, evidence: [],
	};
}

describe("insert_media staging", () => {
	test("existing audio uses its project media, source trims and real volume/fade channels deterministically", () => {
		const before = tracks();
		const snapshot = canonicalJson(before);
		const operation = insertion({ overrides: {
			track: "music-track", trimStartSeconds: 2, volumeDb: -12, fadeInSeconds: 0.25, fadeOutSeconds: 0.5,
		} });
		const mediaAssets = [asset()];
		const after = stagePlan({ tracks: before, operations: [operation], mediaAssets });
		const [audio] = after.audio[0].elements;
		expect(audio.type).toBe("audio");
		expect(audio.sourceType).toBe("upload");
		expect("mediaId" in audio && audio.mediaId).toBe("music");
		expect(mediaTimeToSeconds({ time: audio.startTime })).toBe(1);
		expect(mediaTimeToSeconds({ time: audio.duration })).toBe(3);
		expect(mediaTimeToSeconds({ time: audio.trimStart })).toBe(2);
		expect(mediaTimeToSeconds({ time: audio.trimEnd })).toBe(7);
		expect(audio.params.volume).toBe(-12);
		const at = ({ seconds }: { seconds: number }) => resolveNumberAtTime({
			baseValue: -12, animations: audio.animations, propertyPath: "volume",
			localTime: mediaTimeFromSeconds({ seconds }),
		});
		expect(at({ seconds: 0 })).toBe(-60);
		expect(at({ seconds: 0.25 })).toBe(-12);
		expect(at({ seconds: 1.5 })).toBe(-12);
		expect(at({ seconds: 3 })).toBe(-60);
		expect(canonicalJson(before)).toBe(snapshot);
		expect(canonicalJson(stagePlan({ tracks: before, operations: [operation], mediaAssets }))).toBe(canonicalJson(after));
	});

	test("library insertion resolves a prepared import asset rather than an arbitrary URL", () => {
		const item = MEDIA_LIBRARY[0];
		const imported = asset({ id: "imported-library-item", duration: item.duration });
		const after = stagePlan({
			tracks: tracks(),
			operations: [insertion({ overrides: { source: { library: item.id }, durationSeconds: undefined } })],
			libraryAssets: new Map([[item.id, imported]]),
		});
		const [audio] = after.audio.flatMap((track) => track.elements);
		expect(audio.sourceType).toBe("upload");
		expect("mediaId" in audio && audio.mediaId).toBe(imported.id);
		expect(mediaTimeToSeconds({ time: audio.duration })).toBeCloseTo(item.duration);
	});

	test("video and images go to overlays with canvas-relative positioning and linked scale", () => {
		const before = tracks();
		const mediaAssets = [asset({ id: "b-roll", type: "video" }), asset({ id: "diagram", type: "image" })];
		const after = stagePlan({
			tracks: before, canvas: { width: 1080, height: 1920 }, mediaAssets,
			operations: [
				insertion({ overrides: { source: { assetId: "b-roll" }, track: "overlays", position: { x: 0.25, y: 0.75 }, scale: 1.2 } }),
				insertion({ overrides: { source: { assetId: "diagram" }, startSeconds: 5 } }),
			],
		});
		const overlayElements = after.overlay.flatMap<TimelineElement>((track) => track.elements);
		const video = overlayElements.find((element) => element.type === "video");
		const image = overlayElements.find((element) => element.type === "image");
		expect(video?.params["transform.positionX"]).toBe(-270);
		expect(video?.params["transform.positionY"]).toBe(480);
		expect(video?.params["transform.scaleX"]).toBe(1.2);
		expect(video?.params["transform.scaleY"]).toBe(1.2);
		expect(image?.type).toBe("image");
		expect(after.main).toBe(before.main);
		expect(after.audio.every((track) => track.elements.length === 0)).toBe(true);
	});

	test("omitted duration uses only the source remaining after trim", () => {
		const after = stagePlan({
			tracks: tracks(), mediaAssets: [asset()],
			operations: [insertion({ overrides: { durationSeconds: undefined, trimStartSeconds: 4 } })],
		});
		const [audio] = after.audio.flatMap((track) => track.elements);
		expect(mediaTimeToSeconds({ time: audio.duration })).toBe(8);
		expect(audio.trimEnd).toBe(mediaTimeFromSeconds({ seconds: 0 }));
	});
});

describe("media plan validation and publication", () => {
	test("prepared library imports stay detached until acceptance and undo restores media and timeline together", async () => {
		const { editor, state, command } = fakeEditor({ tracks: tracks() });
		Object.assign(editor.project, { ratchetFpsForImportedMedia: () => null });
		const item = MEDIA_LIBRARY[0];
		let preparations = 0;
		const gateway = new EditGateway({ editor, prepareAsset: async () => {
			preparations += 1;
			return asset({ id: "prepared", duration: item.duration });
		} });
		Object.assign(editor, { editing: gateway });
		const save = spyOn(storageService, "saveMediaAsset").mockResolvedValue(undefined);
		const remove = spyOn(storageService, "deleteMediaAsset").mockResolvedValue(undefined);
		try {
			const original = canonicalJson(state.tracks);
			const input = plan({
				base: gateway.currentRevision(),
				operations: [insertion({ overrides: { source: { library: item.id }, durationSeconds: undefined } })],
			});
			await gateway.prepareMedia({ plan: input });
			await gateway.prepareMedia({ plan: input });
			expect(preparations).toBe(1);
			expect(editor.media.getAssets()).toEqual([]);
			expect(save).not.toHaveBeenCalled();
			expect(command.canUndo()).toBe(false);
			const proposed = gateway.propose({ plan: input, owner: "agent" });
			expect(proposed.ok).toBe(true);
			if (!proposed.ok) throw new Error(JSON.stringify(proposed.issues));
			const [previewAsset] = gateway.previewMediaAssets();
			expect(previewAsset.id).toMatch(/^library_/);
			expect(editor.media.getAssets()).toEqual([]);
			expect(canonicalJson(state.tracks)).toBe(original);
			expect(gateway.validate(input)).toMatchObject({ ok: true, after: proposed.after });
			expect(gateway.acceptProposal({ proposalId: proposed.proposalId, actor: { kind: "agent", id: "test" } }).status).toBe("applied");
			expect(editor.media.getAssets()).toHaveLength(1);
			expect(editor.media.getAssets()[0].id).toBe(previewAsset.id);
			expect(save).toHaveBeenCalledTimes(1);
			const accepted = canonicalJson(state.tracks);
			command.undo();
			expect(editor.media.getAssets()).toEqual([]);
			expect(canonicalJson(state.tracks)).toBe(original);
			expect(command.canUndo()).toBe(false);
			expect(remove).toHaveBeenCalledTimes(1);
			command.redo();
			expect(editor.media.getAssets()[0].id).toBe(previewAsset.id);
			expect(canonicalJson(state.tracks)).toBe(accepted);
			expect(save).toHaveBeenCalledTimes(2);
		} finally {
			save.mockRestore();
			remove.mockRestore();
		}
	});

	test("discarded library proposal never imports prepared files", async () => {
		const { editor, state, command } = fakeEditor({ tracks: tracks() });
		const item = MEDIA_LIBRARY[0];
		const gateway = new EditGateway({ editor, prepareAsset: async () => asset({ duration: item.duration }) });
		Object.assign(editor, { editing: gateway });
		const input = plan({
			base: gateway.currentRevision(),
			operations: [insertion({ overrides: { source: { library: item.id }, durationSeconds: undefined } })],
		});
		const original = canonicalJson(state.tracks);
		await gateway.prepareMedia({ plan: input });
		const proposed = gateway.propose({ plan: input, owner: "agent" });
		expect(proposed.ok).toBe(true);
		if (!proposed.ok) throw new Error(JSON.stringify(proposed.issues));
		gateway.discardProposal({ proposalId: proposed.proposalId });
		expect(editor.media.getAssets()).toEqual([]);
		expect(gateway.previewMediaAssets()).toEqual([]);
		expect(canonicalJson(state.tracks)).toBe(original);
		expect(command.canUndo()).toBe(false);
	});

	test("a library load finishing after an edit cannot preview a stale plan", async () => {
		const { editor, state, command } = fakeEditor({ tracks: tracks() });
		const item = MEDIA_LIBRARY[0];
		const deferred = Promise.withResolvers<MediaAsset>();
		const gateway = new EditGateway({ editor, prepareAsset: () => deferred.promise });
		Object.assign(editor, { editing: gateway });
		const input = plan({
			base: gateway.currentRevision(),
			operations: [insertion({ overrides: { source: { library: item.id }, durationSeconds: undefined } })],
		});
		const pending = gateway.prepareMedia({ plan: input });
		editor.timeline.updateTracks({
			...state.tracks, main: { ...state.tracks.main, name: "Changed while the library loaded" },
		});
		const changed = canonicalJson(state.tracks);
		deferred.resolve(asset({ duration: item.duration }));
		await pending;
		const result = gateway.propose({ plan: input, owner: "agent" });
		expect(result).toMatchObject({ ok: false, status: "stale" });
		expect(editor.media.getAssets()).toEqual([]);
		expect(gateway.previewMediaAssets()).toEqual([]);
		expect(canonicalJson(state.tracks)).toBe(changed);
		expect(command.canUndo()).toBe(false);
	});

	test("failed library preparation remains unapplied and can be retried", async () => {
		const { editor, state, command } = fakeEditor({ tracks: tracks() });
		const item = MEDIA_LIBRARY[0];
		let attempt = 0;
		const gateway = new EditGateway({ editor, prepareAsset: async () => {
			if (attempt++ === 0) throw new Error("Cannot fetch library file");
			return asset({ duration: item.duration });
		} });
		Object.assign(editor, { editing: gateway });
		const input = plan({
			base: gateway.currentRevision(),
			operations: [insertion({ overrides: { source: { library: item.id }, durationSeconds: undefined } })],
		});
		const original = canonicalJson(state.tracks);
		await expect(gateway.prepareMedia({ plan: input })).rejects.toThrow("Cannot fetch library file");
		expect(gateway.validate(input).ok).toBe(false);
		expect(editor.media.getAssets()).toEqual([]);
		expect(canonicalJson(state.tracks)).toBe(original);
		expect(command.canUndo()).toBe(false);
		await gateway.prepareMedia({ plan: input });
		expect(gateway.validate(input).ok).toBe(true);
		expect(attempt).toBe(2);
	});

	test("strict input rejects unknown source alternatives and non-finite or negative media controls", () => {
		for (const overrides of [
			{ source: { url: "https://untrusted.example/media.mp3" } },
			{ source: { assetId: "music", library: "pop" } },
			{ source: {} }, { startSeconds: -1 }, { durationSeconds: 0 }, { volumeDb: Infinity },
			{ fadeInSeconds: -0.1 }, { fadeOutSeconds: -1 }, { trimStartSeconds: -1 },
			{ position: { x: 1.1, y: 0.5 } }, { scale: 0 }, { unknown: true },
		]) {
			expect(editOperationSchema.safeParse({ ...insertion(), ...overrides }).success).toBe(false);
		}
	});

	test("missing media, wrong track type, source overruns and oversized fades leave no partial edit", () => {
		const { editor, gateway, command, state } = fakeEditor({ tracks: tracks() });
		editor.media.setAssets({ assets: [asset()] });
		const before = canonicalJson(state.tracks);
		const invalid = [
			insertion({ overrides: { source: { assetId: "missing" } } }),
			insertion({ overrides: { track: "main" } }),
			insertion({ overrides: { track: "missing" } }),
			insertion({ overrides: { trimStartSeconds: 11, durationSeconds: 2 } }),
			insertion({ overrides: { fadeInSeconds: 4 } }),
		];
		for (const operation of invalid) {
			const outcome = gateway.propose({
				owner: "agent", plan: plan({ base: gateway.currentRevision(), operations: [operation] }),
			});
			expect(outcome.ok).toBe(false);
			expect(canonicalJson(state.tracks)).toBe(before);
			expect(command.canUndo()).toBe(false);
		}
	});

	test("mixed media, caption, duck and cut proposal accepts once and undoes exactly", () => {
		const baseTracks = tracks();
		baseTracks.audio[0].elements = [{
			id: "bed", type: "audio", name: "Bed", sourceType: "upload", mediaId: "music",
			startTime: mediaTimeFromSeconds({ seconds: 0 }), duration: mediaTimeFromSeconds({ seconds: 12 }),
			trimStart: mediaTimeFromSeconds({ seconds: 0 }), trimEnd: mediaTimeFromSeconds({ seconds: 0 }), params: { volume: -6 },
		}];
		const { editor, gateway, command, state } = fakeEditor({ tracks: baseTracks });
		const mediaAssets = [asset(), asset({ id: "diagram", type: "image" })];
		editor.media.setAssets({ assets: mediaAssets });
		const original = canonicalJson(state.tracks);
		const originalRevision = gateway.currentRevision();
		const operations: EditOperation[] = [
			insertion({ overrides: { source: { assetId: "diagram" }, startSeconds: 2, durationSeconds: 1 } }),
			{ kind: "insert_text", startSeconds: 2, durationSeconds: 1, content: "See the difference", style: { preset: "captions_bold" } },
			{ kind: "duck_music", target: { trackId: "music-track", elementId: "bed" }, underSpeech: true,
				reductionDb: 12, attackSeconds: 0.1, releaseSeconds: 0.2, speechSpans: [{ start: 1, end: 3 }] },
			{ kind: "cut_range", startSeconds: 6, endSeconds: 7 },
		];
		const proposed = gateway.propose({ plan: plan({ base: originalRevision, operations }), owner: "agent" });
		expect(proposed.ok).toBe(true);
		if (!proposed.ok) throw new Error(JSON.stringify(proposed.issues));
		expect(canonicalJson(state.tracks)).toBe(original);
		expect(command.canUndo()).toBe(false);
		const accepted = gateway.acceptProposal({ proposalId: proposed.proposalId, actor: { kind: "agent", id: "test" } });
		expect(accepted.status).toBe("applied");
		expect(allTracks(state.tracks).flatMap<TimelineElement>((track) => track.elements).some((element) => element.type === "image")).toBe(true);
		const edited = canonicalJson(state.tracks);
		expect(edited).not.toBe(original);
		command.undo();
		expect(canonicalJson(state.tracks)).toBe(original);
		expect(gateway.currentRevision()).toBe(originalRevision);
		expect(editor.media.getAssets()).toEqual(mediaAssets);
		expect(command.canUndo()).toBe(false);
		command.redo();
		expect(canonicalJson(state.tracks)).toBe(edited);
	});

	test("removing an asset after preview makes acceptance fail without adding a timeline element", () => {
		const { editor, gateway, state } = fakeEditor({ tracks: tracks() });
		editor.media.setAssets({ assets: [asset()] });
		const before = canonicalJson(state.tracks);
		const proposed = gateway.propose({ owner: "agent", plan: plan({ base: gateway.currentRevision(), operations: [insertion()] }) });
		expect(proposed.ok).toBe(true);
		if (!proposed.ok) throw new Error(JSON.stringify(proposed.issues));
		editor.media.setAssets({ assets: [] });
		expect(gateway.acceptProposal({ proposalId: proposed.proposalId, actor: { kind: "agent", id: "test" } }).status).toBe("stale");
		expect(canonicalJson(state.tracks)).toBe(before);
	});

	test("replacing an asset file with unchanged metadata makes the preview stale", () => {
		const { editor, gateway, state, command } = fakeEditor({ tracks: tracks() });
		const originalAsset = asset();
		editor.media.setAssets({ assets: [originalAsset] });
		const before = canonicalJson(state.tracks);
		const proposed = gateway.propose({ owner: "agent", plan: plan({ base: gateway.currentRevision(), operations: [insertion()] }) });
		expect(proposed.ok).toBe(true);
		if (!proposed.ok) throw new Error(JSON.stringify(proposed.issues));
		editor.media.setAssets({
			assets: [{
				...originalAsset,
				file: new File(["different content"], originalAsset.file.name, { lastModified: originalAsset.file.lastModified }),
			}],
		});
		const outcome = gateway.acceptProposal({ proposalId: proposed.proposalId, actor: { kind: "agent", id: "test" } });
		expect(outcome.status).toBe("stale");
		expect(canonicalJson(state.tracks)).toBe(before);
		expect(command.canUndo()).toBe(false);
	});

	test("a longer proposal can be previewed past the committed end, then discard clamps playback back", () => {
		const { editor, gateway, state } = fakeEditor({ tracks: tracks() });
		editor.media.setAssets({ assets: [asset()] });
		const playback = new PlaybackManager(editor);
		Object.assign(editor, { playback });
		playback.bindTimelineScope();
		const before = canonicalJson(state.tracks);
		const proposed = gateway.propose({
			owner: "agent",
			plan: plan({ base: gateway.currentRevision(), operations: [insertion({ overrides: { startSeconds: 12 } })] }),
		});
		expect(proposed.ok).toBe(true);
		if (!proposed.ok) throw new Error(JSON.stringify(proposed.issues));
		expect(editor.timeline.getTotalDuration()).toBe(mediaTimeFromSeconds({ seconds: 12 }));
		playback.seek({ time: mediaTimeFromSeconds({ seconds: 14 }) });
		expect(playback.getCurrentTime()).toBe(mediaTimeFromSeconds({ seconds: 14 }));
		expect(canonicalJson(state.tracks)).toBe(before);
		gateway.discardProposal({ proposalId: proposed.proposalId });
		expect(playback.getCurrentTime()).toBe(mediaTimeFromSeconds({ seconds: 12 }));
		expect(editor.timeline.getTotalDuration()).toBe(mediaTimeFromSeconds({ seconds: 12 }));
		expect(canonicalJson(state.tracks)).toBe(before);
	});

	test("a media insertion cannot extend the film beyond its protected ending", () => {
		const { editor, gateway, state, command } = fakeEditor();
		editor.media.setAssets({ assets: [asset()] });
		const before = canonicalJson(state.tracks);
		const outcome = gateway.propose({
			owner: "agent",
			plan: plan({ base: gateway.currentRevision(), operations: [insertion({ overrides: { startSeconds: 12 } })] }),
		});
		expect(outcome.ok).toBe(false);
		if (outcome.ok) throw new Error("Expected the protected ending to reject media extending the film");
		expect(outcome.status).toBe("blocked");
		expect(outcome.issues.some((issue) => issue.code === "role_violation")).toBe(true);
		expect(canonicalJson(state.tracks)).toBe(before);
		expect(command.canUndo()).toBe(false);
	});
});
