import { describe, expect, test } from "bun:test";
import { sampleTracks } from "@/editing/__tests__/fixtures";
import type { Transform } from "@/rendering";
import {
	type PreviewInteractionDeps,
	PreviewInteractionController,
	type TimelinePreviewUpdate,
} from "../controllers/preview-interaction-controller";
import { shouldSnapToAxis } from "../preview-snap";
import { usePreviewStore } from "../preview-store";

interface DragSnapshot {
	trackId: string;
	elementId: string;
	initialTransform: Transform;
	initialParams: Record<string, never>;
}

interface DraggingGestureStub {
	kind: "dragging";
	origin: { x: number; y: number };
	bounds: { width: number; height: number; rotation: number };
	elements: DragSnapshot[];
}

function createController({
	snapToAxisEnabled,
	previewUpdates,
}: {
	snapToAxisEnabled: boolean;
	previewUpdates: TimelinePreviewUpdate[];
}): PreviewInteractionController {
	const deps: PreviewInteractionDeps = {
		viewport: {
			screenToCanvas: () => null,
			screenPixelsToLogicalThreshold: () => ({ x: 8, y: 8 }),
		},
		input: {
			isShiftHeld: () => false,
			snapToAxisEnabled: () => snapToAxisEnabled,
		},
		scene: {
			getTracks: sampleTracks,
			getCurrentTime: () => 0,
			getMediaAssets: () => [],
			getCanvasSize: () => ({ width: 1000, height: 1000 }),
		},
		selection: {
			getSelected: () => [],
			setSelected: () => {},
			clearSelection: () => {},
		},
		timeline: {
			getElementsWithTracks: () => [],
			previewElements: (updates) => {
				previewUpdates.push(...updates);
			},
			commitPreview: () => {},
			discardPreview: () => {},
		},
		playback: {
			getIsPlaying: () => false,
			subscribe: () => () => {},
		},
		preview: {
			isMaskMode: () => false,
		},
	};

	return new PreviewInteractionController({ depsRef: { current: deps } });
}

function dragNearCentre(): DraggingGestureStub {
	return {
		kind: "dragging",
		origin: { x: 0, y: 0 },
		bounds: { width: 100, height: 100, rotation: 0 },
		elements: [
			{
				trackId: "track-1",
				elementId: "element-1",
				initialTransform: {
					scaleX: 1,
					scaleY: 1,
					position: { x: 0, y: 0 },
					rotate: 0,
				},
				initialParams: {},
			},
		],
	};
}

function previewDragPosition({
	snapToAxisEnabled,
}: {
	snapToAxisEnabled: boolean;
}): { x: number; y: number } {
	const previewUpdates: TimelinePreviewUpdate[] = [];
	const controller = createController({ snapToAxisEnabled, previewUpdates });
	// `updateDragPreview` is private because pointer handling is the only public
	// entry point; the drag maths it performs is what we need to exercise here.
	// eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- narrows the controller to the private drag path under test.
	const internals = controller as unknown as {
		updateDragPreview: (args: {
			drag: DraggingGestureStub;
			currentPos: { x: number; y: number };
		}) => void;
	};

	internals.updateDragPreview({
		drag: dragNearCentre(),
		currentPos: { x: 2, y: 0 },
	});

	const params = previewUpdates[0]?.updates.params ?? {};
	return {
		x: Number(params["transform.positionX"]),
		y: Number(params["transform.positionY"]),
	};
}

describe("preview axis snapping", () => {
	test("the store defaults to snapping on", () => {
		expect(usePreviewStore.getState().snapToAxis).toBe(true);
	});

	test("toggling flips snapToAxis", () => {
		const initial = usePreviewStore.getState().snapToAxis;

		usePreviewStore.getState().toggleSnapToAxis();
		expect(usePreviewStore.getState().snapToAxis).toBe(!initial);

		usePreviewStore.getState().toggleSnapToAxis();
		expect(usePreviewStore.getState().snapToAxis).toBe(initial);
	});

	test("shouldSnapToAxis returns false when preview axis is off", () => {
		expect(shouldSnapToAxis({ snapToAxis: false })).toBe(false);
		expect(shouldSnapToAxis({ snapToAxis: true })).toBe(true);
	});

	test("dragging snaps to the centre when preview axis is on", () => {
		expect(previewDragPosition({ snapToAxisEnabled: true })).toEqual({
			x: 0,
			y: 0,
		});
	});

	test("dragging keeps the raw position when preview axis is off", () => {
		expect(previewDragPosition({ snapToAxisEnabled: false })).toEqual({
			x: 2,
			y: 0,
		});
	});
});
