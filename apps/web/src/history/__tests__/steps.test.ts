import { expect, test } from "bun:test";
import { stepsToReach, stepsToRedo } from "@/history/steps";

test("the latest applied entry needs no undo", () => {
	expect(stepsToReach({ historyLength: 5, targetIndex: 4 })).toEqual({
		undo: 0,
	});
});

test("an older applied entry undoes every edit above it", () => {
	expect(stepsToReach({ historyLength: 5, targetIndex: 1 })).toEqual({
		undo: 3,
	});
});

test("the nearest undone entry needs one redo", () => {
	expect(stepsToRedo({ redoIndexFromNext: 0 })).toEqual({ redo: 1 });
});

test("a further undone entry redoes everything up to it", () => {
	expect(stepsToRedo({ redoIndexFromNext: 2 })).toEqual({ redo: 3 });
});
