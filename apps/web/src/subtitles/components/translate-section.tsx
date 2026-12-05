import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import {
	Section,
	SectionContent,
	SectionField,
	SectionFields,
	SectionHeader,
	SectionTitle,
} from "@/components/section";
import { useEditor } from "@/editor/use-editor";
import { translationService } from "@/services/translation/service";
import { TICKS_PER_SECOND, captionListRows } from "../caption-list";
import { collectTextClips } from "../find-replace";
import { insertCaptionChunksAsTextTrack } from "../insert";
import {
	DEFAULT_TARGET_LANGUAGE_CODE,
	TARGET_LANGUAGES,
	translateCaptions,
} from "../translate";
import type { SubtitleCue } from "../types";

export function TranslateSection() {
	const editor = useEditor();
	const [targetCode, setTargetCode] = useState(DEFAULT_TARGET_LANGUAGE_CODE);
	const [step, setStep] = useState<string | null>(null);
	const sceneTracks = useEditor((e) => e.scenes.getActiveScene().tracks);
	const tracks = [
		sceneTracks.main,
		...sceneTracks.overlay,
		...sceneTracks.audio,
	];

	const isTranslating = step !== null;
	const rows = captionListRows({ clips: collectTextClips({ tracks }) });

	const durations = new Map<string, number>();
	for (const track of tracks) {
		for (const element of track.elements) {
			durations.set(`${track.id}:${element.id}`, element.duration);
		}
	}

	const toCues = ({ list }: { list: typeof rows }): SubtitleCue[] =>
		list.map((row) => ({
			text: row.content,
			startTime: row.startTime / TICKS_PER_SECOND,
			duration:
				(durations.get(`${row.trackId}:${row.elementId}`) ?? 0) /
				TICKS_PER_SECOND,
		}));

	const handleTranslate = async () => {
		if (rows.length === 0) {
			toast.info("No captions to translate.");
			return;
		}

		const target = TARGET_LANGUAGES.find(
			(language) => language.code === targetCode,
		);
		if (!target) {
			return;
		}

		setStep("Getting the language model... 0%");
		try {
			const translated = await translateCaptions({
				captions: toCues({ list: rows }),
				translate: (texts) =>
					translationService.translate({
						model: target.model,
						texts,
						onProgress: (progress) => {
							setStep(
								progress.status === "loading-model"
									? `Getting the language model... ${Math.round(progress.progress)}%`
									: "Translating...",
							);
						},
					}),
			});

			insertCaptionChunksAsTextTrack({ editor, captions: translated });
			toast.success(
				`Translated ${translated.length} captions into ${target.label}`,
			);
		} catch (error) {
			console.error("Caption translation failed:", error);
			toast.error(
				error instanceof Error
					? error.message
					: "Could not translate the captions.",
			);
		} finally {
			setStep(null);
		}
	};

	return (
		<Section showTopBorder showBottomBorder={false}>
			<SectionHeader>
				<SectionTitle>Translate</SectionTitle>
			</SectionHeader>
			<SectionContent className="flex flex-col gap-2">
				<SectionFields>
					<SectionField label="From English to">
						<Select
							value={targetCode}
							onValueChange={(value) => setTargetCode(value)}
						>
							<SelectTrigger disabled={isTranslating}>
								<SelectValue placeholder="Select a language" />
							</SelectTrigger>
							<SelectContent>
								{TARGET_LANGUAGES.map((language) => (
									<SelectItem key={language.code} value={language.code}>
										{language.label}
									</SelectItem>
								))}
							</SelectContent>
						</Select>
					</SectionField>
				</SectionFields>
				<Button
					type="button"
					variant="outline"
					size="sm"
					className="h-8 w-full text-xs"
					onClick={() => void handleTranslate()}
					disabled={isTranslating}
				>
					{isTranslating && <Spinner className="mr-1" />}
					{isTranslating ? step : "Translate captions"}
				</Button>
			</SectionContent>
		</Section>
	);
}
