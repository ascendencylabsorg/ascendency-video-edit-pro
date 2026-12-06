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
import {
	reframeClip,
	removeCameraTracking,
	trackCamera,
} from "@/reframe/reframe-clip";
import type { CameraTarget, ReframeAspect } from "@/reframe/path";
import { trackClipJob } from "@/timeline/clip-jobs";
import type { VideoElement } from "@/timeline";

const ASPECT_OPTIONS: { value: ReframeAspect; label: string }[] = [
	{ value: "9:16", label: "9:16 — vertical" },
	{ value: "1:1", label: "1:1 — square" },
	{ value: "4:5", label: "4:5 — portrait" },
];

const TARGET_OPTIONS: { value: CameraTarget; label: string }[] = [
	{ value: "head", label: "Head" },
	{ value: "body", label: "Body" },
];

function trackedTargetOf({
	element,
}: {
	element: VideoElement;
}): CameraTarget | null {
	const value = element.params.cameraTracking;
	return value === "head" || value === "body" ? value : null;
}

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
	const [target, setTarget] = useState<CameraTarget>("head");
	const [busy, setBusy] = useState(false);
	const [tracking, setTracking] = useState(false);
	const [progress, setProgress] = useState(0);
	const [trackProgress, setTrackProgress] = useState(0);
	const controllerRef = useRef<AbortController | null>(null);
	const trackControllerRef = useRef<AbortController | null>(null);
	const trackedTarget = trackedTargetOf({ element });

	const run = async () => {
		const controller = new AbortController();
		controllerRef.current = controller;
		setBusy(true);
		setProgress(0);
		const job = trackClipJob({ elementId: element.id, label: "Reframing" });
		try {
			const result = await reframeClip({
				editor,
				trackId,
				elementId: element.id,
				aspect,
				changeCanvas,
				signal: controller.signal,
				onProgress: (fraction) => {
					setProgress(fraction);
					job.onProgress(fraction);
				},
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
			job.end();
			controllerRef.current = null;
			setBusy(false);
		}
	};

	const cancel = () => controllerRef.current?.abort();

	const track = async () => {
		const controller = new AbortController();
		trackControllerRef.current = controller;
		setTracking(true);
		setTrackProgress(0);
		try {
			await trackCamera({
				editor,
				trackId,
				elementId: element.id,
				target,
				signal: controller.signal,
				onProgress: setTrackProgress,
			});
			toast.success("Camera tracking applied");
		} catch (error) {
			if (error instanceof DOMException && error.name === "AbortError") {
				toast.info("Camera tracking cancelled");
				return;
			}
			toast.error("Could not track this clip", {
				description: error instanceof Error ? error.message : undefined,
			});
			console.error(error);
		} finally {
			trackControllerRef.current = null;
			setTracking(false);
		}
	};

	const cancelTrack = () => trackControllerRef.current?.abort();

	const removeTracking = () => {
		try {
			if (
				removeCameraTracking({
					editor,
					trackId,
					elementId: element.id,
				})
			) {
				toast.success("Camera tracking removed");
			}
		} catch (error) {
			toast.error("Could not remove camera tracking.", {
				description: error instanceof Error ? error.message : undefined,
			});
			console.error(error);
		}
	};

	return (
		<>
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
			<Section collapsible sectionKey={`${element.id}:camera-tracking`}>
				<SectionHeader>
					<SectionTitle>Camera tracking</SectionTitle>
				</SectionHeader>
				<SectionContent>
					<SectionFields>
						<p className="text-muted-foreground text-xs">
							Follows the head or body and holds it at the centre with a fixed
							zoom.
						</p>
						<SectionField label="Target">
							<div className="grid grid-cols-2 gap-1">
								{TARGET_OPTIONS.map((option) => (
									<Button
										key={option.value}
										variant={target === option.value ? "secondary" : "ghost"}
										size="sm"
										aria-pressed={target === option.value}
										disabled={tracking}
										onClick={() => setTarget(option.value)}
									>
										{option.label}
									</Button>
								))}
							</div>
						</SectionField>
						<div className="flex items-center gap-2">
							<Button
								variant="secondary"
								size="sm"
								disabled={tracking}
								onClick={() => void track()}
							>
								{tracking
									? `Tracking… ${Math.round(trackProgress * 100)}%`
									: "Track"}
							</Button>
							{tracking && (
								<Button variant="ghost" size="sm" onClick={cancelTrack}>
									Cancel
								</Button>
							)}
							{trackedTarget && (
								<Button
									variant="ghost"
									size="sm"
									disabled={tracking}
									onClick={removeTracking}
								>
									Remove tracking
								</Button>
							)}
						</div>
					</SectionFields>
				</SectionContent>
			</Section>
		</>
	);
}
