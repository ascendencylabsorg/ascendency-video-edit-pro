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
			const before = baseline;
			baseline = null;
			// The picker reports one choice more than once (on Enter it previews and commits, then on blur previews and
			// commits again). A choice that ends where it started is not a change and adds no undo step.
			const start = before ?? current;
			if (start.type === "color" && start.color === color) {
				if (before && current !== before) await project.updateSettings({ settings: { background: before }, pushHistory: false });
				return;
			}
			if (before) await project.updateSettings({ settings: { background: before }, pushHistory: false });
			await project.updateSettings({ settings: { background: { type: "color", color } }, pushHistory: true });
		},
	};
}
