"use client";

import { useEffect, useState } from "react";
import { useTimelineStore } from "@/timeline/timeline-store";
import { useActionHandler } from "@/actions/use-action-handler";
import { useEditor } from "@/editor/use-editor";
import { useElementSelection } from "@/timeline/hooks/element/use-element-selection";
import {
	addMediaTime,
	maxMediaTime,
	mediaTime,
	mediaTimeFromSeconds,
	minMediaTime,
	subMediaTime,
	TICKS_PER_SECOND,
	ZERO_MEDIA_TIME,
} from "@/wasm";
import { useKeyframeSelection } from "@/timeline/hooks/element/use-keyframe-selection";
import { getElementsAtTime, hasMediaId, isRetimableElement } from "@/timeline";
import { clipEdges, clipEdgeJumpTarget } from "@/timeline/clip-edges";
import { bookmarkJumpTarget } from "@/timeline/bookmarks/jump";
import { cancelInteraction } from "@/editor/cancel-interaction";
import { invokeAction } from "@/actions";
import { canToggleSourceAudio } from "@/timeline/audio-separation";
import {
	activateScope,
	clearActiveScope,
	type ScopeEntry,
} from "@/selection/scope";
import { useCommittedRef } from "@/hooks/use-committed-ref";
import { toast } from "sonner";
import { BatchCommand } from "@/commands";
import { AddMediaAssetCommand } from "@/commands/media";
import { FreezeFrameCommand } from "@/commands/timeline";
import { ExtendShotCommand } from "@/commands/timeline/element/extend-shot";
import { buildElementFromMedia } from "@/timeline/element-utils";
import {
	FREEZE_REFUSALS,
	freezeTicksFor,
	loadFreezeSeconds,
	planFreezeFrame,
} from "@/timeline/freeze-frame";
import { EXTEND_REFUSALS, planExtendShot } from "@/timeline/extend-shot";
import { getSourceTimeAtClipTime } from "@/retime";
import { frameRateToFloat } from "@/fps/utils";
import { grabVideoFrame } from "@/media/freeze-frame-grab";
import { processMediaAssets } from "@/media/processing";
import { usePreviewStore } from "@/preview/preview-store";

