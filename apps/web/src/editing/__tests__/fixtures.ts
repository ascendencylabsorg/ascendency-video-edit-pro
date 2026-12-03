import { CommandManager } from "@/core/managers/commands";
import type { EditorCore } from "@/core";
import type { TProject } from "@/project/types";
import type { SceneTracks, TextElement, VideoElement } from "@/timeline/types";
import { mediaTimeFromSeconds } from "@/wasm";
import { EditGateway } from "@/editing/gateway";
import { ScenesManager } from "@/core/managers/scenes-manager";
import { TimelineManager } from "@/core/managers/timeline-manager";
import { defaultLocksForRole, type ElementProtection } from "@/editing/protection";

const ticks = (seconds: number) => mediaTimeFromSeconds({ seconds });

export function videoClip({ id, start, duration, name }: { id: string; start: number; duration: number; name?: string }): VideoElement {
	return {
		id,
		type: "video",
		name: name ?? id,
		mediaId: `media_${id}`,
		startTime: ticks(start),
		duration: ticks(duration),
		trimStart: ticks(0),
		trimEnd: ticks(0),
		params: { opacity: 1, volume: 0 },
	};
}

export function title({ id, start, duration, content }: { id: string; start: number; duration: number; content: string }): TextElement {
	return {
		id,
		type: "text",
		name: "Title",
		startTime: ticks(start),
		duration: ticks(duration),
		trimStart: ticks(0),
		trimEnd: ticks(0),
		params: { content, fontSize: 15, color: "#ffffff" },
	};
}

export function protect(role: ElementProtection["role"]): ElementProtection {
	return { role, locks: defaultLocksForRole(role), setBy: "human", setAt: "2026-12-01T00:00:00.000Z" };
}

/** Opening clip, middle clip, protected ending clip, and a protected title on a text track. */
export function sampleTracks(): SceneTracks {
	return {
		main: {
			id: "main",
			name: "Main",
			type: "video",
			muted: false,
			hidden: false,
			elements: [
				videoClip({ id: "a", start: 0, duration: 4, name: "Opening shot" }),
				videoClip({ id: "b", start: 4, duration: 4, name: "Gym floor" }),
				{ ...videoClip({ id: "c", start: 8, duration: 4, name: "Closing line" }), protection: protect("ending") },
			],
		},
		overlay: [
			{
				id: "text",
				name: "Text",
				type: "text",
				hidden: false,
				elements: [{ ...title({ id: "t", start: 0, duration: 3, content: "Discipline" }), protection: protect("title") }],
			},
		],
		audio: [],
	};
}

/** Real CommandManager, ScenesManager, TimelineManager and gateway; in-memory project, selection and save state. */
export function fakeEditor({ tracks = sampleTracks(), otherSceneTracks }: { tracks?: SceneTracks; otherSceneTracks?: SceneTracks } = {}) {
	const scene = ({ id, sceneTracks }: { id: string; sceneTracks: SceneTracks }) => ({ id, name: id, isMain: id === "scene_1", tracks: sceneTracks, bookmarks: [], createdAt: new Date(), updatedAt: new Date() });
	const state = {
		// eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- test double: the gateway reads only these fields
		project: {
			metadata: { id: "project_1", name: "Test", duration: 0, createdAt: new Date(), updatedAt: new Date() },
			scenes: [],
			currentSceneId: "scene_1",
			settings: {},
			version: 32,
		} as unknown as TProject,
		saves: 0,
		get tracks(): SceneTracks {
			return editor.scenes.getActiveScene().tracks;
		},
	};
	// eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- test double: implements only what the managers and gateway use
	const editor = {
		selection: {
			getSnapshot: () => ({ selectedElements: [] }),
			applySelectionPatch: () => ({ selectedElements: [] }),
			restoreSnapshot: () => {},
		},
		project: {
			getActive: () => state.project,
			getActiveOrNull: () => state.project,
			setActiveProject: ({ project }: { project: TProject }) => {
				state.project = project;
			},
		},
		save: {
			markDirty: () => {
				state.saves += 1;
			},
		},
		media: {
			assets: [] as unknown[],
			getAssets() {
				return this.assets;
			},
			setAssets({ assets }: { assets: unknown[] }) {
				this.assets = assets;
			},
		},
	} as unknown as EditorCore & { command: CommandManager; editing: EditGateway; scenes: ScenesManager; timeline: TimelineManager };
	Object.assign(editor, { command: new CommandManager(editor), scenes: new ScenesManager(editor), timeline: new TimelineManager(editor) });
	const scenes = [scene({ id: "scene_1", sceneTracks: tracks }), ...(otherSceneTracks ? [scene({ id: "scene_2", sceneTracks: otherSceneTracks })] : [])];
	editor.scenes.setScenes({ scenes, activeSceneId: "scene_1" });
	const gateway = new EditGateway({ editor });
	Object.assign(editor, { editing: gateway });
	return { editor, command: editor.command, gateway, state };
}
