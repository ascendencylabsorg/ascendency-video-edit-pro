interface PreviewRenderer<Scene> {
	render: (params: { node: Scene; time: number }) => Promise<void>;
}

interface PreviewFrame<Scene> {
	renderer: PreviewRenderer<Scene>;
	node: Scene;
	time: number;
	frame: number;
}

export function createPreviewFrameRenderer<Scene>({
	onError = (error) => console.error("Failed to render preview frame:", error),
}: {
	onError?: (error: unknown) => void;
} = {}) {
	let rendering = false;
	let lastRendered: PreviewFrame<Scene> | null = null;

	return async (next: PreviewFrame<Scene>): Promise<void> => {
		if (
			rendering ||
			(lastRendered?.renderer === next.renderer &&
				lastRendered.node === next.node &&
				lastRendered.frame === next.frame)
		) {
			return;
		}

		rendering = true;
		try {
			await next.renderer.render({ node: next.node, time: next.time });
			lastRendered = next;
		} catch (error) {
			onError(error);
		} finally {
			rendering = false;
		}
	};
}
