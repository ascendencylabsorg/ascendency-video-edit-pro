import {
	TAB_KEYS,
	type Tab,
} from "@/components/editor/panels/assets/assets-panel-store";

/**
 * The tool names a page may put in the editor's `tool` query parameter, mapped to the left panel tab they select.
 * Several words mean the same tab ("subtitles" is "captions"), so a tool page can name its own tool.
 */
const TOOL_TABS = new Map<string, Tab>([
	["captions", "captions"],
	["subtitles", "captions"],
	["text", "text"],
	["titles", "text"],
	["effects", "effects"],
	["filters", "effects"],
	["transitions", "transitions"],
	["stickers", "stickers"],
	["voice", "voice"],
	["read-aloud", "voice"],
	["text-to-speech", "voice"],
	["media", "media"],
	["adjustment", "adjustment"],
	["colour", "adjustment"],
	["color", "adjustment"],
]);

/** The left panel tab a tool name selects, or null when the name means no tab. */
export function toolToTab({
	tool,
}: {
	tool: string | null | undefined;
}): Tab | null {
	const name = tool?.trim().toLowerCase() ?? "";
	if (!name) return null;

	const tab = TOOL_TABS.get(name);
	if (tab) return tab;

	return TAB_KEYS.find((key) => key === name) ?? null;
}

/** URL of the editor for one project, with the tool page's tab pre-selected when it names one. */
export function editorToolHref({
	projectId,
	tool,
}: {
	projectId: string;
	tool?: string | null;
}): string {
	const href = `/editor?project=${encodeURIComponent(projectId)}`;
	const tab = toolToTab({ tool });
	return tab ? `${href}&tool=${tab}` : href;
}

/** The tab a page's query string asks for, e.g. "?project=x&tool=effects" -> "effects". */
export function toolFromSearch({ search }: { search: string }): Tab | null {
	return toolToTab({ tool: new URLSearchParams(search).get("tool") });
}
