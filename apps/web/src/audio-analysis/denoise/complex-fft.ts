/**
 * Iterative radix-2 Cooley-Tukey complex FFT.
 *
 * This is the one place in the denoise folder that writes into its inputs:
 * `re` and `im` hold the signal on the way in and the transform on the way
 * out. Everything else in the folder returns fresh arrays so the decoded
 * audio a caller hands us is never touched.
 */

const isPowerOfTwo = ({ value }: { value: number }): boolean =>
	Number.isInteger(value) && value >= 2 && (value & (value - 1)) === 0;

export function fftInPlace({
	re,
	im,
	inverse = false,
}: {
	re: Float64Array;
	im: Float64Array;
	inverse?: boolean;
}): void {
	const n = re.length;
	if (!isPowerOfTwo({ value: n }) || im.length !== n) {
		throw new RangeError("FFT length must be a power of two of at least 2");
	}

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
			const tempReal = re[i] as number;
			re[i] = re[j] as number;
			re[j] = tempReal;
			const tempImag = im[i] as number;
			im[i] = im[j] as number;
			im[j] = tempImag;
		}
	}

	// Twiddles computed once per transform length. The inverse uses the
	// conjugate signs and scales by 1/n at the end.
	const half = n >> 1;
	const sign = inverse ? 1 : -1;
	const cosTable = new Float64Array(half);
	const sinTable = new Float64Array(half);
	for (let k = 0; k < half; k++) {
		const angle = (2 * Math.PI * k) / n;
		cosTable[k] = Math.cos(angle);
		sinTable[k] = sign * Math.sin(angle);
	}

	for (let size = 2; size <= n; size <<= 1) {
		const step = size >> 1;
		const stride = n / size;
		for (let start = 0; start < n; start += size) {
			for (let k = 0; k < step; k++) {
				const twiddle = k * stride;
				const wr = cosTable[twiddle] as number;
				const wi = sinTable[twiddle] as number;
				const a = start + k;
				const b = a + step;
				const tr = wr * (re[b] as number) - wi * (im[b] as number);
				const ti = wr * (im[b] as number) + wi * (re[b] as number);
				re[b] = (re[a] as number) - tr;
				im[b] = (im[a] as number) - ti;
				re[a] = (re[a] as number) + tr;
				im[a] = (im[a] as number) + ti;
			}
		}
	}

	if (inverse) {
		for (let i = 0; i < n; i++) {
			re[i] = (re[i] as number) / n;
			im[i] = (im[i] as number) / n;
		}
	}
}
