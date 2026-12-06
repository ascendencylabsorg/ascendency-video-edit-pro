import {
	getPlatformAlternateKey,
	getPlatformSpecialKey,
} from "@/utils/platform";

export function formatShortcutKey({
	key,
	specialKey = getPlatformSpecialKey(),
	alternateKey = getPlatformAlternateKey(),
}: {
	key: string;
	specialKey?: string;
	alternateKey?: string;
}): string {
	const formatted = key
		.replace("ctrl", specialKey)
		.replace("alt", alternateKey)
		.replace("shift", "Shift")
		.replace("left", "←")
		.replace("right", "→")
		.replace("up", "↑")
		.replace("down", "↓")
		.replace("space", "Space")
		.replace("home", "Home")
		.replace("enter", "Enter")
		.replace("end", "End")
		.replace("delete", "Delete")
		.replace("backspace", "Backspace")
		.replace("-", "+");

	return formatted
		.split("+")
		.map((part) => (/^[a-z]$/.test(part) ? part.toUpperCase() : part))
		.join("+");
}

export function tooltipWithShortcut({
	label,
	keys,
}: {
	label: string;
	keys: readonly string[];
}): string {
	const key = keys[0];
	if (!key) return label;
	return `${label} (${formatShortcutKey({ key })})`;
}
