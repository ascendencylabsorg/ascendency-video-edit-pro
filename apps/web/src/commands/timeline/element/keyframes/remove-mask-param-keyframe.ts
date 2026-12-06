import { EditorCore } from "@/core";
import { Command, type CommandResult } from "@/commands/base-command";
import { removeMaskParamKeyframe } from "@/animation/mask-param-channel";
import { updateElementInSceneTracks } from "@/timeline";
import { isMaskableElement } from "@/timeline/element-utils";
import type { SceneTracks } from "@/timeline";

export class RemoveMaskParamKeyframeCommand extends Command {
	private savedState: SceneTracks | null = null;
	private readonly trackId: string;
	private readonly elementId: string;
	private readonly maskId: string;
	private readonly paramKey: string;
	private readonly keyframeId: string;

	constructor({
		trackId,
		elementId,
		maskId,
		paramKey,
		keyframeId,
	}: {
		trackId: string;
		elementId: string;
		maskId: string;
		paramKey: string;
		keyframeId: string;
	}) {
		super();
		this.trackId = trackId;
		this.elementId = elementId;
		this.maskId = maskId;
		this.paramKey = paramKey;
		this.keyframeId = keyframeId;
	}

	execute(): CommandResult | undefined {
		const editor = EditorCore.getInstance();
		this.savedState = editor.scenes.getActiveScene().tracks;

		const updatedTracks = updateElementInSceneTracks({
			tracks: this.savedState,
			trackId: this.trackId,
			elementId: this.elementId,
			elementPredicate: isMaskableElement,
			update: (element) => {
				const animations = removeMaskParamKeyframe({
					animations: element.animations,
					maskId: this.maskId,
					paramKey: this.paramKey,
					keyframeId: this.keyframeId,
				});
				return { ...element, animations };
			},
		});

		editor.timeline.updateTracks(updatedTracks);
		return undefined;
	}

	undo(): void {
		if (!this.savedState) {
			return;
		}

		const editor = EditorCore.getInstance();
		editor.timeline.updateTracks(this.savedState);
	}
}
