import { DraggableItem } from "@/components/editor/panels/assets/draggable-item";
import { PanelView } from "@/components/editor/panels/assets/views/base-panel";
import { useEditor } from "@/editor/use-editor";
import { TEXT_PRESETS, textPresetRaw, type TextPresetId } from "@/text/presets";
import { buildTextElement } from "@/timeline/element-utils";
import type { MediaTime } from "@/wasm";

export function TextView() {
	const editor = useEditor();

	const handleAddToTimeline = ({
		currentTime,
		id,
	}: {
		currentTime: MediaTime;
		id: TextPresetId;
	}) => {
		const activeScene = editor.scenes.getActiveScene();
		if (!activeScene) return;

		const element = buildTextElement({
			raw: textPresetRaw({ id }),
			startTime: currentTime,
		});

		editor.timeline.insertElement({
			element,
			placement: { mode: "auto" },
		});
	};

	return (
		<PanelView title="Text">
			<div
				className="grid gap-2"
				style={{ gridTemplateColumns: "repeat(auto-fill, minmax(96px, 1fr))" }}
			>
				{TEXT_PRESETS.map((preset) => (
					<DraggableItem
						key={preset.id}
						name={preset.label}
						preview={
							<div className="bg-accent flex size-full items-center justify-center rounded">
								<span
									className={
										preset.id === "heading"
											? "text-base font-bold select-none"
											: "text-xs select-none"
									}
								>
									{preset.label}
								</span>
							</div>
						}
						dragData={{
							id: `temp-text-${preset.id}`,
							type: "text",
							name: preset.label,
							content: preset.params.content,
							params: preset.params,
						}}
						aspectRatio={1}
						onAddToTimeline={({ currentTime }) =>
							handleAddToTimeline({ currentTime, id: preset.id })
						}
						shouldShowLabel={false}
					/>
				))}
			</div>
		</PanelView>
	);
}
