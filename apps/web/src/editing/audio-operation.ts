import { z } from "@/utils/zod";

const seconds = z.number().finite().min(0).max(86_400);
export const duckMusicSchema = z.object({
	kind: z.literal("duck_music"),
	target: z.object({ trackId: z.string().min(1).max(200), elementId: z.string().min(1).max(200) }).strict(),
	underSpeech: z.literal(true),
	reductionDb: z.number().finite().min(6).max(18),
	attackSeconds: z.number().finite().min(0.001).max(10),
	releaseSeconds: z.number().finite().min(0.001).max(10),
	// Absolute ORIGINAL timeline seconds, supplied by the transcript. No guessed speech detection.
	speechSpans: z.array(z.object({ start: seconds, end: seconds }).strict()
		.refine((span) => span.end > span.start, "Speech span must have positive duration")).min(1).max(10_000),
}).strict();

export type DuckMusicOperation = z.infer<typeof duckMusicSchema>;
