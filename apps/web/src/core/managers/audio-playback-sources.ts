import type { AudioClipSource } from "@/media/audio";
import { denoisedCopy, shouldReduceClipNoise } from "@/media/clip-noise";
import {
	shouldChangeVoice,
	voiceChangedCopy,
	voiceOf,
} from "@/media/voice";
import { renderRetimedBuffer } from "@/retime";
import { buildAudioGainAutomation, hasAnimatedVolume } from "@/timeline/audio-state";
import { ALL_FORMATS, AudioBufferSink, BlobSource, Input } from "mediabunny";

/**
 * Key for the prepared-clip buffer cache. Includes `reduceNoise` and `voice` so
 * toggling either setting never reuses a buffer prepared under the old one.
 */
export function preparedClipCacheKey({
	clip,
}: {
	clip: AudioClipSource;
}): string {
	return JSON.stringify({
		id: clip.id,
		sourceKey: clip.sourceKey,
		startTime: clip.startTime,
		duration: clip.duration,
		trimStart: clip.trimStart,
		trimEnd: clip.trimEnd,
		retime: clip.retime ?? null,
		reduceNoise: shouldReduceClipNoise({ params: clip.timelineElement.params }),
		voice: voiceOf({ params: clip.timelineElement.params }),
	});
}

/** Decoded media and retimed-buffer ownership, separate from the playback scheduler. */
export class AudioPlaybackSources {
	private sinks = new Map<string, AudioBufferSink>();
	private inputs = new Map<string, Input>();
	private preparedClipBuffers = new Map<string, Promise<AudioBuffer | null>>();
	private decodedBuffers = new Map<string, Promise<AudioBuffer | null>>();
	private readonly getAudioContext: () => AudioContext | null;

	constructor({ getAudioContext }: { getAudioContext: () => AudioContext | null }) {
		this.getAudioContext = getAudioContext;
	}

	dispose(): void {
		for (const input of this.inputs.values()) input.dispose();
		this.inputs.clear();
		this.sinks.clear();
		this.preparedClipBuffers.clear();
		this.decodedBuffers.clear();
	}

	private buildPreparedClipCacheKey({
		clip,
	}: {
		clip: AudioClipSource;
	}): string {
		return preparedClipCacheKey({ clip });
	}

	async getPreparedClipBuffer({
		clip,
	}: {
		clip: AudioClipSource;
	}): Promise<AudioBuffer | null> {
		const cacheKey = this.buildPreparedClipCacheKey({ clip });
		const existing = this.preparedClipBuffers.get(cacheKey);
		if (existing) {
			return existing;
		}

		const promise = (async () => {
			const audioContext = this.getAudioContext();
			if (!audioContext) {
				return null;
			}

			const decodedBuffer = await this.getDecodedBuffer({ clip });
			if (!decodedBuffer) {
				return null;
			}

			const sourceBuffer = shouldReduceClipNoise({
				params: clip.timelineElement.params,
			})
				? denoisedCopy({ context: audioContext, buffer: decodedBuffer })
				: decodedBuffer;

			const voicedBuffer = shouldChangeVoice({
				params: clip.timelineElement.params,
			})
				? await voiceChangedCopy({
						context: audioContext,
						buffer: sourceBuffer,
						voice: voiceOf({ params: clip.timelineElement.params }),
					})
				: sourceBuffer;

			return await renderRetimedBuffer({
				audioContext,
				sourceBuffer: voicedBuffer,
				trimStart: clip.trimStart,
				clipDuration: clip.duration,
				retime: clip.retime,
				maintainPitch: clip.retime?.maintainPitch === true,
			});
		})();

		this.preparedClipBuffers.set(cacheKey, promise);
		return promise;
	}

	private async getDecodedBuffer({
		clip,
	}: {
		clip: AudioClipSource;
	}): Promise<AudioBuffer | null> {
		const existing = this.decodedBuffers.get(clip.sourceKey);
		if (existing) {
			return existing;
		}

		const promise = this.decodeClipBuffer({ clip });
		this.decodedBuffers.set(clip.sourceKey, promise);
		return promise;
	}

