import { describe, expect, test } from "bun:test";
import { elementParamRegistry } from "@/params/registry";

describe("audio param registry", () => {
	test("exposes the voice changer presets in order", () => {
		const voice = elementParamRegistry
			.get("audio")
			.find((param) => param.key === "voice");

		expect(voice).toBeDefined();
		expect(voice?.label).toBe("Voice changer");
		expect(voice?.type).toBe("select");
		expect(voice?.default).toBe("none");
		expect(voice?.keyframable).toBe(false);
		expect(voice?.type === "select" && voice.options).toEqual([
			{ value: "none", label: "None" },
			{ value: "deep", label: "Deep" },
			{ value: "low", label: "Low" },
			{ value: "high", label: "High" },
			{ value: "chipmunk", label: "Chipmunk" },
		]);
	});
});
