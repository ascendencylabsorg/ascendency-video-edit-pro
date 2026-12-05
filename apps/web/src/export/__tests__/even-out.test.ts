import { describe, expect, test } from "bun:test";
import { evenOutChannels } from "../even-out";

const SAMPLE_RATE = 48_000;
const TONE_HZ = 220;
const QUIET_DB = -30;
const LOUD_DB = -3;
const SECTION_SECONDS = 1;
const TAIL_SECONDS = 0.5;

/** Amplitude of a sine whose peak sits at `db` dBFS. */
const amplitudeFor = ({ db }: { db: number }): number => 10 ** (db / 20);

const sampleCount = (seconds: number): number =>
	Math.round(seconds * SAMPLE_RATE);

const sine = ({
	amplitude,
	seconds,
}: {
	amplitude: number;
	seconds: number;
}): Float32Array => {
	const samples = new Float32Array(sampleCount(seconds));
	for (let i = 0; i < samples.length; i++) {
		samples[i] =
			amplitude * Math.sin((2 * Math.PI * TONE_HZ * i) / SAMPLE_RATE);
	}
	return samples;
};

const concat = ({ parts }: { parts: Float32Array[] }): Float32Array => {
	let length = 0;
	for (const part of parts) length += part.length;
	const out = new Float32Array(length);
	let offset = 0;
	for (const part of parts) {
		out.set(part, offset);
		offset += part.length;
	}
	return out;
};

/** A quiet second followed by a loud second of the same tone. */
const buildStepChannel = ({
	quietDb,
	loudDb,
}: {
	quietDb: number;
	loudDb: number;
}): Float32Array =>
	concat({
		parts: [
			sine({
				amplitude: amplitudeFor({ db: quietDb }),
				seconds: SECTION_SECONDS,
			}),
			sine({
				amplitude: amplitudeFor({ db: loudDb }),
				seconds: SECTION_SECONDS,
			}),
		],
	});

const peakOf = ({
	samples,
	start,
	end,
}: {
	samples: Float32Array;
	start: number;
	end: number;
}): number => {
	let peak = 0;
	for (let i = start; i < end; i++) {
		const magnitude = Math.abs(samples[i] as number);
		if (magnitude > peak) peak = magnitude;
	}
	return peak;
};

const dbOf = ({ value }: { value: number }): number => 20 * Math.log10(value);

const CEILING = 10 ** (-1 / 20);

describe("evenOutChannels", () => {
	const quietTailStart = sampleCount(SECTION_SECONDS - TAIL_SECONDS);
	const quietTailEnd = sampleCount(SECTION_SECONDS);
	const loudTailStart = sampleCount(2 * SECTION_SECONDS - TAIL_SECONDS);
	const loudTailEnd = sampleCount(2 * SECTION_SECONDS);

	test("narrows the gap between the quiet and loud halves", () => {
		const channel = buildStepChannel({ quietDb: QUIET_DB, loudDb: LOUD_DB });
		const channels = [channel];

		const gapBefore =
			dbOf({
				value: peakOf({
					samples: channel,
					start: loudTailStart,
					end: loudTailEnd,
				}),
			}) -
			dbOf({
				value: peakOf({
					samples: channel,
					start: quietTailStart,
					end: quietTailEnd,
				}),
			});

		evenOutChannels({ channels, sampleRate: SAMPLE_RATE });

		const gapAfter =
			dbOf({
				value: peakOf({
					samples: channel,
					start: loudTailStart,
					end: loudTailEnd,
				}),
			}) -
			dbOf({
				value: peakOf({
					samples: channel,
					start: quietTailStart,
					end: quietTailEnd,
				}),
			});

		expect(gapBefore).toBeGreaterThan(26);
		expect(gapAfter).toBeLessThanOrEqual(15);
		expect(gapAfter).toBeLessThan(gapBefore);
	});

	test("keeps every sample under the limiter ceiling", () => {
		const channels = [buildStepChannel({ quietDb: QUIET_DB, loudDb: 0 })];

		evenOutChannels({ channels, sampleRate: SAMPLE_RATE });

		for (const sample of channels[0] as Float32Array) {
			expect(Math.abs(sample)).toBeLessThanOrEqual(CEILING + 1e-6);
		}
	});

	test("keeps the stereo image linked", () => {
		const left = buildStepChannel({ quietDb: QUIET_DB, loudDb: LOUD_DB });
		const input = Float32Array.from(left);
		const right = new Float32Array(left.length);
		for (let i = 0; i < left.length; i++) {
			right[i] = (left[i] as number) * 0.5;
		}

		evenOutChannels({ channels: [left, right], sampleRate: SAMPLE_RATE });

		for (let i = 0; i < left.length; i++) {
			const inLeft = input[i] as number;
			if (inLeft === 0) continue;
			const ratio = (right[i] as number) / (left[i] as number);
			expect(Math.abs(ratio - 0.5)).toBeLessThan(1e-6);
		}
	});

	test("modifies the arrays it is given, in place", () => {
		const left = buildStepChannel({ quietDb: QUIET_DB, loudDb: LOUD_DB });
		const right = buildStepChannel({ quietDb: QUIET_DB, loudDb: LOUD_DB });
		const channels = [left, right];
		const snapshot = Float32Array.from(left);

		evenOutChannels({ channels, sampleRate: SAMPLE_RATE });

		expect(channels[0]).toBe(left);
		expect(channels[1]).toBe(right);
		expect(left).not.toEqual(snapshot);
	});

	test("does nothing for an empty channel list", () => {
		expect(() =>
			evenOutChannels({ channels: [], sampleRate: SAMPLE_RATE }),
		).not.toThrow();
	});
});
