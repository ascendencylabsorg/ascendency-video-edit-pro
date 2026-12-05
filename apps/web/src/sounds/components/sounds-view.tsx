"use client";

import { useCallback, useRef, useState } from "react";
import { toast } from "sonner";
import { PauseIcon, PlayIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { PanelView } from "@/components/editor/panels/assets/views/base-panel";
import {
	Section,
	SectionContent,
	SectionField,
	SectionFields,
} from "@/components/section";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { useSoundsStore } from "@/sounds/sounds-store";
import type { SoundEffect } from "@/sounds/types";

function formatLength({ seconds }: { seconds: number }): string {
	const total = Math.round(seconds);
	const minutes = Math.floor(total / 60);
	return `${minutes}:${String(total % 60).padStart(2, "0")}`;
}

export function SoundsView() {
	const {
		searchResults,
		isSearching,
		isLoadingMore,
		searchError,
		hasNextPage,
		showCommercialOnly,
		toggleCommercialFilter,
		searchSounds,
		lastSearchQuery,
		currentPage,
		addSoundToTimeline,
	} = useSoundsStore();
	const [query, setQuery] = useState("");
	const [playingId, setPlayingId] = useState<string | null>(null);
	const audioRef = useRef<HTMLAudioElement | null>(null);

	const handleSearch = () => {
		if (!query.trim()) return;
		void searchSounds({ query });
	};

	const handleLoadMore = () => {
		if (!lastSearchQuery) return;
		void searchSounds({ query: lastSearchQuery, page: currentPage + 1 });
	};

	const handleCommercialOnlyChange = (checked: boolean) => {
		if (checked === showCommercialOnly) return;
		toggleCommercialFilter();
		if (lastSearchQuery) void searchSounds({ query: lastSearchQuery });
	};

	// One audio element is shared by every row, so only one preview plays at a time.
	const handleTogglePreview = ({ sound }: { sound: SoundEffect }) => {
		const audio = audioRef.current ?? new Audio();
		audioRef.current = audio;
		audio.onended = () => setPlayingId(null);

		const url = sound.previewUrl ?? sound.downloadUrl ?? sound.url;
		if (!url) return;

		if (playingId === sound.id) {
			audio.pause();
			setPlayingId(null);
			return;
		}

		audio.src = url;
		setPlayingId(sound.id);
		audio.play().catch(() => {
			setPlayingId(null);
			toast.error("Could not play that sound");
		});
	};

	const handleAdd = useCallback(
		async ({ sound }: { sound: SoundEffect }) => {
			const added = await addSoundToTimeline({ sound });
			if (added) toast.success(`${sound.name} added`);
		},
		[addSoundToTimeline],
	);

	return (
		<PanelView title="Sounds" contentClassName="px-0 flex flex-col h-full">
			<Section showTopBorder={false} showBottomBorder={false}>
				<SectionContent className="flex flex-col gap-4 pt-1">
					<SectionFields>
						<SectionField label="Search">
							<Input
								size="sm"
								variant="default"
								placeholder="Search sounds"
								aria-label="Search sounds"
								value={query}
								onChange={(event) => setQuery(event.currentTarget.value)}
								onKeyDown={(event) => {
									if (event.key === "Enter") handleSearch();
								}}
								showClearIcon
								onClear={() => setQuery("")}
								className="w-full"
								containerClassName="w-full"
							/>
						</SectionField>
						<div className="flex items-center justify-between gap-2">
							<Label htmlFor="sounds-commercial-only">
								Commercial use only
							</Label>
							<Switch
								id="sounds-commercial-only"
								checked={showCommercialOnly}
								onCheckedChange={handleCommercialOnlyChange}
							/>
						</div>
					</SectionFields>

					{searchError && (
						<div
							role="alert"
							className="bg-destructive/10 border-destructive/20 rounded-md border p-3"
						>
							<p className="text-destructive text-sm">{searchError}</p>
						</div>
					)}

					{searchResults.length === 0 && !isSearching && !searchError && (
						<p className="text-muted-foreground p-4 text-sm">
							Search for a sound, e.g. whoosh, applause, rain.
						</p>
					)}

					{searchResults.length > 0 && (
						<div className="flex flex-col">
							{searchResults.map((sound) => (
								<div
									key={sound.id}
									className="flex flex-col gap-1 border-b py-2"
								>
									<div className="flex items-center gap-2">
										<Button
											variant="ghost"
											size="icon"
											aria-label={
												playingId === sound.id
													? `Pause ${sound.name}`
													: `Play ${sound.name}`
											}
											onClick={() => handleTogglePreview({ sound })}
										>
											<HugeiconsIcon
												icon={playingId === sound.id ? PauseIcon : PlayIcon}
											/>
										</Button>
										<div className="min-w-0 flex-1">
											<div className="flex items-center justify-between gap-2">
												<span className="truncate text-sm">{sound.name}</span>
												<span className="text-muted-foreground text-xs">
													{formatLength({ seconds: sound.duration })}
												</span>
											</div>
											<span className="text-muted-foreground block truncate text-xs">
												{sound.username}
											</span>
										</div>
										<Button
											variant="outline"
											size="sm"
											onClick={() => handleAdd({ sound })}
										>
											Add
										</Button>
									</div>
									{sound.attribution && (
										<p className="text-muted-foreground pl-9 text-xs">
											{sound.attribution}
										</p>
									)}
								</div>
							))}
						</div>
					)}

					{isSearching && (
						<div className="flex justify-center p-4">
							<Spinner />
						</div>
					)}

					{hasNextPage && (
						<Button
							variant="outline"
							className="w-full"
							disabled={isLoadingMore}
							onClick={handleLoadMore}
						>
							{isLoadingMore && <Spinner />}
							Load more
						</Button>
					)}
				</SectionContent>
			</Section>
		</PanelView>
	);
}
