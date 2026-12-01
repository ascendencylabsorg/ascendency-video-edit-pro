"use client";

import { Pause, Play, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SPEEDS, VOICES, useOnboardingStore, type VoiceId } from "./store";
import type { NarrationStatus } from "./narration";

/** Pause/play, speed 0.5×–2× and the voice, all remembered on this device. */
export function NarrationControls({
	status,
	onPlay,
	onPause,
}: {
	status: NarrationStatus;
	onPlay: () => void;
	onPause: () => void;
}) {
	const voice = useOnboardingStore((state) => state.voice);
	const speed = useOnboardingStore((state) => state.speed);
	const setVoice = useOnboardingStore((state) => state.setVoice);
	const setSpeed = useOnboardingStore((state) => state.setSpeed);
	const isPlaying = status === "playing" || status === "loading";
	const stepSpeed = (direction: 1 | -1) => {
		const index = SPEEDS.findIndex((value) => value >= speed);
		const next = SPEEDS[Math.min(SPEEDS.length - 1, Math.max(0, (index === -1 ? SPEEDS.length - 1 : index) + direction))];
		setSpeed(next);
	};

	if (status === "unavailable") {
		return <p className="text-muted-foreground text-xs">Read aloud is not available right now; the text above says it all.</p>;
	}

	return (
		<div className="flex flex-wrap items-center gap-2" role="group" aria-label="Read aloud">
			<Button
				type="button"
				size="sm"
				variant={isPlaying ? "secondary" : "default"}
				onClick={isPlaying ? onPause : onPlay}
				aria-pressed={isPlaying}
				className="gap-1.5"
			>
				{isPlaying ? <Pause className="size-4" /> : status === "ended" ? <RotateCcw className="size-4" /> : <Play className="size-4" />}
				{isPlaying ? "Pause" : status === "ended" ? "Play again" : status === "paused" ? "Resume" : "Read aloud"}
			</Button>
			<div className="border-border flex items-center rounded-md border" role="group" aria-label="Reading speed">
				<Button type="button" size="sm" variant="ghost" className="h-8 px-2" onClick={() => stepSpeed(-1)} aria-label="Slower" disabled={speed <= 0.5}>
					−
				</Button>
				<span className="min-w-[3.2rem] text-center font-mono text-xs tabular-nums" aria-live="polite">
					{speed.toFixed(2).replace(/0$/, "")}×
				</span>
				<Button type="button" size="sm" variant="ghost" className="h-8 px-2" onClick={() => stepSpeed(1)} aria-label="Faster" disabled={speed >= 2}>
					+
				</Button>
			</div>
			<label className="text-muted-foreground flex items-center gap-1.5 text-xs">
				Voice
				<select
					value={voice}
					onChange={(event) => setVoice(event.target.value as VoiceId)}
					className="border-border bg-input text-foreground h-8 rounded-md border px-2 text-xs"
				>
					{VOICES.map((option) => (
						<option key={option.id} value={option.id}>
							{option.name}
						</option>
					))}
				</select>
			</label>
			{status === "blocked" && <span className="text-caution text-xs">Press Read aloud to hear it.</span>}
		</div>
	);
}
