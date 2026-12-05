import type { CSSProperties } from "react";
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
	{
		id: "outline",
		label: "Outline",
		params: {
			content: "Outline",
			color: "#FFFFFF",
			fontWeight: "bold",
			"stroke.enabled": true,
			"stroke.color": "#000000",
			"stroke.width": 0.12,
		},
	},
	{
		id: "shadow",
		label: "Shadow",
		params: {
			content: "Shadow",
			color: "#FFFFFF",
			"shadow.enabled": true,
			"shadow.color": "#000000CC",
			"shadow.blur": 0.15,
			"shadow.offsetY": 0.06,
		},
	},
	{
		id: "glow",
		label: "Glow",
		params: {
			content: "Glow",
			color: "#FFFFFF",
			"glow.enabled": true,
			"glow.color": "#FFFFFFCC",
			"glow.size": 0.35,
		},
	},
	{
		id: "neon",
		label: "Neon",
		params: {
			content: "Neon",
			color: "#5CF2FF",
			fontWeight: "bold",
			"glow.enabled": true,
			"glow.color": "#00E5FFCC",
			"glow.size": 0.5,
		},
	},
	{
		id: "boxed",
		label: "Boxed",
		params: {
			content: "Boxed",
			color: "#FFFFFF",
			"background.enabled": true,
			"background.color": "#000000CC",
		},
	},
	{
		id: "yellow-caption",
		label: "Yellow caption",
		params: {
			content: "Yellow caption",
			color: "#FFE600",
			fontWeight: "bold",
			"stroke.enabled": true,
			"stroke.color": "#000000",
			"stroke.width": 0.1,
		},
	},
	{
		id: "lower-third",
		label: "Lower third",
		params: {
			content: "Name Surname",
			fontSize: 18,
			color: "#FFFFFF",
			"background.enabled": true,
			"background.color": "#1A1A1ACC",
		},
	},
	{
		id: "title-card",
		label: "Title card",
		params: {
			content: "TITLE",
			fontSize: 40,
			fontWeight: "bold",
			"shadow.enabled": true,
		},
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

export function tilePreviewStyle({
	params,
}: {
	params: ParamValues;
}): CSSProperties {
	const style: CSSProperties = {};

	const color = params.color;
	if (typeof color === "string") {
		style.color = color;
	}

	if (params.fontWeight === "bold") {
		style.fontWeight = "bold";
	}

	if (params["background.enabled"] === true) {
		style.backgroundColor = String(params["background.color"] ?? "");
	}

	if (params["stroke.enabled"] === true) {
		style.WebkitTextStroke = `1px ${String(params["stroke.color"] ?? "")}`;
	}

	const textShadows: string[] = [];
	if (params["glow.enabled"] === true) {
		textShadows.push(`0 0 6px ${String(params["glow.color"] ?? "")}`);
	}
	if (params["shadow.enabled"] === true) {
		textShadows.push("0 2px 3px #000000CC");
	}
	if (textShadows.length > 0) {
		style.textShadow = textShadows.join(", ");
	}

	return style;
}
