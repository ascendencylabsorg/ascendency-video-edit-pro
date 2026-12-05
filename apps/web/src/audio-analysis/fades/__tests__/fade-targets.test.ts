import { describe, expect, it } from "bun:test";
import { fadeTargetIds } from "../fade-targets";

describe("fadeTargetIds", () => {
	it("keeps only the clips with sound, in timeline order", () => {
		const elements = [
			{ id: "text-1", type: "text", startTime: 0 },
			{ id: "video-1", type: "video", startTime: 240_000 },
			{ id: "audio-1", type: "audio", startTime: 0 },
			{ id: "image-1", type: "image", startTime: 10 },
		];

		expect(fadeTargetIds({ elements })).toEqual(["audio-1", "video-1"]);
	});

	it("returns nothing for a track without elements", () => {
		expect(fadeTargetIds({ elements: [] })).toEqual([]);
	});

	it("leaves the input list alone", () => {
		const elements = [
			{ id: "video-1", type: "video", startTime: 240_000 },
			{ id: "audio-1", type: "audio", startTime: 0 },
		];

		fadeTargetIds({ elements });

		expect(elements.map((element) => element.id)).toEqual([
			"video-1",
			"audio-1",
		]);
	});
});
