import { expect, test } from "bun:test";
import { exportVideoBitrate } from "./scene-exporter";
import { DEFAULT_EXPORT_OPTIONS } from "@/export/defaults";

test("a 1080x1920 reel at 30 fps exports at 15 Mbps or more by default", () => {
	expect(DEFAULT_EXPORT_OPTIONS.quality).toBe("very_high");
	expect(exportVideoBitrate({ width: 1080, height: 1920, fps: 30, quality: DEFAULT_EXPORT_OPTIONS.quality })).toBeGreaterThanOrEqual(15_000_000);
});

test("bitrate follows the picture: more pixels or frames means more bits, each quality step is higher than the last", () => {
	const at = (quality: "low" | "medium" | "high" | "very_high") => exportVideoBitrate({ width: 1080, height: 1920, fps: 30, quality });
	expect(at("low")).toBeLessThan(at("medium"));
	expect(at("medium")).toBeLessThan(at("high"));
	expect(at("high")).toBeLessThan(at("very_high"));
	expect(exportVideoBitrate({ width: 2160, height: 3840, fps: 30, quality: "high" })).toBe(4 * at("high"));
	expect(exportVideoBitrate({ width: 1080, height: 1920, fps: 60, quality: "high" })).toBe(2 * at("high"));
});
