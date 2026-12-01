"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { PanelView } from "@/components/editor/panels/assets/views/base-panel";
import { Section, SectionContent, SectionField, SectionFields } from "@/components/section";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { useEditor } from "@/editor/use-editor";
import { insertFilesAtPlayhead } from "@/media/insert-at-playhead";
import { speechService, type SpeechProgress } from "@/services/speech/service";
import {
	DEFAULT_SPEECH_VOICE,
	MAX_SPEECH_SPEED,
	MIN_SPEECH_SPEED,
	SPEECH_VOICES,
} from "@/speech/voices";
import { encodeWav } from "@/speech/wav";

const MAX_SCRIPT_CHARACTERS = 5000;
const SPEED_STEP = 0.05;

function progressLabel(progress: SpeechProgress | null): string {
	if (!progress) return "Preparing…";
	if (progress.stage === "loading-model") {
		return `Downloading the voice model… ${progress.progress}%`;
	}
	return `Reading aloud… ${progress.progress}%`;
}

function voiceoverFileName(script: string): string {
	const words = script.trim().split(/\s+/).slice(0, 5).join(" ").replace(/[^\p{L}\p{N} ]/gu, "");
	return `Voiceover - ${words || "script"}.wav`;
}

export function ReadAloudView() {
	const editor = useEditor();
	const [script, setScript] = useState("");
	const [voiceId, setVoiceId] = useState(DEFAULT_SPEECH_VOICE);
	const [speed, setSpeed] = useState(1);
	const [isWorking, setIsWorking] = useState(false);
	const [progress, setProgress] = useState<SpeechProgress | null>(null);
	const [error, setError] = useState<string | null>(null);

	const trimmed = script.trim();
	const canGenerate = trimmed.length > 0 && !isWorking;

	const handleGenerate = async () => {
		if (!canGenerate) return;
		if (!editor.project.getActive()) {
			toast.error("Open a project first");
			return;
		}
		setIsWorking(true);
		setError(null);
		setProgress(null);
		try {
			const { samples, sampleRate } = await speechService.generate({
				text: trimmed,
				voiceId,
				speed,
				onProgress: setProgress,
			});
			const wav = encodeWav({ samples, sampleRate });
			const file = new File([wav], voiceoverFileName(trimmed), { type: "audio/wav" });
			await insertFilesAtPlayhead({ editor, files: [file] });
			toast.success("Voiceover added to the timeline");
		} catch (generateError) {
			const message = generateError instanceof Error ? generateError.message : "Could not read that text aloud";
			if (message !== "Cancelled") setError(message);
		} finally {
			setIsWorking(false);
			setProgress(null);
		}
	};

	return (
		<PanelView title="Read aloud" contentClassName="px-0 flex flex-col h-full">
			<Section showTopBorder={false} showBottomBorder={false} className="flex-1">
				<SectionContent className="flex h-full flex-col gap-4 pt-1">
					<SectionFields>
						<SectionField label="Script">
							<Textarea
								aria-label="Script to read aloud"
								placeholder="Type or paste what you want read aloud."
								value={script}
								maxLength={MAX_SCRIPT_CHARACTERS}
								onChange={(event) => setScript(event.currentTarget.value)}
								className="min-h-40 resize-y"
								disabled={isWorking}
							/>
							<span className="text-muted-foreground text-xs">
								{script.length.toLocaleString()} / {MAX_SCRIPT_CHARACTERS.toLocaleString()}
							</span>
						</SectionField>
						<SectionField label="Voice">
							<Select value={voiceId} onValueChange={setVoiceId} disabled={isWorking}>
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
						</SectionField>
						<SectionField label={`Speed ${speed.toFixed(2)}×`}>
							<Slider
								aria-label="Speaking speed"
								min={MIN_SPEECH_SPEED}
								max={MAX_SPEECH_SPEED}
								step={SPEED_STEP}
								value={[speed]}
								onValueChange={([value]) => setSpeed(value)}
								disabled={isWorking}
							/>
						</SectionField>
					</SectionFields>

					<p className="text-muted-foreground text-xs leading-relaxed">
						The voice is generated on your computer. The first time, the voice model (about 92 MB) downloads from
						Hugging Face and is then kept by your browser. Your script never leaves your device.
					</p>

					<div className="mt-auto flex flex-col gap-2">
						<Button
							type="button"
							className="bg-primary text-primary-foreground hover:bg-primary/90 w-full"
							onClick={handleGenerate}
							disabled={!canGenerate}
						>
							{isWorking && <Spinner className="mr-1" />}
							{isWorking ? progressLabel(progress) : "Add voiceover at playhead"}
						</Button>
						{isWorking && (
							<Button type="button" variant="outline" className="w-full" onClick={() => speechService.cancel()}>
								Cancel
							</Button>
						)}
					</div>
					{error && (
						<div role="alert" className="bg-destructive/10 border-destructive/20 rounded-md border p-3">
							<p className="text-destructive text-sm">{error}</p>
						</div>
					)}
				</SectionContent>
			</Section>
		</PanelView>
	);
}
