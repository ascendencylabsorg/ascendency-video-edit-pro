import {
	VisualNode,
	type ResolvedVisualSourceNodeState,
	type VisualNodeParams,
} from "./visual-node";

export interface VideoNodeParams extends VisualNodeParams {
	url: string;
	file: File;
	mediaId: string;
	/** "Smooth slow motion": blend the two source frames around the wanted time. */
	frameBlend?: boolean;
	/** Source frame rate, or 0 when the asset has none (blending stays off). */
	fps?: number;
}

export class VideoNode extends VisualNode<
	VideoNodeParams,
	ResolvedVisualSourceNodeState
> {}
