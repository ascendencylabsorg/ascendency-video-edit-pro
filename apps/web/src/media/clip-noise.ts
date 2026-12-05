import { reduceHissInChannels } from "@/export/reduce-hiss";

/** Per-clip switch: the clip asked for its own noise reduction. */
export function shouldReduceClipNoise({
	params,
}: {
	params: Record<string, unknown>;
}): boolean {
	return params.reduceNoise === true;
}

/**
 * Denoises a copy of `buffer`, leaving the source untouched.
 *
 * The source buffer is shared with preview and with every other clip cut from
 * the same media, so it must never be modified in place here.
 */
export function denoisedCopy({
	context,
	buffer,
}: {
	context: BaseAudioContext;
	buffer: AudioBuffer;
}): AudioBuffer {
	const copy = context.createBuffer(
		buffer.numberOfChannels,
		buffer.length,
		buffer.sampleRate,
	);

	const channels: Float32Array[] = [];
	for (let channel = 0; channel < copy.numberOfChannels; channel++) {
		const data = copy.getChannelData(channel);
		data.set(buffer.getChannelData(channel));
		channels.push(data);
	}

	reduceHissInChannels({ channels, sampleRate: copy.sampleRate });

	return copy;
}
