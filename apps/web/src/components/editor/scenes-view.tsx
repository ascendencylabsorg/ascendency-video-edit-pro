"use client";

import {
	Sheet,
	SheetContent,
	SheetDescription,
	SheetHeader,
	SheetTitle,
	SheetTrigger,
} from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Check, FileUp, ListCheck, Trash2 } from "lucide-react";
import { cn } from "@/utils/ui";
import { useRef, useState } from "react";
import {
	Dialog,
	DialogContent,
	DialogHeader,
	DialogTitle,
	DialogDescription,
	DialogFooter,
	DialogTrigger,
} from "@/components/ui/dialog";
import { canDeleteScene, getMainScene } from "@/timeline/scenes";
import { toast } from "sonner";
import { useEditor } from "@/editor/use-editor";
import { ImportSceneCommand } from "@/commands/scene";
import {
	importTimelineFileText,
	kindFromFileName,
	MAX_TIMELINE_FILE_BYTES,
} from "@/interchange/import-timeline-file";
import { generateUUID } from "@/utils/id";

export function ScenesView({ children }: { children: React.ReactNode }) {
	const editor = useEditor();
	const scenes = editor.scenes.getScenes();
	const currentScene = editor.scenes.getActiveScene();
	const [isSelectMode, setIsSelectMode] = useState(false);
	const [selectedScenes, setSelectedScenes] = useState<Set<string>>(new Set());
	const fileInputRef = useRef<HTMLInputElement>(null);

	const handleSceneSwitch = async (sceneId: string) => {
		if (isSelectMode) {
			toggleSceneSelection({ sceneId });
			return;
		}

		try {
			await editor.scenes.switchToScene({ sceneId });
		} catch (error) {
			console.error("Failed to switch scene:", error);
		}
	};

	const toggleSceneSelection = ({ sceneId }: { sceneId: string }) => {
		setSelectedScenes((prev) => {
			const newSet = new Set(prev);
			if (newSet.has(sceneId)) {
				newSet.delete(sceneId);
			} else {
				newSet.add(sceneId);
			}
			return newSet;
		});
	};

	const handleSelectMode = () => {
		setIsSelectMode(!isSelectMode);
		setSelectedScenes(new Set());
	};

	const handleImportFile = async (
		event: React.ChangeEvent<HTMLInputElement>,
	) => {
		const file = event.target.files?.[0];
		event.target.value = "";
		if (!file) {
			return;
		}

		const kind = kindFromFileName({ name: file.name });
		if (!kind) {
			toast.error("Choose an .otio or .fcpxml file.");
			return;
		}
		if (file.size > MAX_TIMELINE_FILE_BYTES) {
			toast.error("File is too large to import.");
			return;
		}

		try {
			const text = await file.text();
			const result = importTimelineFileText({
				text,
				kind,
				fileName: file.name,
				mediaAssets: editor.media
					.getAssets()
					.map(({ id, name, type }) => ({ id, name, type })),
				makeId: generateUUID,
			});

			if (!result.ok) {
				toast.error(result.error);
				return;
			}

			editor.command.execute({
				command: new ImportSceneCommand({ scene: result.scene }),
			});

			const { unmatched, warnings } = result;
			if (unmatched.length === 0 && warnings.length === 0) {
				toast.success(`Imported "${result.scene.name}"`);
				return;
			}
			const notes = warnings.length + (unmatched.length ? 1 : 0);
			toast.warning(
				`Imported "${result.scene.name}" with ${notes} note${notes === 1 ? "" : "s"}`,
				{
					description: [
						...(unmatched.length
							? [
									`${unmatched.length} media file${unmatched.length === 1 ? "" : "s"} not found in this project.`,
								]
							: []),
						...warnings,
					]
						.slice(0, 3)
						.join(" "),
				},
			);
		} catch (error) {
			toast.error("Could not import this file.");
			console.error(error);
		}
	};

	const handleDeleteSelected = async () => {
		for (const sceneId of selectedScenes) {
			const scene = scenes.find((scene) => scene.id === sceneId);
			if (!scene) {
				continue;
			}

			const { canDelete, reason } = canDeleteScene({ scene });
			if (!canDelete) {
				toast.error(reason || "Failed to delete scene");
				continue;
			}

			try {
				await editor.scenes.deleteScene({ sceneId });
			} catch (error) {
				console.error("Failed to delete scene:", error);
			}
		}
		setSelectedScenes(new Set());
		setIsSelectMode(false);
	};

	const isMainSceneSelected = (() => {
		const mainScene = getMainScene({ scenes });
		return Boolean(mainScene?.id && selectedScenes.has(mainScene.id));
	})();

	return (
		<Sheet>
			<SheetTrigger asChild>{children}</SheetTrigger>
			<SheetContent>
				<SheetHeader>
					<SheetTitle>
						{isSelectMode ? `Select scenes (${selectedScenes.size})` : "Scenes"}
					</SheetTitle>
					<SheetDescription>
						{isSelectMode
							? "Select scenes to delete"
							: "Switch between scenes in your project"}
					</SheetDescription>
				</SheetHeader>
				<div className="flex flex-col gap-4 py-4">
					<div className="flex items-center gap-2">
						<Button
							className="rounded-md"
							variant={isSelectMode ? "default" : "outline"}
							size="sm"
							onClick={handleSelectMode}
						>
							<ListCheck />
							{isSelectMode ? "Cancel" : "Select"}
						</Button>
						{isSelectMode && (
							<DeleteDialog
								count={selectedScenes.size}
								onDelete={handleDeleteSelected}
								disabled={isMainSceneSelected}
								trigger={
									<Button
										className="rounded-md"
										variant="destructive"
										disabled={isMainSceneSelected}
										size="sm"
									>
										<Trash2 />
										Delete ({selectedScenes.size})
									</Button>
								}
							/>
						)}
						{!isSelectMode && (
							<>
								<Button
									className="rounded-md"
									variant="outline"
									size="sm"
									onClick={() => fileInputRef.current?.click()}
								>
									<FileUp />
									Import timeline
								</Button>
								<input
									ref={fileInputRef}
									type="file"
									accept=".otio,.fcpxml,.xml,.edl"
									className="hidden"
									onChange={handleImportFile}
								/>
							</>
						)}
					</div>
					{scenes.length === 0 ? (
						<div className="text-muted-foreground text-sm">
							No scenes available
						</div>
					) : (
						<div className="space-y-2">
							{scenes.map((scene) => (
								<Button
									key={scene.id}
									variant="outline"
									className={cn(
										"w-full justify-between font-normal",
										currentScene?.id === scene.id &&
											!isSelectMode &&
											"border-primary !text-primary",
										isSelectMode &&
											selectedScenes.has(scene.id) &&
											"bg-accent border-foreground/30",
									)}
									onClick={() => handleSceneSwitch(scene.id)}
								>
									<span>{scene.name}</span>
									<div className="flex items-center gap-2">
										{((isSelectMode && selectedScenes.has(scene.id)) ||
											(!isSelectMode && currentScene?.id === scene.id)) && (
											<Check className="size-4" />
										)}
									</div>
								</Button>
							))}
						</div>
					)}
				</div>
			</SheetContent>
		</Sheet>
	);
}

function DeleteDialog({
	count,
	onDelete,
	disabled,
	trigger,
}: {
	count: number;
	onDelete: () => void;
	disabled?: boolean;
	trigger: React.ReactNode;
}) {
	const [open, setOpen] = useState(false);

	const handleDelete = () => {
		onDelete();
		setOpen(false);
	};

	return (
		<Dialog open={open} onOpenChange={setOpen}>
			<DialogTrigger asChild>{trigger}</DialogTrigger>
			<DialogContent>
				<DialogHeader>
					<DialogTitle>Delete Scenes</DialogTitle>
					<DialogDescription>
						Are you sure you want to delete {count} scene
						{count === 1 ? "" : "s"}? This action cannot be undone.
					</DialogDescription>
				</DialogHeader>
				<DialogFooter>
					<Button variant="outline" onClick={() => setOpen(false)}>
						Cancel
					</Button>
					<Button
						variant="destructive"
						onClick={handleDelete}
						disabled={disabled}
					>
						Delete
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
