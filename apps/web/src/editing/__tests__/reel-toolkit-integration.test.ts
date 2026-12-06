import { expect, spyOn, test } from "bun:test";
import { resolveNumberAtTime } from "@/animation/values";
import { EditGateway } from "@/editing/gateway";
import type { EditPlan } from "@/editing/operations";
import { canonicalJson } from "@/editing/revision";
import { MEDIA_LIBRARY } from "@/media/library";
import type { MediaAsset } from "@/media/types";
import { storageService } from "@/services/storage/service";
import type { SceneTracks } from "@/timeline/types";
import { mediaTimeFromSeconds } from "@/wasm";
import { fakeEditor, videoClip } from "./fixtures";

test("all reel toolkit lanes stage and accept in one undo step, restoring timeline and media exactly", async () => {
	const tracks: SceneTracks = {
		main: {
			id: "main", name: "Footage", type: "video", muted: false, hidden: false,
			elements: [videoClip({ id: "speaker", start: 0, duration: 12 })],
		},
		overlay: [],
		audio: [],
	};
	const image: MediaAsset = {
		id: "diagram", name: "diagram.png", type: "image",
		file: new File(["test image fixture"], "diagram.png"), width: 1080, height: 1920,
	};
	const item = MEDIA_LIBRARY[0];
	const prepared: MediaAsset = {
		id: "prepared-sfx", name: item.id, type: "audio", duration: item.duration,
		file: new File(["test library fixture"], "library.mp3"),
	};
	const { editor, state, command } = fakeEditor({ tracks });
	state.project = {
		...state.project,
		settings: { ...state.project.settings, canvasSize: { width: 1080, height: 1920 } },
	};
	editor.media.setAssets({ assets: [image] });
	Object.assign(editor.project, { ratchetFpsForImportedMedia: () => null });
	const gateway = new EditGateway({ editor, prepareAsset: async () => prepared });
	Object.assign(editor, { editing: gateway });
	const save = spyOn(storageService, "saveMediaAsset").mockResolvedValue(undefined);
	const remove = spyOn(storageService, "deleteMediaAsset").mockResolvedValue(undefined);
	try {
		const before = canonicalJson(state.tracks);
		const originalMedia = editor.media.getAssets();
		const baseRevisionId = gateway.currentRevision();
		const target = { trackId: "main", elementId: "speaker" };
		const plan: EditPlan = {
			schemaVersion: 1, id: "reel-toolkit", projectId: "project_1", baseRevisionId,
			idempotencyKey: "reel-toolkit", purpose: "Grade, separate, caption and tighten the reel",
			evidence: [],
			operations: [
				{
					kind: "apply_look", target, look: { id: "warm_analogue", version: 1 },
					parameters: { strength: 0.7 }, scope: "footage_only",
				},
				{
					kind: "set_background", target, blur: 0.6, dim: 0.3, desaturate: 0.2,
					subjectExposure: 0.1, subjectContrast: 0.2,
				},
				{
					kind: "insert_caption_line", style: { preset: "karaoke_fill" }, animation: "none",
					words: [
						{ text: "Keep", startSeconds: 1, endSeconds: 1.5 },
						{ text: "moving", startSeconds: 1.5, endSeconds: 2 },
					],
				},
				{ kind: "insert_media", source: { assetId: image.id }, startSeconds: 3, durationSeconds: 1 },
				{
					kind: "insert_media", source: { library: item.id }, startSeconds: 4,
					durationSeconds: Math.min(1, item.duration), volumeDb: -12,
				},
				{ kind: "punch_in", target, startSeconds: 1, durationSeconds: 2, scale: 1.25 },
				{ kind: "move_range", startSeconds: 8, endSeconds: 10, toSeconds: 0 },
				{ kind: "cut_range", startSeconds: 6, endSeconds: 7, audioCrossfadeSeconds: 0.05 },
			],
		};
		await gateway.prepareMedia({ plan });
		const proposal = gateway.propose({ plan, owner: "agent" });
		if (!proposal.ok) throw new Error(JSON.stringify(proposal));
		expect(canonicalJson(state.tracks)).toBe(before);
		expect(editor.media.getAssets()).toEqual(originalMedia);
		expect(save).not.toHaveBeenCalled();
		expect(command.canUndo()).toBe(false);
		expect(editor.timeline.getPreviewTracks()).toEqual(proposal.after);
		expect(proposal.changes).toHaveLength(plan.operations.length);

		// Moving the original 8–10 seconds to the opening preserves the source trim.
		expect(proposal.after.main.elements[0].startTime).toBe(mediaTimeFromSeconds({ seconds: 0 }));
		expect(proposal.after.main.elements[0].trimStart).toBe(mediaTimeFromSeconds({ seconds: 8 }));
		for (const element of proposal.after.main.elements) {
			expect(element.effects?.find((effect) => effect.type === "cinematic-look")?.params)
				.toMatchObject({ look: "warm_analogue@1", strength: 0.7 });
			expect(element.effects?.find((effect) => effect.type === "background")?.params)
				.toEqual({ remove: 0, blur: 0.6, dim: 0.3, desaturate: 0.2, subjectExposure: 0.1, subjectContrast: 0.2 });
		}
		const punched = proposal.after.main.elements.find((element) => element.trimStart === 0);
		if (!punched) throw new Error("Missing punched source fragment");
		for (const propertyPath of ["transform.scaleX", "transform.scaleY"] as const) {
			expect(resolveNumberAtTime({
				baseValue: 1, animations: punched.animations, propertyPath,
				localTime: mediaTimeFromSeconds({ seconds: 2 }),
			})).toBeCloseTo(1.25);
		}
		const captions = proposal.after.overlay
			.filter((track) => track.type === "text")
			.flatMap((track) => track.elements);
		expect(captions).toHaveLength(2);
		expect(captions.map((element) => element.startTime)).toEqual([
			mediaTimeFromSeconds({ seconds: 3 }), mediaTimeFromSeconds({ seconds: 3.5 }),
		]);
		for (const element of captions) {
			expect(element.params.fontFamily).toBe("Archivo");
			expect(element.params.content).toBe("KEEP MOVING");
		}
		expect(captions[0].params.runs).toBe(JSON.stringify([
			{ text: "KEEP", color: "#E93323" }, { text: " " }, { text: "MOVING" },
		]));
		expect(proposal.after.overlay.some((track) =>
			track.elements.some((element) =>
				element.type === "image" && element.mediaId === image.id
				&& element.startTime === mediaTimeFromSeconds({ seconds: 5 })))).toBe(true);
		const imported = gateway.previewMediaAssets().find((asset) => asset.id.startsWith("library_"));
		if (!imported) throw new Error("Missing prepared library asset");
		const audio = proposal.after.audio.flatMap((track) => track.elements);
		expect(audio.some((element) => "mediaId" in element && element.mediaId === imported.id)).toBe(true);
		const crossfade = audio.find((element) => element.name.endsWith("— crossfade"));
		expect(crossfade?.startTime).toBe(mediaTimeFromSeconds({ seconds: 8 }));
		expect(crossfade?.duration).toBe(mediaTimeFromSeconds({ seconds: 0.05 }));

		expect(gateway.acceptProposal({
			proposalId: proposal.proposalId, actor: { kind: "agent", id: "integration-test" },
		}).status).toBe("applied");
		expect(state.tracks).toEqual(proposal.after);
		expect(editor.timeline.hasProposal()).toBe(false);
		expect(editor.media.getAssets()).toEqual([...originalMedia, imported]);
		expect(save).toHaveBeenCalledTimes(1);
		expect(command.canUndo()).toBe(true);
		expect(gateway.journal()).toHaveLength(1);
		const accepted = canonicalJson(state.tracks);
		command.undo();
		expect(canonicalJson(state.tracks)).toBe(before);
		expect(gateway.currentRevision()).toBe(baseRevisionId);
		expect(editor.media.getAssets()).toEqual(originalMedia);
		expect(command.canUndo()).toBe(false);
		expect(remove).toHaveBeenCalledTimes(1);
		command.redo();
		expect(canonicalJson(state.tracks)).toBe(accepted);
		expect(editor.media.getAssets()).toEqual([...originalMedia, imported]);
	} finally {
		save.mockRestore();
		remove.mockRestore();
	}
});
