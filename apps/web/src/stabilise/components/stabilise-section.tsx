"use client";

import { useRef, useState } from "react";
import { toast } from "sonner";
import { useEditor } from "@/editor/use-editor";
import { Button } from "@/components/ui/button";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import {
	Section,
	SectionContent,
	SectionField,
	SectionFields,
	SectionHeader,
	SectionTitle,
} from "@/components/section";
import { removeStabilisation, stabiliseClip } from "@/stabilise/stabilise-clip";
import type { StabiliseLevel } from "@/stabilise/motion";
import { useClipJobsStore } from "@/timeline/clip-jobs";
import type { VideoElement } from "@/timeline";

const LEVEL_OPTIONS: Array<{ value: StabiliseLevel; label: string }> = [
	{ value: "recommended", label: "Recommended" },
	{ value: "smooth", label: "Smooth" },
	{ value: "most-stable", label: "Most stable" },
];

function levelOf({ value }: { value: string }): StabiliseLevel {
	return (
		LEVEL_OPTIONS.find((option) => option.value === value)?.value ??
		"recommended"
	);
}

export function StabiliseSection({
	element,
	trackId,
}: {
	element: VideoElement;
	trackId: string;
}) {
	const editor = useEditor();
	const [level, setLevel] = useState<StabiliseLevel>("recommended");
	const [busy, setBusy] = useState(false);
	const [progress, setProgress] = useState(0);
	const abortRef = useRef<AbortController | null>(null);
	const startJob = useClipJobsStore((s) => s.startJob);
	const setJobProgress = useClipJobsStore((s) => s.setJobProgress);
	const endJob = useClipJobsStore((s) => s.endJob);

	const run = async () => {
		const controller = new AbortController();
		abortRef.current = controller;
		setBusy(true);
		setProgress(0);
		startJob({ elementId: element.id, label: "Stabilising" });
		try {
			const result = await stabiliseClip({
				editor,
				trackId,
				elementId: element.id,
				level,
				signal: controller.signal,
				onProgress: (fraction) => {
					setProgress(fraction);
					setJobProgress({ elementId: element.id, progress: fraction });
				},
			});
			toast.success(
				`Stabilised ${result.frames} frames at ${Math.round(result.zoom * 100)}% zoom`,
			);
		} catch (error) {
			if (controller.signal.aborted) {
				toast.info("Stabilising cancelled.");
				return;
			}
			toast.error("Could not stabilise this clip.");
			console.error(error);
		} finally {
			endJob({ elementId: element.id });
			abortRef.current = null;
			setBusy(false);
		}
	};

	const remove = () => {
		try {
			if (
				!removeStabilisation({
					editor,
					trackId,
					elementId: element.id,
				})
			) {
				toast.info("This clip is not stabilised.");
				return;
			}
			toast.success("Removed stabilisation");
		} catch (error) {
			toast.error("Could not remove stabilisation.");
			console.error(error);
		}
	};

	return (
		<Section collapsible sectionKey={`${element.id}:stabilise`}>
			<SectionHeader>
				<SectionTitle>Stabilise</SectionTitle>
			</SectionHeader>
			<SectionContent>
				<SectionFields>
					<p className="text-muted-foreground text-xs">
						Follows the camera shake in this clip, smooths it out and zooms just
						enough to hide the edges.
					</p>
					<SectionField label="Strength">
						<Select
							value={level}
							onValueChange={(choice) => setLevel(levelOf({ value: choice }))}
						>
							<SelectTrigger className="w-full">
								<SelectValue />
							</SelectTrigger>
							<SelectContent>
								{LEVEL_OPTIONS.map((option) => (
									<SelectItem key={option.value} value={option.value}>
										{option.label}
									</SelectItem>
								))}
							</SelectContent>
						</Select>
					</SectionField>
					<div className="flex items-center gap-2">
						<Button
							variant="secondary"
							size="sm"
							disabled={busy}
							onClick={() => void run()}
						>
							{busy
								? `Stabilising… ${Math.round(progress * 100)}%`
								: "Stabilise"}
						</Button>
						{busy && (
							<Button
								variant="ghost"
								size="sm"
								onClick={() => abortRef.current?.abort()}
							>
								Cancel
							</Button>
						)}
						<Button variant="ghost" size="sm" disabled={busy} onClick={remove}>
							Remove
						</Button>
					</div>
				</SectionFields>
			</SectionContent>
		</Section>
	);
}
