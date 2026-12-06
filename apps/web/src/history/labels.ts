import {
	AddBeatBookmarksCommand,
	AddClipEffectCommand,
	AddMediaAssetCommand,
	AddTrackCommand,
	AddTransitionCommand,
	ApplyAudioFadeCommand,
	ApplyDuckingCommand,
	ApplyMotionCommand,
	BatchCommand,
	Command,
	CreateSceneCommand,
	CutOnBeatsCommand,
	DeleteElementsCommand,
	DeleteSceneCommand,
	DuplicateElementsCommand,
	FreezeFrameCommand,
	ImportBookmarksCommand,
	ImportSceneCommand,
	InsertElementCommand,
	MoveElementCommand,
	NormalizeLoudnessCommand,
	PasteCommand,
	PasteKeyframesCommand,
	RemoveClipEffectCommand,
	RemoveKeyframeCommand,
	RemoveMaskCommand,
	RemoveMediaAssetCommand,
	RemoveSilencesCommand,
	RemoveTrackCommand,
	RemoveTransitionCommand,
	RenameSceneCommand,
	ReorderClipEffectsCommand,
	RetimeKeyframeCommand,
	SplitAtCutsCommand,
	SplitElementsCommand,
	ToggleBookmarkCommand,
	ToggleTrackMuteCommand,
	ToggleTrackVisibilityCommand,
	TracksSnapshotCommand,
	UpdateClipEffectParamsCommand,
	UpdateElementsCommand,
	UpdateProjectSettingsCommand,
	UpsertEffectParamKeyframeCommand,
	UpsertKeyframeCommand,
} from "@/commands";

/** A command class used as a key: production builds minify `constructor.name`, so the classes are the map. */
type CommandClass = abstract new (...parameters: never[]) => Command;

/** Every label the panel can show. Order does not matter; the lookup is by class. */
const COMMAND_LABELS: ReadonlyMap<CommandClass, string> = new Map<
	CommandClass,
	string
>([
	[SplitElementsCommand, "Split clip"],
	[SplitAtCutsCommand, "Split at cuts"],
	[DeleteElementsCommand, "Delete"],
	[DuplicateElementsCommand, "Duplicate"],
	[MoveElementCommand, "Move"],
	[InsertElementCommand, "Add clip"],
	[UpdateElementsCommand, "Change clip"],
	[FreezeFrameCommand, "Freeze frame"],
	[CutOnBeatsCommand, "Cut on beats"],
	[RemoveSilencesCommand, "Cut"],
	[NormalizeLoudnessCommand, "Normalize volume"],
	[ApplyAudioFadeCommand, "Audio fade"],
	[ApplyDuckingCommand, "Ducking"],
	[ApplyMotionCommand, "Animation"],
	[AddTrackCommand, "Add track"],
	[RemoveTrackCommand, "Remove track"],
	[ToggleTrackMuteCommand, "Mute track"],
	[ToggleTrackVisibilityCommand, "Hide track"],
	[AddTransitionCommand, "Add transition"],
	[RemoveTransitionCommand, "Remove transition"],
	[AddClipEffectCommand, "Add effect"],
	[RemoveClipEffectCommand, "Remove effect"],
	[UpdateClipEffectParamsCommand, "Change effect"],
	[ReorderClipEffectsCommand, "Reorder effects"],
	[UpsertKeyframeCommand, "Keyframe"],
	[RemoveKeyframeCommand, "Remove keyframe"],
	[RetimeKeyframeCommand, "Move keyframe"],
	[PasteKeyframesCommand, "Paste keyframes"],
	[UpsertEffectParamKeyframeCommand, "Effect keyframe"],
	[RemoveMaskCommand, "Remove mask"],
	[ToggleBookmarkCommand, "Toggle bookmark"],
	[AddBeatBookmarksCommand, "Add beat bookmarks"],
	[TracksSnapshotCommand, "Move"],
	[PasteCommand, "Paste"],
	[AddMediaAssetCommand, "Add media"],
	[RemoveMediaAssetCommand, "Remove media"],
	[CreateSceneCommand, "Add scene"],
	[DeleteSceneCommand, "Delete scene"],
	[RenameSceneCommand, "Rename scene"],
	[ImportSceneCommand, "Import scene"],
	[ImportBookmarksCommand, "Import comments"],
	[UpdateProjectSettingsCommand, "Change settings"],
]);

const UNKNOWN_LABEL = "Edit";

function labelOfFirstInnerCommand({ batch }: { batch: BatchCommand }): string {
	// A batch is one edit in the list, so it reads like the first thing it did.
	const children: unknown = Reflect.get(batch, "commands");
	if (!Array.isArray(children)) {
		return UNKNOWN_LABEL;
	}
	const first: unknown = children[0];
	return first instanceof Command
		? labelFor({ command: first })
		: UNKNOWN_LABEL;
}

/** A plain name for an edit, for the history panel. */
export function labelFor({ command }: { command: Command }): string {
	if (command instanceof BatchCommand) {
		return labelOfFirstInnerCommand({ batch: command });
	}
	for (const [commandClass, label] of COMMAND_LABELS) {
		if (command instanceof commandClass) {
			return label;
		}
	}
	return UNKNOWN_LABEL;
}
