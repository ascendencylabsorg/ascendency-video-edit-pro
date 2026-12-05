import { create } from "zustand";
import { persist } from "zustand/middleware";
import { isGuideId, type GuideId } from "@/guides";
import { DEFAULT_GRID_CONFIG } from "@/guides/grid";
import type { GridConfig } from "@/guides/types";
import type { CanvasTool } from "@/preview/canvas-tool";

type PreviewOverlaysState = Record<string, boolean>;

interface PersistedPreviewState {
	activeGuide?: string | null;
	layoutGuide?: {
		platform?: string | null;
	};
	overlays?: PreviewOverlaysState;
	gridConfig?: GridConfig;
	snapToAxis?: boolean;
}

interface PreviewState {
	activeGuide: GuideId | null;
	overlays: PreviewOverlaysState;
	gridConfig: GridConfig;
	showOriginal: boolean;
	canvasTool: CanvasTool;
	snapToAxis: boolean;
	wipe: number | null;
	toggleGuide: (guideId: GuideId) => void;
	setGridConfig: (config: Partial<GridConfig>) => void;
	setShowOriginal: ({ value }: { value: boolean }) => void;
	setCanvasTool: ({ tool }: { tool: CanvasTool }) => void;
	setWipe: ({ value }: { value: number | null }) => void;
	toggleSnapToAxis: () => void;
	setOverlayVisibility: ({
		overlayId,
		isVisible,
	}: {
		overlayId: string;
		isVisible: boolean;
	}) => void;
	toggleOverlayVisibility: ({ overlayId }: { overlayId: string }) => void;
}

const DEFAULT_PREVIEW_OVERLAYS: PreviewOverlaysState = {};

function getPersistedActiveGuide(
	state: PersistedPreviewState | undefined,
): GuideId | null {
	const persistedGuide =
		state?.activeGuide ?? state?.layoutGuide?.platform ?? null;

	if (typeof persistedGuide !== "string") {
		return null;
	}

	return isGuideId(persistedGuide) ? persistedGuide : null;
}

export function selectPersistedPreviewState({
	state,
}: {
	state: Pick<
		PreviewState,
		"activeGuide" | "overlays" | "gridConfig" | "snapToAxis"
	>;
}): PersistedPreviewState {
	// canvasTool is session-only: it is intentionally never written to storage.
	return {
		activeGuide: state.activeGuide,
		overlays: state.overlays,
		gridConfig: state.gridConfig,
		snapToAxis: state.snapToAxis,
	};
}

export const usePreviewStore = create<PreviewState>()(
	persist(
		(set) => ({
			activeGuide: null,
			overlays: DEFAULT_PREVIEW_OVERLAYS,
			gridConfig: DEFAULT_GRID_CONFIG,
			showOriginal: false,
			canvasTool: "move",
			snapToAxis: true,
			wipe: null,
			toggleGuide: (guideId) => {
				set((state) => ({
					activeGuide: state.activeGuide === guideId ? null : guideId,
				}));
			},
			setGridConfig: (config) => {
				set((state) => ({
					gridConfig: { ...state.gridConfig, ...config },
				}));
			},
			setShowOriginal: ({ value }) => {
				// Compare and Split are exclusive preview modes.
				set((state) => ({
					showOriginal: value,
					wipe: value ? null : state.wipe,
				}));
			},
			setCanvasTool: ({ tool }) => {
				set({ canvasTool: tool });
			},
			setWipe: ({ value }) => {
				// Compare and Split are exclusive preview modes.
				set((state) => ({
					wipe: value,
					showOriginal: value === null ? state.showOriginal : false,
				}));
			},
			toggleSnapToAxis: () => {
				set((state) => ({ snapToAxis: !state.snapToAxis }));
			},
			setOverlayVisibility: ({ overlayId, isVisible }) => {
				set((state) => ({
					overlays: {
						...state.overlays,
						[overlayId]: isVisible,
					},
				}));
			},
			toggleOverlayVisibility: ({ overlayId }) => {
				set((state) => ({
					overlays: {
						...state.overlays,
						[overlayId]: !state.overlays[overlayId],
					},
				}));
			},
		}),
		{
			name: "preview-settings",
			version: 7,
			migrate: (persistedState) => {
				const state = persistedState as PersistedPreviewState | undefined;

				return {
					activeGuide: getPersistedActiveGuide(state),
					overlays: DEFAULT_PREVIEW_OVERLAYS,
					gridConfig: {
						rows: state?.gridConfig?.rows ?? DEFAULT_GRID_CONFIG.rows,
						cols: state?.gridConfig?.cols ?? DEFAULT_GRID_CONFIG.cols,
					},
					snapToAxis: state?.snapToAxis ?? true,
				};
			},
			partialize: (state) => selectPersistedPreviewState({ state }),
		},
	),
);