export function useEditorActions() {
	const editor = useEditor();
	const { selectedElements, setElementSelection } = useElementSelection();
	const { selectedKeyframes, clearKeyframeSelection } = useKeyframeSelection();
	const selectedMaskPointSelection = useEditor((e) =>
		e.selection.getSelectedMaskPointSelection(),
	);
	const toggleSnapping = useTimelineStore((s) => s.toggleSnapping);
	const rippleEditingEnabled = useTimelineStore((s) => s.rippleEditingEnabled);
	const toggleRippleEditing = useTimelineStore((s) => s.toggleRippleEditing);
	const setCanvasTool = usePreviewStore((s) => s.setCanvasTool);
	const toggleSnapToAxis = usePreviewStore((s) => s.toggleSnapToAxis);
	const hasTimelineSelection =
		selectedElements.length > 0 ||
		selectedKeyframes.length > 0 ||
		selectedMaskPointSelection !== null;
	const hasTimelineSelectionRef = useCommittedRef(hasTimelineSelection);
	const clearTimelineSelectionRef = useCommittedRef(() => {
		editor.selection.clearSelection();
	});
	const clearTimelineActiveSelectionRef = useCommittedRef(() => {
		editor.selection.clearMostSpecificSelection();
	});
	const [timelineScope] = useState<ScopeEntry>(() => ({
		hasSelection: () => hasTimelineSelectionRef.current,
		clear: () => {
			clearTimelineSelectionRef.current();
		},
		clearActive: () => {
			clearTimelineActiveSelectionRef.current();
		},
	}));

	useEffect(() => {
		if (!hasTimelineSelection) {
			return;
		}

		return activateScope({ entry: timelineScope });
	}, [hasTimelineSelection, timelineScope]);

	useActionHandler(
		"toggle-play",
		() => {
			editor.playback.toggle();
		},
		undefined,
	);

	useActionHandler(
		"stop-playback",
		() => {
			if (editor.playback.getIsPlaying()) {
				editor.playback.toggle();
			}
			editor.playback.seek({ time: ZERO_MEDIA_TIME });
		},
		undefined,
	);

	useActionHandler(
		"seek-forward",
		(args) => {
			const seconds = args?.seconds ?? 1;
			const delta = mediaTimeFromSeconds({ seconds });
			editor.playback.seek({
				time: minMediaTime({
					a: editor.timeline.getTotalDuration(),
					b: addMediaTime({
						a: editor.playback.getCurrentTime(),
						b: delta,
					}),
				}),
			});
		},
		undefined,
	);

	useActionHandler(
		"seek-backward",
		(args) => {
			const seconds = args?.seconds ?? 1;
			const delta = mediaTimeFromSeconds({ seconds });
			editor.playback.seek({
				time: maxMediaTime({
					a: ZERO_MEDIA_TIME,
					b: subMediaTime({
						a: editor.playback.getCurrentTime(),
						b: delta,
					}),
				}),
			});
		},
		undefined,
	);

	useActionHandler(
		"frame-step-forward",
		() => {
			const fps = editor.project.getActive().settings.fps;
			const ticksPerFrame = mediaTime({
				ticks: Math.round(
					(TICKS_PER_SECOND * fps.denominator) / fps.numerator,
				),
			});
			editor.playback.seek({
				time: minMediaTime({
					a: editor.timeline.getTotalDuration(),
					b: addMediaTime({
						a: editor.playback.getCurrentTime(),
						b: ticksPerFrame,
					}),
				}),
			});
		},
		undefined,
	);

	useActionHandler(
		"frame-step-backward",
		() => {
			const fps = editor.project.getActive().settings.fps;
			const ticksPerFrame = mediaTime({
				ticks: Math.round(
					(TICKS_PER_SECOND * fps.denominator) / fps.numerator,
				),
			});
			editor.playback.seek({
				time: maxMediaTime({
					a: ZERO_MEDIA_TIME,
					b: subMediaTime({
						a: editor.playback.getCurrentTime(),
						b: ticksPerFrame,
					}),
				}),
			});
		},
		undefined,
	);

	useActionHandler(
		"jump-forward",
		(args) => {
			const seconds = args?.seconds ?? 5;
			const delta = mediaTimeFromSeconds({ seconds });
			editor.playback.seek({
				time: minMediaTime({
					a: editor.timeline.getTotalDuration(),
					b: addMediaTime({
						a: editor.playback.getCurrentTime(),
						b: delta,
					}),
				}),
			});
		},
		undefined,
	);

	useActionHandler(
		"jump-backward",
		(args) => {
			const seconds = args?.seconds ?? 5;
			const delta = mediaTimeFromSeconds({ seconds });
			editor.playback.seek({
				time: maxMediaTime({
					a: ZERO_MEDIA_TIME,
					b: subMediaTime({
						a: editor.playback.getCurrentTime(),
						b: delta,
					}),
				}),
			});
		},
		undefined,
	);

	useActionHandler(
		"goto-start",
		() => {
			editor.playback.seek({ time: ZERO_MEDIA_TIME });
		},
		undefined,
	);

	useActionHandler(
		"goto-end",
		() => {
			editor.playback.seek({ time: editor.timeline.getTotalDuration() });
		},
		undefined,
	);

	useActionHandler(
		"goto-next-clip-edge",
		() => {
			const target = clipEdgeJumpTarget({
				edges: clipEdges({ tracks: editor.scenes.getActiveScene().tracks }),
				time: editor.playback.getCurrentTime(),
				direction: "next",
			});
			if (target === undefined) return;
			editor.playback.seek({ time: mediaTime({ ticks: target }) });
		},
		undefined,
	);

	useActionHandler(
		"goto-previous-clip-edge",
		() => {
			const target = clipEdgeJumpTarget({
				edges: clipEdges({ tracks: editor.scenes.getActiveScene().tracks }),
				time: editor.playback.getCurrentTime(),
				direction: "previous",
			});
			if (target === undefined) return;
			editor.playback.seek({ time: mediaTime({ ticks: target }) });
		},
		undefined,
	);

	useActionHandler(
		"split",
		() => {
			const currentTime = editor.playback.getCurrentTime();
			const tracks = editor.scenes.getActiveScene().tracks;
			const elementsToSplit =
				selectedElements.length > 0
					? selectedElements
					: getElementsAtTime({
							tracks,
							time: currentTime,
						});

			if (elementsToSplit.length === 0) return;

			editor.timeline.splitElements({
				elements: elementsToSplit,
				splitTime: currentTime,
			});
		},
		undefined,
	);

	useActionHandler(
		"split-left",
		() => {
			const currentTime = editor.playback.getCurrentTime();
			const tracks = editor.scenes.getActiveScene().tracks;
			const elementsToSplit =
				selectedElements.length > 0
					? selectedElements
					: getElementsAtTime({
							tracks,
							time: currentTime,
						});

			if (elementsToSplit.length === 0) return;

			const rightSideElements = editor.timeline.splitElements({
				elements: elementsToSplit,
				splitTime: currentTime,
				retainSide: "right",
			});

			if (rippleEditingEnabled && rightSideElements.length > 0) {
				const firstRightElement = editor.timeline.getElementsWithTracks({
					elements: [rightSideElements[0]],
				})[0];
				if (firstRightElement) {
					editor.playback.seek({ time: firstRightElement.element.startTime });
				}
			}
		},
		undefined,
	);

	useActionHandler(
		"split-right",
		() => {
			const currentTime = editor.playback.getCurrentTime();
			const tracks = editor.scenes.getActiveScene().tracks;
			const elementsToSplit =
				selectedElements.length > 0
					? selectedElements
					: getElementsAtTime({
							tracks,
							time: currentTime,
						});

			if (elementsToSplit.length === 0) return;

			editor.timeline.splitElements({
				elements: elementsToSplit,
				splitTime: currentTime,
				retainSide: "left",
			});
		},
		undefined,
	);

	useActionHandler(
		"delete-selected",
		() => {
			switch (editor.selection.getActiveSelectionKind()) {
				case "mask-points":
					if (!selectedMaskPointSelection) {
						return;
					}
					editor.timeline.deleteFreeformPathMaskPoints({
						trackId: selectedMaskPointSelection.trackId,
						elementId: selectedMaskPointSelection.elementId,
						maskId: selectedMaskPointSelection.maskId,
						pointIds: selectedMaskPointSelection.pointIds,
					});
					return;
				case "keyframes":
					if (selectedKeyframes.length === 0) {
						return;
					}
					editor.timeline.removeKeyframes({ keyframes: selectedKeyframes });
					clearKeyframeSelection();
					return;
				case "elements":
					if (selectedElements.length === 0) {
						return;
					}
					editor.timeline.deleteElements({
						elements: selectedElements,
					});
					return;
				default:
					return;
			}
		},
		undefined,
	);

	useActionHandler(
		"cut-selected",
		() => {
			editor.clipboard.copy();
			switch (editor.selection.getActiveSelectionKind()) {
				case "mask-points":
					if (!selectedMaskPointSelection) {
						return;
					}
					editor.timeline.deleteFreeformPathMaskPoints({
						trackId: selectedMaskPointSelection.trackId,
						elementId: selectedMaskPointSelection.elementId,
						maskId: selectedMaskPointSelection.maskId,
						pointIds: selectedMaskPointSelection.pointIds,
					});
					return;
				case "keyframes":
					if (selectedKeyframes.length === 0) {
						return;
					}
					editor.timeline.removeKeyframes({ keyframes: selectedKeyframes });
					clearKeyframeSelection();
					return;
				case "elements":
					if (selectedElements.length === 0) {
						return;
					}
					editor.timeline.deleteElements({
						elements: selectedElements,
					});
					return;
				default:
					return;
			}
		},
		undefined,
	);

	useActionHandler(
		"toggle-source-audio",
		() => {
			if (selectedElements.length !== 1) {
				return;
			}

			const selectedElement = editor.timeline.getElementsWithTracks({
				elements: selectedElements,
			})[0];
			if (!selectedElement) {
				return;
			}

			const mediaAsset = (() => {
				const { element } = selectedElement;
				if (!hasMediaId(element)) {
					return null;
				}

				return (
					editor.media
						.getAssets()
						.find((asset) => asset.id === element.mediaId) ?? null
				);
			})();
			if (!canToggleSourceAudio(selectedElement.element, mediaAsset)) {
				return;
			}

			editor.timeline.toggleSourceAudioSeparation({
				trackId: selectedElement.track.id,
				elementId: selectedElement.element.id,
			});
		},
		undefined,
	);

	useActionHandler(
		"select-all",
		() => {
			const scene = editor.scenes.getActiveScene();
			const allElements = [
				...scene.tracks.overlay,
				scene.tracks.main,
				...scene.tracks.audio,
			].flatMap((track) =>
				track.elements.map((element) => ({
					trackId: track.id,
					elementId: element.id,
				})),
			);
			setElementSelection({ elements: allElements });
		},
		undefined,
	);

	useActionHandler(
		"cancel-interaction",
		() => {
			if (!cancelInteraction()) {
				invokeAction("deselect-all");
			}
		},
		undefined,
	);

	useActionHandler(
		"canvas-tool-move",
		() => {
			setCanvasTool({ tool: "move" });
		},
		undefined,
	);

	useActionHandler(
		"canvas-tool-hand",
		() => {
			setCanvasTool({ tool: "hand" });
		},
		undefined,
	);

	useActionHandler(
		"toggle-preview-axis",
		() => {
			toggleSnapToAxis();
		},
		undefined,
	);

	useActionHandler(
		"deselect-all",
		() => {
			if (!clearActiveScope()) {
				editor.selection.clearMostSpecificSelection();
			}
		},
		undefined,
	);

	useActionHandler(
		"duplicate-selected",
		() => {
			editor.timeline.duplicateElements({
				elements: selectedElements,
			});
		},
		undefined,
	);

	useActionHandler(
		"freeze-frame",
		() => {
			void (async () => {
				if (selectedElements.length !== 1) {
					toast.error(FREEZE_REFUSALS["no-selection"]);
					return;
				}

				const selected = editor.timeline.getElementsWithTracks({
					elements: selectedElements,
				})[0];
				if (!selected) {
					toast.error(FREEZE_REFUSALS["no-selection"]);
					return;
				}

				const { element, track } = selected;
				const plan = planFreezeFrame({
					element,
					playheadTime: editor.playback.getCurrentTime(),
				});
				if (!plan.ok) {
					toast.error(FREEZE_REFUSALS[plan.reason]);
					return;
				}

				try {
					const mediaAsset = hasMediaId(element)
						? (editor.media
								.getAssets()
								.find((asset) => asset.id === element.mediaId) ?? null)
						: null;
					if (!mediaAsset) {
						toast.error("The media for this clip is not available.");
						return;
					}

					const stillFile = await grabVideoFrame({
						file: mediaAsset.file,
						seconds: plan.sourceSeconds,
					});
					const [processed] = await processMediaAssets({
						files: [stillFile],
					});
					if (!processed) {
						toast.error("That frame could not be read");
						return;
					}

					const project = editor.project.getActive();
					const addMediaCmd = new AddMediaAssetCommand({
						projectId: project.metadata.id,
						asset: processed,
					});
					const splitTime = mediaTime({ ticks: plan.splitTime });
					const imageElement = buildElementFromMedia({
						mediaId: addMediaCmd.getAssetId(),
						mediaType: "image",
						name: "Freeze frame",
						duration: mediaTime({
							ticks: freezeTicksFor({ seconds: loadFreezeSeconds() }),
						}),
						startTime: splitTime,
					});

					editor.command.execute({
						command: new BatchCommand([
							addMediaCmd,
							new FreezeFrameCommand({
								trackId: track.id,
								elementId: element.id,
								splitTime,
								imageElement,
							}),
						]),
					});
				} catch (error) {
					toast.error(
						error instanceof Error
							? error.message
							: "That frame could not be read",
					);
				}
			})();
		},
		undefined,
	);

	useActionHandler(
		"extend-shot",
		() => {
			void (async () => {
				if (selectedElements.length !== 1) {
					toast.error(EXTEND_REFUSALS["no-selection"]);
					return;
				}

				const selected = editor.timeline.getElementsWithTracks({
					elements: selectedElements,
				})[0];
				if (!selected) {
					toast.error(EXTEND_REFUSALS["no-selection"]);
					return;
				}

				const { element, track } = selected;
				const plan = planExtendShot({
					element,
					fps: frameRateToFloat(editor.project.getActive().settings.fps),
				});
				if (!plan.ok) {
					toast.error(EXTEND_REFUSALS[plan.reason]);
					return;
				}

				try {
					const mediaAsset = hasMediaId(element)
						? (editor.media
								.getAssets()
								.find((asset) => asset.id === element.mediaId) ?? null)
						: null;
					if (!mediaAsset) {
						toast.error("The media for this clip is not available.");
						return;
					}

					const clipTime = plan.frameTime - element.startTime;
					const sourceSeconds =
						(element.trimStart +
							getSourceTimeAtClipTime({
								clipTime,
								retime: isRetimableElement(element)
									? element.retime
									: undefined,
							})) /
						TICKS_PER_SECOND;

					const stillFile = await grabVideoFrame({
						file: mediaAsset.file,
						seconds: sourceSeconds,
					});
					const [processed] = await processMediaAssets({
						files: [stillFile],
					});
					if (!processed) {
						toast.error("That frame could not be read");
						return;
					}

					const project = editor.project.getActive();
					const addMediaCmd = new AddMediaAssetCommand({
						projectId: project.metadata.id,
						asset: processed,
					});
					const seconds = loadFreezeSeconds();
					const imageElement = buildElementFromMedia({
						mediaId: addMediaCmd.getAssetId(),
						mediaType: "image",
						name: "Extend",
						duration: mediaTime({
							ticks: freezeTicksFor({ seconds }),
						}),
						startTime: plan.insertAt,
					});

					editor.command.execute({
						command: new BatchCommand([
							addMediaCmd,
							new ExtendShotCommand({
								trackId: track.id,
								elementId: element.id,
								imageElement,
							}),
						]),
					});
					toast.success(`Extended by ${seconds} s`);
				} catch (error) {
					toast.error(
						error instanceof Error
							? error.message
							: "That frame could not be read",
					);
				}
			})();
		},
		undefined,
	);

	useActionHandler(
		"toggle-elements-muted-selected",
		() => {
			editor.timeline.toggleElementsMuted({ elements: selectedElements });
		},
		undefined,
	);

	useActionHandler(
		"toggle-elements-visibility-selected",
		() => {
			editor.timeline.toggleElementsVisibility({ elements: selectedElements });
		},
		undefined,
	);

	useActionHandler(
		"toggle-bookmark",
		() => {
			editor.scenes.toggleBookmark({ time: editor.playback.getCurrentTime() });
		},
		undefined,
	);

	useActionHandler(
		"goto-next-bookmark",
		() => {
			const target = bookmarkJumpTarget({
				times: editor.scenes
					.getActiveScene()
					.bookmarks.map((bookmark) => bookmark.time),
				currentTicks: editor.playback.getCurrentTime(),
				direction: "next",
			});
			if (target === null) return;
			editor.playback.seek({ time: mediaTime({ ticks: target }) });
		},
		undefined,
	);

	useActionHandler(
		"goto-previous-bookmark",
		() => {
			const target = bookmarkJumpTarget({
				times: editor.scenes
					.getActiveScene()
					.bookmarks.map((bookmark) => bookmark.time),
				currentTicks: editor.playback.getCurrentTime(),
				direction: "previous",
			});
			if (target === null) return;
			editor.playback.seek({ time: mediaTime({ ticks: target }) });
		},
		undefined,
	);

	useActionHandler(
		"copy-selected",
		() => {
			editor.clipboard.copy();
		},
		undefined,
	);

	useActionHandler(
		"paste-copied",
		() => {
			editor.clipboard.paste();
		},
		undefined,
	);

	useActionHandler(
		"toggle-snapping",
		() => {
			toggleSnapping();
		},
		undefined,
	);

	useActionHandler(
		"toggle-ripple-editing",
		() => {
			toggleRippleEditing();
		},
		undefined,
	);

	useActionHandler(
		"undo",
		() => {
			editor.command.undo();
		},
		undefined,
	);

	useActionHandler(
		"redo",
		() => {
			editor.command.redo();
		},
		undefined,
	);

	// todo: potnetially unify these two actions:
	useActionHandler(
		"remove-media-asset",
		(args) => {
			if (!args) return;
			editor.media.removeMediaAsset({
				projectId: args.projectId,
				id: args.assetId,
			});
		},
		undefined,
	);

	useActionHandler(
		"remove-media-assets",
		(args) => {
			if (!args) return;
			editor.media.removeMediaAssets({
				projectId: args.projectId,
				ids: args.assetIds,
			});
		},
		undefined,
	);
}
