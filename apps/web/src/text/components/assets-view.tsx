import { toast } from "sonner";
import { DraggableItem } from "@/components/editor/panels/assets/draggable-item";
import { PanelView } from "@/components/editor/panels/assets/views/base-panel";
import { ApplyMotionCommand } from "@/commands/timeline/element/apply-motion";
import { InsertElementCommand } from "@/commands/timeline/element/insert-element";
import { useEditor } from "@/editor/use-editor";
import type { ParamValues } from "@/params";
import {
	TEXT_PRESETS,
	textPresetRaw,
	tilePreviewStyle,
	type TextPresetId,
} from "@/text/presets";
import { TEXT_TEMPLATES, planTemplate } from "@/text/templates";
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
			<div className="flex flex-col gap-4">
				<section className="flex flex-col gap-2">
					<h3 className="text-xs font-medium text-muted-foreground">
						Templates
					</h3>
					<div
						className="grid gap-2"
						style={{
							gridTemplateColumns: "repeat(auto-fill, minmax(96px, 1fr))",
						}}
					>
						{TEXT_TEMPLATES.map((template) => (
							<TemplateTile key={template.id} template={template} />
						))}
					</div>
				</section>
				<div
					className="grid gap-2"
					style={{
						gridTemplateColumns: "repeat(auto-fill, minmax(96px, 1fr))",
					}}
				>
					{TEXT_PRESETS.map((preset) => {
						const previewParams: ParamValues = preset.params;
						const previewStyle = tilePreviewStyle({ params: previewParams });
						const label = (
							<span
								className={
									preset.id === "heading"
										? "text-base font-bold select-none"
										: "text-xs select-none"
								}
								style={previewStyle}
							>
								{preset.label}
							</span>
						);

						return (
							<DraggableItem
								key={preset.id}
								name={preset.label}
								preview={
									<div className="bg-accent flex size-full items-center justify-center rounded">
										{previewParams["background.enabled"] === true ? (
											<span
												className="rounded px-1"
												style={{
													backgroundColor: previewStyle.backgroundColor,
												}}
											>
												{label}
											</span>
										) : (
											label
										)}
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
						);
					})}
				</div>
			</div>
		</PanelView>
	);
}

function TemplateTile({
	template,
}: {
	template: (typeof TEXT_TEMPLATES)[number];
}) {
	const editor = useEditor();
	const preset = TEXT_PRESETS.find(
		(candidate) => candidate.id === template.styleId,
	);
	if (!preset) return null;

	const previewParams: ParamValues = preset.params;
	const previewStyle = tilePreviewStyle({ params: previewParams });
	const label = (
		<span
			className={
				template.styleId === "heading"
					? "text-base font-bold select-none"
					: "text-xs select-none"
			}
			style={previewStyle}
		>
			{template.label}
		</span>
	);

	const handleAddToTimeline = ({ currentTime }: { currentTime: MediaTime }) => {
		const activeScene = editor.scenes.getActiveScene();
		if (!activeScene) return;

		const canvas = editor.project.getActive().settings.canvasSize;
		const { element, plans } = planTemplate({
			template,
			startTime: currentTime,
			canvas,
		});

		// The insert has to run before its track id exists, and ApplyMotionCommand
		// needs that id, so the template lands as two history entries.
		const insertCommand = new InsertElementCommand({
			element,
			placement: { mode: "auto" },
		});
		editor.command.execute({ command: insertCommand });

		const trackId = insertCommand.getTrackId();
		if (!trackId) return;

		editor.command.execute({
			command: new ApplyMotionCommand({
				trackId,
				elementId: insertCommand.getElementId(),
				plans,
				phase: "in",
			}),
		});
		toast.success(`${template.label} added`);
	};

	return (
		<DraggableItem
			name={template.label}
			preview={
				<div className="bg-accent flex size-full items-center justify-center rounded">
					{previewParams["background.enabled"] === true ? (
						<span
							className="rounded px-1"
							style={{ backgroundColor: previewStyle.backgroundColor }}
						>
							{label}
						</span>
					) : (
						label
					)}
				</div>
			}
			dragData={{
				id: `temp-text-template-${template.id}`,
				type: "text",
				name: template.label,
				content: String(previewParams.content ?? ""),
				params: previewParams,
			}}
			aspectRatio={1}
			onAddToTimeline={handleAddToTimeline}
			shouldShowLabel={false}
		/>
	);
}
