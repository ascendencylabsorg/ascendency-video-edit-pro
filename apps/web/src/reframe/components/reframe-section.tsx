"use client";

import { useRef, useState } from "react";
import { toast } from "sonner";
import { useEditor } from "@/editor/use-editor";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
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
import { reframeClip } from "@/reframe/reframe-clip";
import type { ReframeAspect } from "@/reframe/path";
import type { VideoElement } from "@/timeline";

const ASPECT_OPTIONS: { value: ReframeAspect; label: string }[] = [
	{ value: "9:16", label: "9:16 — vertical" },
	{ value: "1:1", label: "1:1 — square" },
	{ value: "4:5", label: "4:5 — portrait" },
];

/**
 * Auto reframe controls: pick the target aspect, optionally resize the canvas,
 * and follow the subject. Errors surface as toasts; Cancel aborts the analysis.
 */
export function ReframeSection({
	element,
	trackId,
}: {
	element: VideoElement;
	trackId: string;
}) {
	const editor = useEditor();
	const [aspect, setAspect] = useState<ReframeAspect>("9:16");
	const [changeCanvas, setChangeCanvas] = useState(true);
	const [busy, setBusy] = useState(false);
	const [progress, setProgress] = useState(0);
	const controllerRef = useRef<AbortController | null>(null);

	const run = async () => {
		const controller = new AbortController();
		controllerRef.current = controller;
		setBusy(true);
		setProgress(0);
		try {
			const result = await reframeClip({
				editor,
				trackId,
				elementId: element.id,
				aspect,
				changeCanvas,
				signal: controller.signal,
				onProgress: setProgress,
			});
			toast.success(
				changeCanvas
					? `Reframed ${result.samples} samples and changed the canvas`
					: `Reframed ${result.samples} samples`,
			);
		} catch (error) {
			if (error instanceof DOMException && error.name === "AbortError") {
				toast.info("Auto reframe cancelled");
				return;
			}
			toast.error("Could not auto reframe this clip", {
				description: error instanceof Error ? error.message : undefined,
			});
			console.error(error);
		} finally {
			controllerRef.current = null;
			setBusy(false);
		}
	};

	const cancel = () => controllerRef.current?.abort();

	return (
		<Section collapsible sectionKey={`${element.id}:auto-reframe`}>
			<SectionHeader>
				<SectionTitle>Auto reframe</SectionTitle>
			</SectionHeader>
			<SectionContent>
				<SectionFields>
					<p className="text-muted-foreground text-xs">
						Follows the subject and pans the crop to keep it in frame.
					</p>
					<SectionField label="Aspect">
						<Select
							value={aspect}
							onValueChange={(value) => {
								const option = ASPECT_OPTIONS.find(
									(candidate) => candidate.value === value,
								);
								if (option) setAspect(option.value);
							}}
						>
							<SelectTrigger className="w-full">
								<SelectValue />
							</SelectTrigger>
							<SelectContent>
								{ASPECT_OPTIONS.map((option) => (
									<SelectItem key={option.value} value={option.value}>
										{option.label}
									</SelectItem>
								))}
							</SelectContent>
						</Select>
					</SectionField>
					<div className="flex items-center gap-2">
						<Checkbox
							id={`${element.id}-change-canvas`}
							checked={changeCanvas}
							onCheckedChange={(checked) => setChangeCanvas(checked === true)}
						/>
						<Label
							htmlFor={`${element.id}-change-canvas`}
							className="text-sm font-normal"
						>
							Also change the canvas
						</Label>
					</div>
					<div className="flex items-center gap-2">
						<Button
							variant="secondary"
							size="sm"
							disabled={busy}
							onClick={() => void run()}
						>
							{busy
								? `Reframing… ${Math.round(progress * 100)}%`
								: "Auto reframe"}
						</Button>
						{busy && (
							<Button variant="ghost" size="sm" onClick={cancel}>
								Cancel
							</Button>
						)}
					</div>
				</SectionFields>
			</SectionContent>
		</Section>
	);
}
