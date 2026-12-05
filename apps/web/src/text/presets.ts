import type { ParamValues } from "@/params";
import { DEFAULTS } from "@/timeline/defaults";

export const TEXT_PRESETS = [
	{
		id: "heading",
		label: "Heading",
		params: { content: "Heading", fontSize: 30, fontWeight: "bold" },
	},
	{
		id: "body",
		label: "Body text",
		params: { content: "Body text", fontSize: 15, fontWeight: "normal" },
	},
	{
		id: "default",
		label: "Default text",
		params: { content: "Default text" },
	},
] as const satisfies ReadonlyArray<{
	id: string;
	label: string;
	params: ParamValues;
}>;

export type TextPresetId = (typeof TEXT_PRESETS)[number]["id"];

export function textPresetRaw({ id }: { id: TextPresetId }) {
	const preset = TEXT_PRESETS.find((candidate) => candidate.id === id);
	if (!preset) {
		throw new Error(`Unknown text preset: ${id}`);
	}

	const params: ParamValues = {
		...DEFAULTS.text.element.params,
		...preset.params,
	};

	return {
		...DEFAULTS.text.element,
		name: preset.label,
		params,
	};
}
