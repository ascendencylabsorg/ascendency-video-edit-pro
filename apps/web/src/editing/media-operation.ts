import { z } from "@/utils/zod";
import { VOLUME_DB_MIN, VOLUME_DB_MAX } from "@/timeline/audio-constants";

const id = z.string().min(1).max(200);
const seconds = z.number().finite().min(0).max(86_400);
const fraction = z.number().finite().min(0).max(1);

export const insertMediaSchema = z.object({
	kind: z.literal("insert_media"),
	source: z.union([
		z.object({ library: id }).strict(),
		z.object({ assetId: id }).strict(),
	]),
	startSeconds: seconds,
	durationSeconds: z.number().finite().min(0.001).max(86_400).optional(),
	track: id.optional(),
	volumeDb: z.number().finite().min(VOLUME_DB_MIN).max(VOLUME_DB_MAX).optional(),
	fadeInSeconds: seconds.optional(),
	fadeOutSeconds: seconds.optional(),
	trimStartSeconds: seconds.optional(),
	position: z.object({ x: fraction, y: fraction }).strict().optional(),
	scale: z.number().finite().min(0.01).max(10).optional(),
}).strict();

export type InsertMediaOperation = z.infer<typeof insertMediaSchema>;
