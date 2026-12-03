import { describe, expect, test } from "bun:test";
import { BASE_TIMELINE_PIXELS_PER_SECOND, TIMELINE_ZOOM_MAX } from "@/timeline/scale";
import { getTimelineZoomFit, getTimelineZoomMin, TIMELINE_FIT_CONTENT_RATIO } from "@/timeline/zoom-utils";
import { mediaTimeFromSeconds } from "@/wasm";

describe("timeline Fit", () => {
	test("a 60 s edit fills 94% of the visible timeline, where the minimum zoom leaves it in a quarter", () => {
		const duration = mediaTimeFromSeconds({ seconds: 60 });
		const minZoom = getTimelineZoomMin({ duration, containerWidth: 1000 });
		const fit = getTimelineZoomFit({ duration, viewportWidth: 1000, minZoom });
		expect(60 * BASE_TIMELINE_PIXELS_PER_SECOND * fit).toBeCloseTo(1000 * TIMELINE_FIT_CONTENT_RATIO, 6);
		expect(60 * BASE_TIMELINE_PIXELS_PER_SECOND * minZoom).toBeCloseTo(250, 6);
		expect(fit).toBeGreaterThan(minZoom);
	});

	test("Fit never goes past the zoom limits", () => {
		const tiny = mediaTimeFromSeconds({ seconds: 0.01 });
		expect(getTimelineZoomFit({ duration: tiny, viewportWidth: 100000, minZoom: 0.1 })).toBeLessThanOrEqual(TIMELINE_ZOOM_MAX);
		const long = mediaTimeFromSeconds({ seconds: 36000 });
		expect(getTimelineZoomFit({ duration: long, viewportWidth: 10, minZoom: 0.05 })).toBe(0.05);
	});
});
