import type { TProjectSettings } from "@/project/types";

type Background = TProjectSettings["background"];

type SettingsWriter = {
	getActive: () => { settings: TProjectSettings };
	updateSettings: (args: { settings: Partial<TProjectSettings>; pushHistory?: boolean }) => Promise<void>;
};

/**
 * A live colour pick: previews update the project without history; the final pick is one undoable change whose undo
 * returns to the colour from before the preview began (not to the last previewed colour).
 *
 * The picker calls preview and commit without waiting (on Enter it previews and commits, then on blur previews and
 * commits again), so every call is queued and runs only after the previous one has finished.
 */
export function createBackgroundColourSession({ project }: { project: SettingsWriter }) {
	let baseline: Background | null = null;
	let previewed: Background | null = null;
	let queue: Promise<void> = Promise.resolve();

	const enqueue = (step: () => Promise<void>): Promise<void> => {
		queue = queue.then(step, step);
		return queue;
	};

	return {
		preview(color: string): Promise<void> {
			return enqueue(async () => {
				baseline ??= project.getActive().settings.background;
				await project.updateSettings({ settings: { background: { type: "color", color } }, pushHistory: false });
				previewed = project.getActive().settings.background;
			});
		},
		commit(color: string): Promise<void> {
			return enqueue(async () => {
				const current = project.getActive().settings.background;
				// If the background was changed some other way since the preview, the remembered "before" is out of date.
				const before = baseline !== null && current === previewed ? baseline : null;
				baseline = null;
				previewed = null;
				// A choice that ends where it started is not a change and adds no undo step.
				const start = before ?? current;
				if (start.type === "color" && start.color === color) {
					if (before && current !== before) await project.updateSettings({ settings: { background: before }, pushHistory: false });
					return;
				}
				if (before) await project.updateSettings({ settings: { background: before }, pushHistory: false });
				await project.updateSettings({ settings: { background: { type: "color", color } }, pushHistory: true });
			});
		},
	};
}
