"use client";

import { useRef, useState } from "react";
import { toast } from "sonner";
import { HugeiconsIcon } from "@hugeicons/react";
import { Delete02Icon } from "@hugeicons/core-free-icons";
import type { VisualElement } from "@/timeline";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
	Section,
	SectionContent,
	SectionField,
	SectionHeader,
	SectionTitle,
} from "@/components/section";
import { useEditor } from "@/editor/use-editor";
import { downloadBlob } from "@/utils/browser";
import {
	buildApplyPresetCommand,
	loadPresets,
	parsePresetPack,
	presetPackFileName,
	presetPackJson,
	savePresets,
	serialisePreset,
	uniqueName,
	type EffectPreset,
} from "@/effects/presets";

/**
 * Saves the clip's whole effect stack under a name and puts saved looks back onto a clip, the way
 * Kdenlive and Shotcut let you keep an effect stack as a preset.
 */
export function MyPresetsSection({
	element,
	trackId,
}: {
	element: VisualElement;
	trackId: string;
}) {
	const editor = useEditor();
	const [name, setName] = useState("");
	const [presets, setPresets] = useState<EffectPreset[]>(() => loadPresets());
	const fileInputRef = useRef<HTMLInputElement>(null);
	const effects = element.effects ?? [];
	const canSave = effects.length > 0 && name.trim().length > 0;

	const handleSave = () => {
		if (!canSave) return;
		const preset = serialisePreset({
			name: uniqueName({
				name,
				existing: presets.map((candidate) => candidate.name),
			}),
			effects,
		});
		setPresets(savePresets({ presets: [...presets, preset] }));
		setName("");
		toast.success("Preset saved");
	};

	const handleApply = ({ preset }: { preset: EffectPreset }) => {
		editor.command.execute({
			command: buildApplyPresetCommand({ element, trackId, preset }),
		});
		toast.success("Preset applied");
	};

	const handleDelete = ({ preset }: { preset: EffectPreset }) => {
		setPresets(
			savePresets({
				presets: presets.filter((candidate) => candidate.id !== preset.id),
			}),
		);
		toast.success("Preset deleted");
	};

	const handleSaveToFile = () => {
		if (presets.length === 0) return;
		downloadBlob({
			blob: new Blob([presetPackJson({ presets })], {
				type: "application/json;charset=utf-8",
			}),
			filename: presetPackFileName(),
		});
		toast.success(`Saved ${presets.length} presets to a file`);
	};

	const handleLoadFromFile = async ({
		event,
	}: {
		event: React.ChangeEvent<HTMLInputElement>;
	}) => {
		const file = event.target.files?.[0];
		if (event.target) {
			event.target.value = "";
		}
		if (!file) return;

		const result = parsePresetPack({
			text: await file.text(),
			existingNames: presets.map((preset) => preset.name),
		});
		if (!result.ok) {
			toast.error(result.error);
			return;
		}

		setPresets(savePresets({ presets: [...presets, ...result.presets] }));
		toast.success(
			result.skipped > 0
				? `Loaded ${result.presets.length} presets, skipped ${result.skipped}`
				: `Loaded ${result.presets.length} presets`,
		);
	};

	return (
		<Section showTopBorder showBottomBorder={false}>
			<SectionHeader>
				<SectionTitle>My presets</SectionTitle>
			</SectionHeader>
			<SectionContent className="flex flex-col gap-3">
				<SectionField label="Preset name">
					<Input
						aria-label="Preset name"
						placeholder="Name this look"
						value={name}
						onChange={(event) => setName(event.target.value)}
						className="h-8"
					/>
				</SectionField>
				<Button
					type="button"
					variant="outline"
					size="sm"
					className="h-8 text-xs"
					disabled={!canSave}
					onClick={handleSave}
				>
					Save these effects
				</Button>
				{presets.length > 0 && (
					<ul className="flex flex-col gap-1">
						{presets.map((preset) => (
							<li key={preset.id} className="flex items-center gap-2">
								<span className="min-w-0 flex-1 truncate text-xs">
									{preset.name}
								</span>
								<Button
									type="button"
									variant="outline"
									size="sm"
									className="h-8 text-xs"
									onClick={() => handleApply({ preset })}
								>
									Apply
								</Button>
								<Button
									type="button"
									variant="ghost"
									size="icon"
									aria-label={`Delete ${preset.name}`}
									onClick={() => handleDelete({ preset })}
								>
									<HugeiconsIcon icon={Delete02Icon} />
								</Button>
							</li>
						))}
					</ul>
				)}
				<div className="flex items-center gap-2">
					<Button
						type="button"
						variant="outline"
						size="sm"
						className="h-8 text-xs"
						disabled={presets.length === 0}
						onClick={handleSaveToFile}
					>
						Save to a file
					</Button>
					<Button
						type="button"
						variant="outline"
						size="sm"
						className="h-8 text-xs"
						onClick={() => fileInputRef.current?.click()}
					>
						Load from a file
					</Button>
					<input
						ref={fileInputRef}
						type="file"
						accept=".json"
						className="hidden"
						aria-label="Load presets from a file"
						onChange={(event) => void handleLoadFromFile({ event })}
					/>
				</div>
			</SectionContent>
		</Section>
	);
}
