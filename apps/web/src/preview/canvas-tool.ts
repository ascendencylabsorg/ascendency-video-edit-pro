export type CanvasTool = "move" | "hand";

export function cursorForTool({
	tool,
	isPanning,
}: {
	tool: CanvasTool;
	isPanning: boolean;
}): string {
	if (tool === "hand") {
		return isPanning ? "grabbing" : "grab";
	}

	return "default";
}

export function nextTool({ current }: { current: CanvasTool }): CanvasTool {
	return current === "hand" ? "move" : "hand";
}
