import { describe, expect, test } from "bun:test";
import { buildTextElement } from "@/timeline/element-utils";
import { DEFAULTS } from "@/timeline/defaults";
import { mediaTime } from "@/wasm";
import { TEXT_PRESETS, textPresetRaw } from "../presets";

describe("text presets", () => {
	test("exposes heading, body and default in order", () => {
		// The 8 one-tap style presets (G41) follow these three tiles.
		expect(TEXT_PRESETS.slice(0, 3).map((preset) => preset.id)).toEqual([
			"heading",
			"body",
			"default",
		]);
	});

	test("heading preset sets size and weight and keeps other defaults", () => {
		const raw = textPresetRaw({ id: "heading" });
		expect(raw.name).toBe("Heading");
		expect(raw.params).toEqual({
			...DEFAULTS.text.element.params,
			content: "Heading",
			fontSize: 30,
			fontWeight: "bold",
		});
		expect(raw.params.fontFamily).toBe("Arial");
		expect(raw.params.color).toBe("#ffffff");
	});

	test("body preset uses normal weight at default size", () => {
		const raw = textPresetRaw({ id: "body" });
		expect(raw.name).toBe("Body text");
		expect(raw.params.content).toBe("Body text");
		expect(raw.params.fontSize).toBe(15);
		expect(raw.params.fontWeight).toBe("normal");
	});

	test("default preset keeps the default content", () => {
		const raw = textPresetRaw({ id: "default" });
		expect(raw.params.content).toBe("Default text");
		expect(raw.params).toEqual(DEFAULTS.text.element.params);
	});

	test("preset raw builds a heading element with size 30", () => {
		const element = buildTextElement({
			raw: textPresetRaw({ id: "heading" }),
			startTime: mediaTime({ ticks: 0 }),
		});
		expect(element.type).toBe("text");
		expect(element.params.fontSize).toBe(30);
		expect(element.params.fontWeight).toBe("bold");
		expect(element.params.content).toBe("Heading");
	});
});
