/**
 * Iterative radix-2 Cooley-Tukey FFT.
 *
 * Pure function: the input frame is never mutated; the transform runs on a copy.
 */

const isPowerOfTwo = (value: number): boolean =>
	value >= 2 && (value & (value - 1)) === 0;

export function fftMagnitudes(frame: Float32Array): Float32Array {
	const n = frame.length;
	if (!isPowerOfTwo(n)) {
		throw new RangeError("FFT length must be a power of two");
	}

	const real = new Float64Array(n);
	const imag = new Float64Array(n);
	for (let i = 0; i < n; i++) real[i] = frame[i] as number;

	// Bit-reversal permutation.
	let j = 0;
	for (let i = 1; i < n; i++) {
		let bit = n >> 1;
		while ((j & bit) !== 0) {
			j ^= bit;
			bit >>= 1;
		}
		j ^= bit;
		if (i < j) {
			const tempReal = real[i] as number;
			real[i] = real[j] as number;
			real[j] = tempReal;
			const tempImag = imag[i] as number;
			imag[i] = imag[j] as number;
			imag[j] = tempImag;
		}
	}

	// Twiddles computed once per transform length.
	const half = n >> 1;
	const cosTable = new Float64Array(half);
	const sinTable = new Float64Array(half);
	for (let k = 0; k < half; k++) {
		const angle = (2 * Math.PI * k) / n;
		cosTable[k] = Math.cos(angle);
		sinTable[k] = Math.sin(angle);
	}

	for (let size = 2; size <= n; size <<= 1) {
		const step = size >> 1;
		const stride = n / size;
		for (let start = 0; start < n; start += size) {
			for (let k = 0; k < step; k++) {
				const twiddle = k * stride;
				const wr = cosTable[twiddle] as number;
				const wi = -(sinTable[twiddle] as number);
				const a = start + k;
				const b = a + step;
				const tr = wr * (real[b] as number) - wi * (imag[b] as number);
				const ti = wr * (imag[b] as number) + wi * (real[b] as number);
				real[b] = (real[a] as number) - tr;
				imag[b] = (imag[a] as number) - ti;
				real[a] = (real[a] as number) + tr;
				imag[a] = (imag[a] as number) + ti;
			}
		}
	}

	const magnitudes = new Float32Array(half + 1);
	for (let k = 0; k <= half; k++) {
		const re = real[k] as number;
		const im = imag[k] as number;
		magnitudes[k] = Math.sqrt(re * re + im * im);
	}
	return magnitudes;
}
