/**
 * Turning a text clip into speech. Everything here is pure so the panel only has to wire it to the editor.
 */

const SENTENCE_END = /[.!?…]["'”’)\]]?$/;

/**
 * The words a text clip is read from. Each line that runs into the next without ending punctuation gets a full stop,
 * so the voice pauses where the author pressed Enter instead of running the lines together.
 */
export function speechTextFromClip({ content }: { content: string }): string {
	const lines = content
		.split("\n")
		.map((line) => line.trim())
		.filter((line) => line !== "");
	if (lines.length === 0) return "";
	return lines
		.map((line, index) =>
			index === lines.length - 1 || SENTENCE_END.test(line) ? line : `${line}.`,
		)
		.join(" ");
}

/** The text clip duration that matches the spoken audio, never shorter than a single tick. */
export function syncDurationTicks({
	audioSeconds,
	ticksPerSecond,
}: {
	audioSeconds: number;
	ticksPerSecond: number;
}): number {
	return Math.max(1, Math.round(audioSeconds * ticksPerSecond));
}

export type TextSpeechPlan = {
	audioStart: number;
	newTextDuration: number;
};

/**
 * Where the voice goes and how long the text clip becomes. The voice always starts with the clip; only syncing changes
 * the clip, stretching or shortening it to the length of the audio.
 */
export function planTextSpeech({
	textStart,
	textDuration,
	audioSeconds,
	sync,
	ticksPerSecond,
}: {
	textStart: number;
	textDuration: number;
	audioSeconds: number;
	sync: boolean;
	ticksPerSecond: number;
}): TextSpeechPlan {
	return {
		audioStart: textStart,
		newTextDuration: sync
			? syncDurationTicks({ audioSeconds, ticksPerSecond })
			: textDuration,
	};
}
