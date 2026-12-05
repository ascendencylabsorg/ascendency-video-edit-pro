/* eslint-disable opencut/prefer-object-params -- the BS.1770 formulas read best positionally. */

export interface Biquad {
	b0: number;
	b1: number;
	b2: number;
	a1: number;
	a2: number;
}

/**
 * Design the two K-weighting biquads defined by BS.1770 (libebur128 parametrisation).
 * Stage 1 is a high shelf, stage 2 is a high pass. a0 is normalised to 1.
 */
export function kWeightingFilters(sampleRate: number): [Biquad, Biquad] {
	const stage1 = designHighShelf(sampleRate);
	const stage2 = designHighPass(sampleRate);
	return [stage1, stage2];
}

function designHighShelf(sampleRate: number): Biquad {
	const f0 = 1681.974450955533;
	const gainDb = 3.999843853973347;
	const q = 0.7071752369554196;

	const k = Math.tan((Math.PI * f0) / sampleRate);
	const vh = Math.pow(10, gainDb / 20);
	const vb = Math.pow(vh, 0.4996667741545416);
	const a0 = 1 + k / q + k * k;

	return {
		b0: (vh + (vb * k) / q + k * k) / a0,
		b1: (2 * (k * k - vh)) / a0,
		b2: (vh - (vb * k) / q + k * k) / a0,
		a1: (2 * (k * k - 1)) / a0,
		a2: (1 - k / q + k * k) / a0,
	};
}

function designHighPass(sampleRate: number): Biquad {
	const f0 = 38.13547087602444;
	const q = 0.5003270373238773;

	const k = Math.tan((Math.PI * f0) / sampleRate);
	const d = 1 + k / q + k * k;

	return {
		b0: 1,
		b1: -2,
		b2: 1,
		a1: (2 * (k * k - 1)) / d,
		a2: (1 - k / q + k * k) / d,
	};
}

/**
 * Apply a biquad in direct form I with zero initial state.
 * y[n] = b0 x[n] + b1 x[n-1] + b2 x[n-2] - a1 y[n-1] - a2 y[n-2]
 */
export function applyBiquad(input: ArrayLike<number>, f: Biquad): Float64Array {
	const output = new Float64Array(input.length);
	let x1 = 0;
	let x2 = 0;
	let y1 = 0;
	let y2 = 0;

	for (let i = 0; i < input.length; i++) {
		const x0 = input[i] as number;
		const y0 = f.b0 * x0 + f.b1 * x1 + f.b2 * x2 - f.a1 * y1 - f.a2 * y2;
		output[i] = y0;
		x2 = x1;
		x1 = x0;
		y2 = y1;
		y1 = y0;
	}

	return output;
}
