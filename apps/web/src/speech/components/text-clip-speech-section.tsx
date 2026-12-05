"use client";

import { useState } from "react";
import { toast } from "sonner";
import { UpdateElementsCommand } from "@/commands";
import {
	Section,
	SectionContent,
	SectionFields,
	SectionHeader,
	SectionTitle,
} from "@/components/section";
import { Button } from "@/components/ui/button";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { useEditor } from "@/editor/use-editor";
import { insertFilesAtPlayhead } from "@/media/insert-at-playhead";
import { speechService, type SpeechProgress } from "@/services/speech/service";
import { planTextSpeech, speechTextFromClip } from "@/speech/text-clip-speech";
import { DEFAULT_SPEECH_VOICE, SPEECH_VOICES } from "@/speech/voices";
import { encodeWav } from "@/speech/wav";
import type { TextElement } from "@/timeline";
import { mediaTime, TICKS_PER_SECOND } from "@/wasm";

const SPEECH_SPEED = 1;

/** A file name taken from the first few words of the clip, so the audio track reads well in the timeline. */
function voiceoverFileName({ text }: { text: string }): string {
	const words = text
		.trim()
		.split(/\s+/)
		.slice(0, 5)
		.join(" ")
		.replace(/[^\p{L}\p{N} ]/gu, "");
	return `Voiceover - ${words || "script"}.wav`;
}

function progressLabel({
	progress,
}: {
	progress: SpeechProgress | null;
}): string {
	if (!progress) return "Preparing…";
	if (progress.stage === "loading-model") {
		return `Downloading the voice model… ${progress.progress}%`;
	}
	return `Reading aloud… ${progress.progress}%`;
}

/**
 * Reads one text clip aloud and drops the voice on an audio track at the clip's start. With syncing on, the clip's
 * duration follows the audio in the same undo step, like CapCut's "Sync speech and text".
 */
export function TextClipSpeechSection({
	element,
	trackId,
}: {
	element: TextElement;
	trackId: string;
}) {
	const editor = useEditor();
	const [voiceId, setVoiceId] = useState(DEFAULT_SPEECH_VOICE);
	const [sync, setSync] = useState(true);
	const [isWorking, setIsWorking] = useState(false);
	const [progress, setProgress] = useState<SpeechProgress | null>(null);

	const clipText =
		typeof element.params.content === "string" ? element.params.content : "";
	const speechText = speechTextFromClip({ content: clipText });
	const canRead = speechText.length > 0 && !isWorking;

	const handleReadAloud = async () => {
		if (!canRead) return;
		if (!editor.project.getActive()) {
			toast.error("Open a project first");
			return;
		}
		setIsWorking(true);
		setProgress(null);
		try {
			const { samples, sampleRate } = await speechService.generate({
				text: speechText,
				voiceId,
				speed: SPEECH_SPEED,
				onProgress: setProgress,
			});
			const wav = encodeWav({ samples, sampleRate });
			const file = new File([wav], voiceoverFileName({ text: speechText }), {
				type: "audio/wav",
			});
			const audioSeconds = samples.length / sampleRate;
			const plan = planTextSpeech({
				textStart: element.startTime,
				textDuration: element.duration,
				audioSeconds,
				sync,
				ticksPerSecond: TICKS_PER_SECOND,
			});
			const syncCommand = sync
				? new UpdateElementsCommand({
						updates: [
							{
								trackId,
								elementId: element.id,
								patch: { duration: mediaTime({ ticks: plan.newTextDuration }) },
							},
						],
					})
				: null;
			await insertFilesAtPlayhead({
				editor,
				files: [file],
				at: mediaTime({ ticks: plan.audioStart }),
				extraCommands: syncCommand ? [syncCommand] : [],
			});
			toast.success(
				sync
					? "Speech added and the text synced to it"
					: "Speech added at the clip start",
			);
		} catch (generateError) {
			const message =
				generateError instanceof Error
					? generateError.message
					: "Could not read that text aloud";
			if (message !== "Cancelled") toast.error(message);
		} finally {
			setIsWorking(false);
			setProgress(null);
		}
	};

	return (
		<Section sectionKey={`${element.id}:text-clip-speech`}>
			<SectionHeader>
				<SectionTitle>Read aloud</SectionTitle>
			</SectionHeader>
			<SectionContent>
				<SectionFields>
					<Select
						value={voiceId}
						onValueChange={setVoiceId}
						disabled={isWorking}
					>
						<SelectTrigger aria-label="Voice">
							<SelectValue placeholder="Choose a voice" />
						</SelectTrigger>
						<SelectContent>
							{SPEECH_VOICES.map((voice) => (
								<SelectItem key={voice.id} value={voice.id}>
									{voice.label}
								</SelectItem>
							))}
						</SelectContent>
					</Select>
					<div className="flex items-center justify-between">
						<span className="text-sm">Sync speech and text</span>
						<Switch
							checked={sync}
							disabled={isWorking}
							onCheckedChange={(checked) => setSync(checked)}
						/>
					</div>
					<Button
						type="button"
						variant="secondary"
						size="sm"
						onClick={handleReadAloud}
						disabled={!canRead}
					>
						{isWorking && <Spinner className="mr-1" />}
						{isWorking ? progressLabel({ progress }) : "Read this text aloud"}
					</Button>
					{isWorking && (
						<Button
							type="button"
							variant="outline"
							size="sm"
							onClick={() => speechService.cancel()}
						>
							Cancel
						</Button>
					)}
				</SectionFields>
			</SectionContent>
		</Section>
	);
}
