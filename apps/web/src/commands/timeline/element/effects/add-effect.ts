import { Command, type CommandResult } from "@/commands/base-command";
import { EditorCore } from "@/core";
import { isVisualElement, updateElementInSceneTracks } from "@/timeline";
import type { SceneTracks, VisualElement } from "@/timeline";
import { buildDefaultEffectInstance } from "@/effects";
import { BACKGROUND_EFFECT_TYPE } from "@/effects/definitions/background";
import { RELIGHT_EFFECT_TYPE } from "@/effects/definitions/relight";

/** Effects that shade the person mask, so they need a video source and appear at most once per clip. */
const PERSON_MASK_EFFECT_TYPES = new Set([
	BACKGROUND_EFFECT_TYPE,
	RELIGHT_EFFECT_TYPE,
]);

function personMaskEffectError({ effectType }: { effectType: string }): string {
	return effectType === RELIGHT_EFFECT_TYPE
		? "Relight requires a video element"
		: "Background separation requires a video element";
}

function addEffectToElement({
	element,
	effectType,
}: {
	element: VisualElement;
	effectType: string;
}): VisualElement {
	const isPersonMaskEffect = PERSON_MASK_EFFECT_TYPES.has(effectType);
	if (isPersonMaskEffect && element.type !== "video") {
		throw new Error(personMaskEffectError({ effectType }));
	}
	if (
		isPersonMaskEffect &&
		element.effects?.some((effect) => effect.type === effectType)
	) {
		return element;
	}
	const instance = buildDefaultEffectInstance({ effectType });
	const currentEffects = element.effects ?? [];
	return { ...element, effects: [...currentEffects, instance] };
}

export class AddClipEffectCommand extends Command {
	private savedState: SceneTracks | null = null;
	private effectId: string | null = null;
	private readonly trackId: string;
	private readonly elementId: string;
	private readonly effectType: string;

	constructor({
		trackId,
		elementId,
		effectType,
	}: {
		trackId: string;
		elementId: string;
		effectType: string;
	}) {
		super();
		this.trackId = trackId;
		this.elementId = elementId;
		this.effectType = effectType;
	}

	execute(): CommandResult | undefined {
		const editor = EditorCore.getInstance();
		this.savedState = editor.scenes.getActiveScene().tracks;

		const updatedTracks = updateElementInSceneTracks({
			tracks: this.savedState,
			trackId: this.trackId,
			elementId: this.elementId,
			elementPredicate: isVisualElement,
			update: (element) => {
				if (!isVisualElement(element)) return element;
				const updated = addEffectToElement({
					element,
					effectType: this.effectType,
				});
				const effects = updated.effects ?? [];
				const effect = PERSON_MASK_EFFECT_TYPES.has(this.effectType)
					? effects.find((candidate) => candidate.type === this.effectType)
					: effects[effects.length - 1];
				this.effectId = effect?.id ?? null;
				return updated;
			},
		});

		editor.timeline.updateTracks(updatedTracks);
		return undefined;
	}

	undo(): void {
		if (this.savedState) {
			const editor = EditorCore.getInstance();
			editor.timeline.updateTracks(this.savedState);
		}
	}

	getEffectId(): string | null {
		return this.effectId;
	}
}
