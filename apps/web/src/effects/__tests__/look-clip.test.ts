import { describe, expect, test } from "bun:test";
import { registerDefaultEffects } from "@/effects";
import { LOOKS } from "@/colour/looks";
import { buildLookClip } from "@/effects/look-clip";
import { mediaTime, ZERO_MEDIA_TIME } from "@/wasm";

registerDefaultEffects();

describe("buildLookClip", () => {
	test("the library exposes twelve looks with unique names", () => {
		expect(LOOKS).toHaveLength(12);
		expect(new Set(LOOKS.map((look) => look.name)).size).toBe(LOOKS.length);
	});

	test("Golden Hour becomes a standalone cinematic-look clip", () => {
		const startTime = mediaTime({ ticks: 480 });
		const look = LOOKS[5];
		const clip = buildLookClip({ look, startTime });

		expect(look.name).toBe("Golden Hour");
		expect(clip.type).toBe("effect");
		expect(clip.effectType).toBe("cinematic-look");
		expect(clip.name).toBe("Golden Hour");
		expect(clip.params.look).toBe("golden_hour@1");
		expect(clip.params.strength).toBe(1);
		expect(clip.startTime).toBe(startTime);
	});

	test("keeps the start time it was given, including zero", () => {
		const clip = buildLookClip({ look: LOOKS[5], startTime: ZERO_MEDIA_TIME });

		expect(clip.startTime).toBe(ZERO_MEDIA_TIME);
	});
});
