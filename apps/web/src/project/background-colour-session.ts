import type { TProjectSettings } from "@/project/types";

type SettingsWriter = {
	getActive: () => { settings: TProjectSettings };
	updateSettings: (args: { settings: Partial<TProjectSettings>; pushHistory?: boolean }) => Promise<void>;
};

/**
 * A live colour pick: previews update the project without history; the final pick is one undoable change whose undo
 * returns to the colour from before the preview began (not to the last previewed colour).
 */
export function createBackgroundColourSession({ project }: { project: SettingsWriter }) {
	let baseline: TProjectSettings["background"] | null = null;
	return {
		async preview(color: string): Promise<void> {
			baseline ??= project.getActive().settings.background;
			await project.updateSettings({ settings: { background: { type: "color", color } }, pushHistory: false });
		},
		async commit(color: string): Promise<void> {
			const current = project.getActive().settings.background;
			// The picker can report one choice twice (Enter, then blur): a commit with nothing previewed that would not
			// change anything is the same choice, not a new undo step.
			if (baseline === null && current.type === "color" && current.color === color) return;
			const before = baseline;
			baseline = null;
			if (before) await project.updateSettings({ settings: { background: before }, pushHistory: false });
			await project.updateSettings({ settings: { background: { type: "color", color } }, pushHistory: true });
		},
	};
}
