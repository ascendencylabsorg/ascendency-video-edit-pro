import type { Effect } from "@/effects/types";
import type { ParamValues } from "@/params";

/** Element types that carry a `effects` array on a clip. */
const EFFECT_TARGET_TYPES = ["video", "image", "text", "sticker", "graphic"];

function paramsEqual({ a, b }: { a: ParamValues; b: ParamValues }): boolean {
	const aKeys = Object.keys(a);
	const bKeys = Object.keys(b);
	if (aKeys.length !== bKeys.length) {
		return false;
	}
	return aKeys.every((key) => a[key] === b[key]);
}

/**
 * Builds the clip patches that copy one effect onto every visual clip on a
 * track, skipping the source clip and any clip that already matches.
 */
export function effectToTrackUpdates({
	track,
	sourceElementId,
	effect,
	makeId,
}: {
	track: {
		id: string;
		elements: ReadonlyArray<{ id: string; type: string; effects?: Effect[] }>;
	};
	sourceElementId: string;
	effect: Effect;
	makeId: () => string;
}): { trackId: string; elementId: string; patch: { effects: Effect[] } }[] {
	const updates: {
		trackId: string;
		elementId: string;
		patch: { effects: Effect[] };
	}[] = [];

	for (const element of track.elements) {
		if (element.id === sourceElementId) {
			continue;
		}
		if (!EFFECT_TARGET_TYPES.includes(element.type)) {
			continue;
		}

		const effects = element.effects ?? [];
		const matchIndex = effects.findIndex(
			(existing) => existing.type === effect.type,
		);

		if (matchIndex === -1) {
			updates.push({
				trackId: track.id,
				elementId: element.id,
				patch: {
					effects: [
						...effects,
						{ ...effect, id: makeId(), params: { ...effect.params } },
					],
				},
			});
			continue;
		}

		const existing = effects[matchIndex];
		if (
			existing.enabled === effect.enabled &&
			paramsEqual({ a: existing.params, b: effect.params })
		) {
			continue;
		}

		updates.push({
			trackId: track.id,
			elementId: element.id,
			patch: {
				effects: effects.map((candidate, index) =>
					index === matchIndex
						? {
								...candidate,
								params: { ...effect.params },
								enabled: effect.enabled,
							}
						: candidate,
				),
			},
		});
	}

	return updates;
}
