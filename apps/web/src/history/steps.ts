/**
 * How many undo steps go from the current state to an applied entry.
 * `historyLength - 1 - targetIndex`, because the last applied entry is the current state.
 */
export function stepsToReach({
	historyLength,
	targetIndex,
}: {
	historyLength: number;
	targetIndex: number;
}): { undo: number } {
	return { undo: Math.max(0, historyLength - 1 - targetIndex) };
}

/** How many redo steps go from the current state to an undone entry, counted from the nearest one. */
export function stepsToRedo({
	redoIndexFromNext,
}: {
	redoIndexFromNext: number;
}): { redo: number } {
	return { redo: Math.max(0, redoIndexFromNext + 1) };
}
