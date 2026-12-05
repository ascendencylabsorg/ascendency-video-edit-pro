import type { ActiveTransition, MainClip } from "@/transitions/render-plan";
import { BaseNode, type AnyBaseNode } from "./base-node";

export type MainTrackNodeParams = {
	elements: MainClip[];
};

export class MainTrackNode extends BaseNode<
	MainTrackNodeParams,
	ActiveTransition
> {
	/** Element id -> the child node built for it, so a transition can find both sides. */
	nodeIds: Map<string, AnyBaseNode> = new Map();
}
