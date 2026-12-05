"use client";

import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import type { EditorCore } from "@/core";
import { useEditor } from "@/editor/use-editor";
import { Popover, PopoverContent } from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { cn } from "@/utils/ui";
import { toast } from "sonner";
import { labelFor } from "../labels";
import { stepsToReach, stepsToRedo } from "../steps";
import { versionName } from "../versions";

interface HistoryRow {
	key: string;
	label: string;
	/** Undone edits sit above the applied ones and are dimmed. */
	isUndone: boolean;
	/** The applied edit the editor is sitting on right now. */
	isCurrent: boolean;
	steps: number;
}

function readHistory({ editor }: { editor: EditorCore }) {
	return {
		history: [...editor.command.getHistory()],
		redoStack: [...editor.command.getRedoStack()],
	};
}

/** Re-renders whenever a command is executed, undone, redone or cleared. */
function useHistoryEntries({ editor }: { editor: EditorCore }) {
	const [entries, setEntries] = useState(() => readHistory({ editor }));

	useEffect(
		() =>
			editor.command.subscribe({
				listener: () => setEntries(readHistory({ editor })),
			}),
		[editor],
	);

	return entries;
}

/** Newest first: undone edits on top, then the applied edits, the current one first. */
function buildRows({
	history,
	redoStack,
}: {
	history: ReturnType<typeof readHistory>["history"];
	redoStack: ReturnType<typeof readHistory>["redoStack"];
}): HistoryRow[] {
	const historyLength = history.length;

	// Top row first: `position` is the distance from the current state, so the top undone row redoes one step,
	// the next two, and so on. The entry itself comes from the end of the stack, nearest first.
	const undoneRows = Array.from({ length: redoStack.length }, (_, position) => {
		const entryIndex = redoStack.length - 1 - position;
		const entry = redoStack[entryIndex];
		return {
			key: `redo-${entryIndex}`,
			label: labelFor({ command: entry.command }),
			isUndone: true,
			isCurrent: false,
			steps: stepsToRedo({ redoIndexFromNext: position }).redo,
		};
	});

	const appliedRows = history
		.map((entry, targetIndex) => {
			const position = historyLength - 1 - targetIndex;
			return {
				key: `undo-${targetIndex}`,
				label: labelFor({ command: entry.command }),
				isUndone: false,
				isCurrent: position === 0,
				steps: stepsToReach({ historyLength, targetIndex }).undo,
			};
		})
		.reverse();

	return [...undoneRows, ...appliedRows];
}

function runSteps({ steps, step }: { steps: number; step: () => void }) {
	for (let index = 0; index < steps; index += 1) {
		step();
	}
}

export function HistoryPopover({ children }: { children: ReactNode }) {
	const editor = useEditor();
	const { history, redoStack } = useHistoryEntries({ editor });
	const rows = buildRows({ history, redoStack });
	const [isSavingCopy, setIsSavingCopy] = useState(false);

	// The open project stays as it is: the copy is a separate project named after the moment it was saved.
	const saveCopy = async () => {
		setIsSavingCopy(true);
		try {
			await editor.project.saveCurrentProject();
			const activeProject = editor.project.getActive();
			const [newId] = await editor.project.duplicateProjects({
				ids: [activeProject.metadata.id],
			});
			if (!newId) {
				toast.error("Could not save a copy.");
				return;
			}
			const name = versionName({
				name: activeProject.metadata.name,
				at: new Date(),
			});
			await editor.project.renameProject({ id: newId, name });
			toast.success(`Saved as "${name}". It is on the Projects page.`);
		} finally {
			setIsSavingCopy(false);
		}
	};

	return (
		<Popover>
			{children}
			<PopoverContent sideOffset={8} className="w-60 overflow-hidden px-0">
				{rows.length === 0 ? (
					<p className="text-muted-foreground px-3 py-3 text-xs">
						No edits yet.
					</p>
				) : (
					<ScrollArea className="max-h-64 px-1 py-1">
						{rows.map((row) => (
							<Button
								key={row.key}
								variant="ghost"
								size="sm"
								className={cn(
									"w-full justify-between gap-2 px-2",
									row.isUndone && "text-muted-foreground opacity-50",
								)}
								onClick={() =>
									runSteps({
										steps: row.steps,
										step: row.isUndone
											? () => editor.command.redo()
											: () => editor.command.undo(),
									})
								}
							>
								<span className="truncate">{row.label}</span>
								{row.isCurrent && (
									<span className="text-muted-foreground shrink-0 text-xs">
										Now
									</span>
								)}
							</Button>
						))}
					</ScrollArea>
				)}
				<div className="border-border border-t p-2">
					<Button
						size="sm"
						className="w-full"
						disabled={isSavingCopy}
						onClick={() => void saveCopy()}
					>
						Save a copy of this version
					</Button>
				</div>
			</PopoverContent>
		</Popover>
	);
}