	private async decodeClipBuffer({
		clip,
	}: {
		clip: AudioClipSource;
	}): Promise<AudioBuffer | null> {
		const audioContext = this.getAudioContext();
		if (!audioContext) {
			return null;
		}

		const input = new Input({
			source: new BlobSource(clip.file),
			formats: ALL_FORMATS,
		});

		try {
			const audioTrack = await input.getPrimaryAudioTrack();
			if (!audioTrack) {
				return null;
			}

			const sink = new AudioBufferSink(audioTrack);
			const chunks: AudioBuffer[] = [];
			let totalSamples = 0;

			for await (const { buffer } of sink.buffers(0)) {
				chunks.push(buffer);
				totalSamples += buffer.length;
			}

			if (chunks.length === 0) {
				return null;
			}

			const targetSampleRate = audioContext.sampleRate;
			const nativeSampleRate = chunks[0].sampleRate;
			const numChannels = Math.min(2, chunks[0].numberOfChannels);
			const nativeChannels = Array.from(
				{ length: numChannels },
				() => new Float32Array(totalSamples),
			);

			let offset = 0;
			for (const chunk of chunks) {
				for (let channel = 0; channel < numChannels; channel++) {
					nativeChannels[channel].set(
						chunk.getChannelData(Math.min(channel, chunk.numberOfChannels - 1)),
						offset,
					);
				}
				offset += chunk.length;
			}

			const outputSamples = Math.ceil(
				totalSamples * (targetSampleRate / nativeSampleRate),
			);
			const offlineContext = new OfflineAudioContext(
				numChannels,
				outputSamples,
				targetSampleRate,
			);
			const nativeBuffer = audioContext.createBuffer(
				numChannels,
				totalSamples,
				nativeSampleRate,
			);

			for (let channel = 0; channel < numChannels; channel++) {
				nativeBuffer.copyToChannel(nativeChannels[channel], channel);
			}

			const sourceNode = offlineContext.createBufferSource();
			sourceNode.buffer = nativeBuffer;
			sourceNode.connect(offlineContext.destination);
			sourceNode.start(0);

			return await offlineContext.startRendering();
		} catch (error) {
			console.warn("Failed to decode clip audio:", error);
			return null;
		} finally {
			input.dispose();
		}
	}

	async getAudioSink({
		clip,
	}: {
		clip: AudioClipSource;
	}): Promise<AudioBufferSink | null> {
		const existingSink = this.sinks.get(clip.sourceKey);
		if (existingSink) return existingSink;

		try {
			const input = new Input({
				source: new BlobSource(clip.file),
				formats: ALL_FORMATS,
			});
			const audioTrack = await input.getPrimaryAudioTrack();
			if (!audioTrack) {
				input.dispose();
				return null;
			}

			const sink = new AudioBufferSink(audioTrack);
			this.inputs.set(clip.sourceKey, input);
			this.sinks.set(clip.sourceKey, sink);
			return sink;
		} catch (error) {
			console.warn("Failed to initialize audio sink:", error);
			return null;
		}
	}
}

type GainAutomation = {
	[Key in "cancelScheduledValues" | "setValueAtTime" | "linearRampToValueAtTime"]: (...args: Parameters<AudioParam[Key]>) => unknown;
};

export function scheduleClipGainAutomation({
	audioContext,
	clip,
	clipGain,
	startTimestamp,
	startLocalTime,
}: {
	audioContext: Pick<AudioContext, "currentTime">;
	clip: AudioClipSource;
	clipGain: { gain: GainAutomation };
	startTimestamp: number;
	startLocalTime: number;
}): void {
	clipGain.gain.cancelScheduledValues(startTimestamp);
	clipGain.gain.setValueAtTime(clip.volume, startTimestamp);

	if (!hasAnimatedVolume({ element: clip.timelineElement })) {
		return;
	}

	const points = buildAudioGainAutomation({
		element: clip.timelineElement,
		fromLocalTime: startLocalTime,
		toLocalTime: clip.duration,
	});

	if (points.length === 0) {
		return;
	}

	clipGain.gain.setValueAtTime(points[0].gain, startTimestamp);
	for (let index = 1; index < points.length; index++) {
		const point = points[index];
		const pointTimestamp =
			startTimestamp + (point.localTime - startLocalTime);
		if (pointTimestamp < audioContext.currentTime) {
			continue;
		}

		clipGain.gain.linearRampToValueAtTime(point.gain, pointTimestamp);
	}
}

