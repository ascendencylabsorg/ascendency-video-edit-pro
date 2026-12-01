const BYTES_PER_SAMPLE = 2;
const WAV_HEADER_BYTES = 44;

/** Joins speech segments with a short silence between them. */
export function joinWithSilence({
	segments,
	sampleRate,
	gapSeconds,
}: {
	segments: Float32Array[];
	sampleRate: number;
	gapSeconds: number;
}): Float32Array {
	const gap = Math.round(sampleRate * gapSeconds);
	const total = segments.reduce((sum, segment) => sum + segment.length, 0) + gap * Math.max(segments.length - 1, 0);
	const output = new Float32Array(total);
	let offset = 0;
	segments.forEach((segment, index) => {
		output.set(segment, offset);
		offset += segment.length + (index < segments.length - 1 ? gap : 0);
	});
	return output;
}

/** Encodes mono float samples (-1..1) as a 16-bit PCM WAV file. */
export function encodeWav({ samples, sampleRate }: { samples: Float32Array; sampleRate: number }): ArrayBuffer {
	const dataBytes = samples.length * BYTES_PER_SAMPLE;
	const buffer = new ArrayBuffer(WAV_HEADER_BYTES + dataBytes);
	const view = new DataView(buffer);
	const writeText = ({ offset, text }: { offset: number; text: string }) => {
		for (let i = 0; i < text.length; i += 1) view.setUint8(offset + i, text.charCodeAt(i));
	};
	writeText({ offset: 0, text: "RIFF" });
	view.setUint32(4, 36 + dataBytes, true);
	writeText({ offset: 8, text: "WAVE" });
	writeText({ offset: 12, text: "fmt " });
	view.setUint32(16, 16, true); // fmt chunk size
	view.setUint16(20, 1, true); // PCM
	view.setUint16(22, 1, true); // mono
	view.setUint32(24, sampleRate, true);
	view.setUint32(28, sampleRate * BYTES_PER_SAMPLE, true);
	view.setUint16(32, BYTES_PER_SAMPLE, true);
	view.setUint16(34, 16, true); // bits per sample
	writeText({ offset: 36, text: "data" });
	view.setUint32(40, dataBytes, true);
	for (let i = 0; i < samples.length; i += 1) {
		const clamped = Math.max(-1, Math.min(1, samples[i]));
		view.setInt16(WAV_HEADER_BYTES + i * BYTES_PER_SAMPLE, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
	}
	return buffer;
}
