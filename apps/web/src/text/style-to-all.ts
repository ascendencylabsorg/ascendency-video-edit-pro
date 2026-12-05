import type { ParamValue, ParamValues } from "@/params";
import { getBuiltInElementParams } from "@/params/registry";
import type { TimelineElement } from "@/timeline";

/**
 * Text params that describe how the text LOOKS. Content, colour runs, wrap
 * width, transform, opacity, blend mode, timing and the typewriter reveal are
 * deliberately excluded: copying those would change what a clip says or where
 * it sits, not just its style.
 */
export const TEXT_STYLE_KEYS = [
	"fontFamily",
	"fontSize",
	"fontWeight",
	"fontStyle",
	"textDecoration",
	"letterSpacing",
	"lineHeight",
	"textAlign",
	"textCase",
	"color",
	"stroke.enabled",
	"stroke.color",
	"stroke.width",
	"background.enabled",
	"background.color",
	"background.cornerRadius",
	"background.paddingX",
	"background.paddingY",
	"background.offsetX",
	"background.offsetY",
	"shadow.enabled",
	"shadow.color",
	"shadow.blur",
	"shadow.offsetX",
	"shadow.offsetY",
	"glow.enabled",
	"glow.color",
	"glow.size",
	"curve",
] as const;

export type TextStyleKey = (typeof TEXT_STYLE_KEYS)[number];

// Unset params render at their definition default, so a missing value still
// counts as a style value when comparing a source clip with its neighbours.
const TEXT_PARAM_DEFAULTS: ReadonlyMap<string, ParamValue> = new Map(
	getBuiltInElementParams({ type: "text" }).map(
		(param) => [param.key, param.default] as const,
	),
);

function styleValueOf({
	params,
	key,
}: {
	params: ParamValues;
	key: TextStyleKey;
}): ParamValue | undefined {
	return params[key] ?? TEXT_PARAM_DEFAULTS.get(key);
}

export interface TextStyleUpdate {
	trackId: string;
	elementId: string;
	patch: { params: ParamValues };
}

/**
 * Builds the clip patches that copy one text clip's style onto every other text
 * clip on a track, skipping the source, non-text clips and clips that already
 * look identical.
 *
 * Only the style keys that actually differ are patched, and the patch never
 * touches `animations`. When a style key is keyframed on the source we copy its
 * static (param) value only: the target keeps its own keyframes and gains none.
 */
export function textStyleToTrackUpdates({
	track,
	sourceElementId,
}: {
	track: { id: string; elements: ReadonlyArray<TimelineElement> };
	sourceElementId: string;
}): TextStyleUpdate[] {
	const source = track.elements.find(
		(element) => element.id === sourceElementId,
	);
	if (!source || source.type !== "text") {
		return [];
	}

	const sourceValues = new Map<string, ParamValue>();
	for (const key of TEXT_STYLE_KEYS) {
		const value = styleValueOf({ params: source.params, key });
		if (value !== undefined) {
			sourceValues.set(key, value);
		}
	}

	const updates: TextStyleUpdate[] = [];
	for (const element of track.elements) {
		if (element.id === sourceElementId || element.type !== "text") {
			continue;
		}

		const diff: ParamValues = {};
		let changed = false;
		for (const key of TEXT_STYLE_KEYS) {
			const value = sourceValues.get(key);
			if (value === undefined) {
				continue;
			}
			if (styleValueOf({ params: element.params, key }) === value) {
				continue;
			}
			diff[key] = value;
			changed = true;
		}

		if (!changed) {
			continue;
		}

		updates.push({
			trackId: track.id,
			elementId: element.id,
			patch: { params: diff },
		});
	}

	return updates;
}
