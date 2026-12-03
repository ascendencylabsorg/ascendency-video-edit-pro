import type { InsertTextOperation } from "./text-operation";

export const TEXT_PRESET_NAMES = ["captions_bold", "hook_title", "karaoke_fill", "karaoke_box"] as const;
export const CAPTION_ACCENT = "#E93323";
type ExplicitStyle = Exclude<InsertTextOperation["style"], { preset: string }>;

export const TEXT_PRESETS = {
	captions_bold: { fontSize: 3.4, position: { x: 0.5, y: 0.72 }, highlightMode: "fill" },
	hook_title: { fontSize: 4.6, position: { x: 0.5, y: 0.26 }, highlightMode: "fill" },
	karaoke_fill: { fontSize: 3.4, position: { x: 0.5, y: 0.72 }, highlightMode: "fill" },
	karaoke_box: { fontSize: 3.4, position: { x: 0.5, y: 0.72 }, highlightMode: "box" },
} as const;

/**
 * Fonts Chris has banned from his content unless he names one (20 Oct 2026: Montserrat, Kaushan Script;
 * 3 Dec 2026, hard rule: any geometric sans — "so ugly … dead big and overpowering … not how you would do captions").
 */
export const BANNED_FONT_PATTERN =
	/montserrat|kaushan[\s_-]*script|futura|poppins|jost|league[\s_-]*spartan|avenir|century[\s_-]*gothic|gotham|proxima[\s_-]*nova|nunito|quicksand|comfortaa|dm[\s_-]*sans|questrial|urbanist|outfit|lexend|raleway|josefin|didact|spartan|sofia[\s_-]*pro|circular|geometric/i;
export const BANNED_FONT_MESSAGE = "Geometric sans fonts (Futura, Montserrat, Poppins, Jost, Avenir and similar) and Kaushan Script are banned for Chris's content unless he names one; pass allowBannedFont: true only then";

export function isBannedFont({ fontFamily }: { fontFamily: unknown }): boolean {
	return typeof fontFamily === "string" && BANNED_FONT_PATTERN.test(fontFamily);
}

export function resolveTextStyle({ style }: { style: InsertTextOperation["style"] }): Required<ExplicitStyle> {
	const defaults: Required<ExplicitStyle> = {
		fontFamily: "Archivo", fontSize: 3.4, fontWeight: "800", color: "#ffffff",
		uppercase: true, alignment: "center", backgroundColor: "#000000",
		backgroundOpacity: 0, position: { x: 0.5, y: 0.75 },
	};
	if ("preset" in style) {
		const preset = TEXT_PRESETS[style.preset];
		return { ...defaults, fontSize: preset.fontSize, position: { ...preset.position }, fontFamily: style.fontFamily ?? defaults.fontFamily };
	}
	return { ...defaults, ...style };
}
