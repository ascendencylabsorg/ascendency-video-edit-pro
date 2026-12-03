import type { EditorCore } from "@/core";
import { findLookByKey, LOOKS } from "@/colour/looks";
import { describeProtection, type ElementProtection } from "@/editing/protection";
import { allTracks, LOOK_EFFECT_TYPE } from "@/editing/stage";
import type { TimelineElement } from "@/timeline/types";
import { listLibrary, type LibraryItem } from "@/media/library";
import type { MediaType } from "@/media/types";
import { mediaTimeToSeconds } from "@/wasm";

export interface ElementSummary {
	trackId: string;
	elementId: string;
	type: TimelineElement["type"];
	name: string;
	startSeconds: number;
	durationSeconds: number;
	selected: boolean;
	mediaId?: string;
	volumeDb?: number;
	protection?: ElementProtection;
	protectionSummary?: string;
	look?: { key: string; name: string };
}

/** What a planner may read: the revision, the selection, the elements and what is protected. No media bytes. */
export interface ProjectContext {
	projectId: string;
	revisionId: string;
	canvasSize: { width: number; height: number };
	/** End of the last element on any track in the active scene, in seconds. */
	durationSeconds: number;
	textTracks: { id: string; name: string; hidden: boolean; elementIds: string[] }[];
	audioTracks: { id: string; name: string; muted: boolean; elementIds: string[] }[];
	overlayTracks: { id: string; name: string; hidden: boolean; elementIds: string[] }[];
	mediaAssets: { id: string; name: string; type: MediaType; durationSeconds?: number }[];
	library: LibraryItem[];
	elements: ElementSummary[];
	selected: ElementSummary[];
	looks: { key: string; name: string; description: string }[];
	operations: string[];
}

function currentLook(element: TimelineElement): ElementSummary["look"] {
	if (element.type !== "video" && element.type !== "image") return undefined;
	const effect = element.effects?.find((candidate) => candidate.type === LOOK_EFFECT_TYPE);
	const key = typeof effect?.params.look === "string" ? effect.params.look : undefined;
	const look = key ? findLookByKey(key) : undefined;
	return key && look ? { key, name: look.name } : undefined;
}

export function buildProjectContext({ editor }: { editor: EditorCore }): ProjectContext {
	const scene = editor.scenes.getActiveSceneOrNull();
	if (!scene) throw new Error("Open a project first");
	const project = editor.project.getActive();
	const selectedIds = new Set(editor.selection.getSnapshot().selectedElements.map((ref) => ref.elementId));
	const elements = allTracks(scene.tracks).flatMap((track) =>
		track.elements.map(
			(element): ElementSummary => ({
				trackId: track.id,
				elementId: element.id,
				type: element.type,
				name: element.name,
				startSeconds: mediaTimeToSeconds({ time: element.startTime }),
				durationSeconds: mediaTimeToSeconds({ time: element.duration }),
				selected: selectedIds.has(element.id),
				mediaId: "mediaId" in element ? element.mediaId : undefined,
				volumeDb: (element.type === "audio" || element.type === "video") && typeof element.params.volume === "number" ? element.params.volume : undefined,
				protection: element.protection,
				protectionSummary: element.protection ? describeProtection(element.protection) : undefined,
				look: currentLook(element),
			}),
		),
	);
	return {
		projectId: project.metadata.id,
		revisionId: editor.editing.currentRevision(),
		canvasSize: { ...project.settings.canvasSize },
		durationSeconds: elements.reduce((end, element) => Math.max(end, element.startSeconds + element.durationSeconds), 0),
		textTracks: scene.tracks.overlay.flatMap((track) =>
			track.type === "text" ? [{ id: track.id, name: track.name, hidden: track.hidden, elementIds: track.elements.map((element) => element.id) }] : [],
		),
		audioTracks: scene.tracks.audio.map((track) => ({ id: track.id, name: track.name, muted: track.muted, elementIds: track.elements.map((element) => element.id) })),
		overlayTracks: scene.tracks.overlay.flatMap((track) => track.type === "video" ? [{ id: track.id, name: track.name, hidden: track.hidden, elementIds: track.elements.map((element) => element.id) }] : []),
		mediaAssets: editor.media.getAssets().map((asset) => ({ id: asset.id, name: asset.name, type: asset.type, durationSeconds: asset.duration })),
		library: listLibrary(),
		elements,
		selected: elements.filter((element) => element.selected),
		looks: LOOKS.map((look) => ({ key: `${look.id}@${look.version}`, name: look.name, description: look.description })),
		operations: ["apply_look", "remove_look", "set_params", "cut_range", "move_range", "insert_text", "insert_caption_line", "punch_in", "insert_media", "duck_music", "set_background"],
	};
}
