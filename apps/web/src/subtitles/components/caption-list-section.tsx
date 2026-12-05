import { useState } from "react";
import { toast } from "sonner";
import {
	BatchCommand,
	InsertElementCommand,
	UpdateElementsCommand,
} from "@/commands";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
	Section,
	SectionContent,
	SectionHeader,
	SectionTitle,
} from "@/components/section";
import { useEditor } from "@/editor/use-editor";
import type { TextElement } from "@/timeline";
import { cloneAnimations } from "@/animation";
import type { MediaTime } from "@/wasm";
import {
	type CaptionContentPatch,
	type CaptionListRow,
	captionListRows,
	contentPatchIfChanged,
} from "../caption-list";
import { collectTextClips } from "../find-replace";
import { buildContentUpdates } from "../find-replace-state";
import {
	breakAtNearestSpace,
	unwrapLines,
	wrapToMaxChars,
} from "../line-break";
import { planCaptionSplit } from "../split";
import { toTimelineUpdates } from "./find-replace-section";

function toMediaTime({ ticks }: { ticks: number }): MediaTime {
	// eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- MediaTime is a plain integer at runtime.
	return ticks as MediaTime;
}

function readContent({ element }: { element: TextElement }): string {
	return String(element.params.content ?? "");
}

function CaptionRow({
	row,
	canSplit,
	onCommit,
	onSeek,
	onSplit,
}: {
	row: CaptionListRow;
	canSplit: boolean;
	onCommit: ({
		row,
		nextContent,
	}: {
		row: CaptionListRow;
		nextContent: string;
	}) => void;
	onSeek: ({ row }: { row: CaptionListRow }) => void;
	onSplit: ({ row }: { row: CaptionListRow }) => void;
}) {
	const [draft, setDraft] = useState(row.content);
	const [seededContent, setSeededContent] = useState(row.content);

	// Re-seed the draft when the stored caption changes (e.g. a find/replace).
	if (seededContent !== row.content) {
		setSeededContent(row.content);
		setDraft(row.content);
	}

	const commit = () => {
		onCommit({ row, nextContent: draft });
	};

	const breakLine = () => {
		onCommit({
			row,
			nextContent: breakAtNearestSpace({
				text: draft,
				at: Math.floor(draft.length / 2),
			}),
		});
	};

	return (
		<div className="flex items-center gap-2">
			<Button
				type="button"
				variant="text"
				className="text-muted-foreground w-14 shrink-0 text-xs tabular-nums"
				aria-label={`Jump to ${row.timeLabel}`}
				onClick={() => onSeek({ row })}
			>
				{row.timeLabel}
			</Button>
			<Input
				aria-label={`Caption at ${row.timeLabel}`}
				value={draft}
				onChange={(event) => setDraft(event.target.value)}
				onBlur={commit}
				onKeyDown={(event) => {
					if (event.key === "Enter") {
						commit();
					}
				}}
				className="h-8 flex-1"
			/>
			<Button
				type="button"
				variant="outline"
				size="sm"
				className="h-8 shrink-0 px-2 text-xs"
				aria-label={`Line break in caption at ${row.timeLabel}`}
				onClick={breakLine}
			>
				Line break
			</Button>
			<Button
				type="button"
				variant="outline"
				size="sm"
				className="h-8 shrink-0 px-2 text-xs"
				aria-label={`Split caption at ${row.timeLabel}`}
				disabled={!canSplit}
				onClick={() => onSplit({ row })}
			>
				Split
			</Button>
		</div>
	);
}

