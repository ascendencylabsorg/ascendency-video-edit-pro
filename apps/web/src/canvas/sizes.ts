import type { TCanvasSize } from "@/project/types";

export const DEFAULT_CANVAS_PRESETS: TCanvasSize[] = [
	{ width: 1920, height: 1080 },
	{ width: 1080, height: 1920 },
	{ width: 1080, height: 1080 },
	{ width: 1440, height: 1080 },
	{ width: 1080, height: 1440 },
	{ width: 1080, height: 1350 },
	{ width: 2160, height: 1080 },
	{ width: 2560, height: 1080 },
	{ width: 2538, height: 1080 },
	{ width: 1998, height: 1080 },
];

export const CANVAS_PRESET_LABELS: Record<string, string> = {
	"16:9": "16:9",
	"9:16": "9:16",
	"1:1": "1:1",
	"4:3": "4:3",
	"3:4": "3:4",
	"4:5": "4:5",
	"2:1": "2:1",
	"64:27": "21:9",
	"47:20": "2.35:1",
	"37:20": "1.85:1",
};

export const DEFAULT_CANVAS_SIZE: TCanvasSize = { width: 1920, height: 1080 };
