import { describe, expect, test } from "bun:test";
import { DEFAULTS } from "@/timeline/defaults";
import {
	TEXT_PRESETS,
	textPresetRaw,
	tilePreviewStyle,
	type TextPresetId,
} from "../presets";

const PRESET_IDS: TextPresetId[] = [
	"heading",
	"body",
	"default",
	"outline",
	"shadow",
	"glow",
	"neon",
	"boxed",
	"yellow-caption",
	"lower-third",
	"title-card",
];

const NEW_PRESET_IDS = PRESET_IDS.slice(3);

describe("styled text presets", () => {
	test("exposes exactly the eleven presets in order", () => {
		expect(TEXT_PRESETS.map((preset) => preset.id)).toEqual(PRESET_IDS);
	});

	test("preset ids are unique", () => {
		const ids = TEXT_PRESETS.map((preset) => preset.id);
		expect(new Set(ids).size).toBe(ids.length);
	});

	test("outline preset enables a 0.12em stroke", () => {
		const raw = textPresetRaw({ id: "outline" });
		expect(raw.params["stroke.enabled"]).toBe(true);
		expect(raw.params["stroke.width"]).toBe(0.12);
		expect(raw.params["stroke.color"]).toBe("#000000");
	});

	test("neon preset uses the cyan colour and glow", () => {
		const raw = textPresetRaw({ id: "neon" });
		expect(raw.params.color).toBe("#5CF2FF");
		expect(raw.params["glow.enabled"]).toBe(true);
		expect(raw.params["glow.size"]).toBe(0.5);
	});

	test("lower third preset uses font size 18 with a background box", () => {
		const raw = textPresetRaw({ id: "lower-third" });
		expect(raw.params.fontSize).toBe(18);
		expect(raw.params["background.enabled"]).toBe(true);
		expect(raw.params["background.color"]).toBe("#1A1A1ACC");
	});

	test("every new preset keeps all default text keys", () => {
		for (const id of NEW_PRESET_IDS) {
			const raw = textPresetRaw({ id });
			for (const key of Object.keys(DEFAULTS.text.element.params)) {
				expect(key in raw.params).toBe(true);
			}
		}
	});
});

describe("tilePreviewStyle", () => {
	test("boxed preset paints the background colour", () => {
		expect(
			tilePreviewStyle({
				params: { "background.enabled": true, "background.color": "#000000CC" },
			}),
		).toMatchObject({ backgroundColor: "#000000CC" });
	});

	test("default preset adds no colour override", () => {
		const style = tilePreviewStyle({ params: {} });
		expect(style.color).toBeUndefined();
		expect(style.backgroundColor).toBeUndefined();
	});

	test("outline preset draws a text stroke", () => {
		expect(
			tilePreviewStyle({
				params: { "stroke.enabled": true, "stroke.color": "#000000" },
			}),
		).toMatchObject({ WebkitTextStroke: "1px #000000" });
	});

	test("glow preset adds a glow text shadow", () => {
		expect(
			tilePreviewStyle({
				params: { "glow.enabled": true, "glow.color": "#00E5FFCC" },
			}),
		).toMatchObject({ textShadow: "0 0 6px #00E5FFCC" });
	});

	test("shadow preset adds a drop shadow", () => {
		expect(
			tilePreviewStyle({ params: { "shadow.enabled": true } }),
		).toMatchObject({ textShadow: "0 2px 3px #000000CC" });
	});

	test("bold weight and colour come from the params", () => {
		expect(
			tilePreviewStyle({ params: { color: "#FFE600", fontWeight: "bold" } }),
		).toMatchObject({ color: "#FFE600", fontWeight: "bold" });
	});
});