export function CaptionListSection() {
	const editor = useEditor();
	const [maxCharsText, setMaxCharsText] = useState("32");
	const sceneTracks = useEditor((e) => e.scenes.getActiveScene().tracks);
	const tracks = [
		sceneTracks.main,
		...sceneTracks.overlay,
		...sceneTracks.audio,
	];

	const rows = captionListRows({ clips: collectTextClips({ tracks }) });
	const currentTicks = useEditor((e) => e.playback.getCurrentTime());

	const findTextElement = ({
		row,
	}: {
		row: CaptionListRow;
	}): TextElement | null => {
		for (const track of tracks) {
			if (track.id !== row.trackId) {
				continue;
			}
			const element = track.elements.find(
				(candidate) => candidate.id === row.elementId,
			);
			return element?.type === "text" ? element : null;
		}
		return null;
	};

	const parsedMaxChars = Number.parseInt(maxCharsText, 10);
	const maxChars = Number.isFinite(parsedMaxChars) ? parsedMaxChars : 32;

	const commit = ({
		row,
		nextContent,
	}: {
		row: CaptionListRow;
		nextContent: string;
	}) => {
		const patch = contentPatchIfChanged({ row, nextContent });
		if (!patch) {
			return;
		}

		editor.timeline.updateElements({
			updates: toTimelineUpdates({
				updates: buildContentUpdates({ tracks, patches: [patch] }),
			}),
		});
	};

	const commitPatches = ({
		patches,
	}: {
		patches: readonly CaptionContentPatch[];
	}) => {
		if (patches.length === 0) {
			return;
		}

		editor.timeline.updateElements({
			updates: toTimelineUpdates({
				updates: buildContentUpdates({ tracks, patches }),
			}),
		});
	};

	const wrapAll = () => {
		const patches: CaptionContentPatch[] = [];
		for (const row of rows) {
			const patch = contentPatchIfChanged({
				row,
				nextContent: wrapToMaxChars({ text: row.content, maxChars }),
			});
			if (patch) {
				patches.push(patch);
			}
		}

		commitPatches({ patches });
		toast.success(`Wrapped ${patches.length} captions`);
	};

	const joinAll = () => {
		const patches: CaptionContentPatch[] = [];
		for (const row of rows) {
			const patch = contentPatchIfChanged({
				row,
				nextContent: unwrapLines({ text: row.content }),
			});
			if (patch) {
				patches.push(patch);
			}
		}

		commitPatches({ patches });
		toast.success(`Joined ${patches.length} captions`);
	};

	const seek = ({ row }: { row: CaptionListRow }) => {
		editor.playback.seek({ time: toMediaTime({ ticks: row.startTime }) });
	};

	const splitPlan = ({ row }: { row: CaptionListRow }) => {
		const element = findTextElement({ row });
		if (!element) {
			return null;
		}

		return planCaptionSplit({
			row: {
				start: element.startTime,
				duration: element.duration,
				text: readContent({ element }),
			},
			splitTicks: currentTicks,
		});
	};

	const split = ({ row }: { row: CaptionListRow }) => {
		const element = findTextElement({ row });
		if (!element) {
			return;
		}

		const plan = splitPlan({ row });
		if (!plan) {
			return;
		}

		const copy: Omit<TextElement, "id"> = {
			...element,
			startTime: toMediaTime({ ticks: plan.second.start }),
			duration: toMediaTime({ ticks: plan.second.duration }),
			params: { ...element.params, content: plan.second.text },
			animations: cloneAnimations({
				animations: element.animations,
				shouldRegenerateKeyframeIds: true,
			}),
		};

		// One undo step: shorten the caption, then add its second half on the same track.
		const command = new BatchCommand([
			new UpdateElementsCommand({
				updates: [
					{
						trackId: row.trackId,
						elementId: row.elementId,
						patch: {
							duration: toMediaTime({ ticks: plan.first.duration }),
							params: { ...element.params, content: plan.first.text },
						},
					},
				],
			}),
			new InsertElementCommand({
				placement: { mode: "explicit", trackId: row.trackId },
				element: copy,
			}),
		]);
		editor.command.execute({ command });
		toast.success("Caption split");
	};

	return (
		<Section showTopBorder showBottomBorder={false}>
			<SectionHeader>
				<SectionTitle>Caption list</SectionTitle>
			</SectionHeader>
			<SectionContent className="flex flex-col gap-2">
				{rows.length === 0 ? (
					<p className="text-muted-foreground text-xs">No captions yet</p>
				) : (
					<>
						<div className="flex items-center gap-2">
							<label
								htmlFor="caption-max-chars"
								className="text-muted-foreground flex-1 text-xs leading-tight"
							>
								Max characters per line
							</label>
							<Input
								id="caption-max-chars"
								type="number"
								min={8}
								max={80}
								value={maxCharsText}
								onChange={({ target }) => setMaxCharsText(target.value)}
								containerClassName="w-16 shrink-0"
								className="h-8"
							/>
						</div>
						<div className="flex gap-2">
							<Button
								type="button"
								variant="outline"
								size="sm"
								className="h-8 flex-1 text-xs"
								onClick={wrapAll}
							>
								Wrap all
							</Button>
							<Button
								type="button"
								variant="outline"
								size="sm"
								className="h-8 flex-1 text-xs"
								onClick={joinAll}
							>
								One line each
							</Button>
						</div>
						<div className="flex max-h-80 flex-col gap-1 overflow-y-auto">
							{rows.map((row) => (
								<CaptionRow
									key={`${row.trackId}-${row.elementId}`}
									row={row}
									canSplit={splitPlan({ row }) !== null}
									onCommit={commit}
									onSeek={seek}
									onSplit={split}
								/>
							))}
						</div>
					</>
				)}
			</SectionContent>
		</Section>
	);
}
