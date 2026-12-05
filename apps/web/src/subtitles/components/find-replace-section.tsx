import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
	Section,
	SectionContent,
	SectionHeader,
	SectionTitle,
} from "@/components/section";
import { ArrowDown01Icon, ArrowUp01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { useEditor } from "@/editor/use-editor";
import type { ParamValues } from "@/params";
import {
	collectTextClips,
	findMatches,
	matchCounter,
	replaceAll,
	replaceMatch,
	stepMatch,
} from "../find-replace";
import { buildContentUpdates, clampCurrent } from "../find-replace-state";

export function toParamValues({
	params,
}: {
	params: Record<string, unknown>;
}): ParamValues {
	const values: ParamValues = {};
	for (const [key, value] of Object.entries(params)) {
		if (
			typeof value === "string" ||
			typeof value === "number" ||
			typeof value === "boolean"
		) {
			values[key] = value;
		}
	}
	return values;
}

export function toTimelineUpdates({
	updates,
}: {
	updates: ReturnType<typeof buildContentUpdates>;
}) {
	return updates.map((update) => ({
		trackId: update.trackId,
		elementId: update.elementId,
		patch: { params: toParamValues({ params: update.patch.params }) },
	}));
}

export function FindReplaceSection() {
	const [query, setQuery] = useState("");
	const [replacement, setReplacement] = useState("");
	const [current, setCurrent] = useState(0);
	const editor = useEditor();
	const sceneTracks = useEditor((e) => e.scenes.getActiveScene().tracks);
	const tracks = [
		sceneTracks.main,
		...sceneTracks.overlay,
		...sceneTracks.audio,
	];

	const clips = collectTextClips({ tracks });
	const matches = findMatches({ clips, query });
	const total = matches.length;
	const index = clampCurrent({ current, total });

	const goTo = (next: number) => {
		setCurrent(next);

		const match = matches[next];
		if (!match) {
			return;
		}

		for (const track of tracks) {
			if (track.id !== match.trackId) {
				continue;
			}
			for (const element of track.elements) {
				if (element.id === match.elementId) {
					editor.playback.seek({ time: element.startTime });
					return;
				}
			}
		}
	};

	const replaceCurrent = () => {
		const patch = replaceMatch({
			clips,
			matches,
			current: index,
			replacement,
		});
		if (!patch) {
			return;
		}

		editor.timeline.updateElements({
			updates: toTimelineUpdates({
				updates: buildContentUpdates({ tracks, patches: [patch] }),
			}),
		});
	};

	const replaceEvery = () => {
		const patches = replaceAll({ clips, query, replacement });
		if (patches.length === 0) {
			return;
		}

		editor.timeline.updateElements({
			updates: toTimelineUpdates({
				updates: buildContentUpdates({ tracks, patches }),
			}),
		});
		setCurrent(0);
	};

	return (
		<Section showTopBorder showBottomBorder={false}>
			<SectionHeader>
				<SectionTitle>Find and replace</SectionTitle>
			</SectionHeader>
			<SectionContent className="flex flex-col gap-2">
				<div className="flex items-center gap-2">
					<Input
						aria-label="Find"
						placeholder="Find"
						value={query}
						onChange={(event) => {
							setQuery(event.target.value);
							setCurrent(0);
						}}
						className="h-8 flex-1"
					/>
					<span className="text-muted-foreground w-12 text-right text-xs tabular-nums">
						{matchCounter({ current: index, total })}
					</span>
					<Button
						type="button"
						variant="outline"
						size="icon"
						className="size-8"
						aria-label="Previous match"
						disabled={total === 0}
						onClick={() =>
							goTo(stepMatch({ current: index, total, direction: -1 }))
						}
					>
						<HugeiconsIcon icon={ArrowUp01Icon} size={16} />
					</Button>
					<Button
						type="button"
						variant="outline"
						size="icon"
						className="size-8"
						aria-label="Next match"
						disabled={total === 0}
						onClick={() =>
							goTo(stepMatch({ current: index, total, direction: 1 }))
						}
					>
						<HugeiconsIcon icon={ArrowDown01Icon} size={16} />
					</Button>
				</div>
				<Input
					aria-label="Replace with"
					placeholder="Replace with"
					value={replacement}
					onChange={(event) => setReplacement(event.target.value)}
					className="h-8"
				/>
				<div className="flex gap-2">
					<Button
						type="button"
						variant="outline"
						size="sm"
						className="h-8 flex-1 text-xs"
						disabled={total === 0}
						onClick={replaceCurrent}
					>
						Replace
					</Button>
					<Button
						type="button"
						variant="outline"
						size="sm"
						className="h-8 flex-1 text-xs"
						disabled={total === 0}
						onClick={replaceEvery}
					>
						Replace all
					</Button>
				</div>
			</SectionContent>
		</Section>
	);
}
