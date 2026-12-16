/**
 * Loudness fingerprint of a track, from which the seekbar draws its bars.
 *
 * The numbers come from Waves' waveform seekbar (https://github.com/iamprivacy/Waves):
 * decode to 8 kHz mono, RMS per bucket, normalised to the loudest bucket. RMS rather than
 * the loudest sample, because a modern master hits near full scale almost constantly and
 * a peak-per-slice shape of a loud song collapses into one solid block. See
 * THIRD_PARTY_NOTICES.md.
 */

/** Buckets stored per track. 1200 is ~0.2 s of a four minute track each, enough to show drum hits. */
export const PEAK_BUCKETS = 1200;

/** Sample rate the track is decoded at before bucketing. 8 kHz mono is plenty for a shape. */
export const DECODE_RATE = 8000;

/**
 * `n` buckets of RMS loudness across `samples`, normalised so the loudest bucket is 1.
 * Silence, or no samples, is `n` zeros.
 */
export function peakBuckets(samples: ArrayLike<number>, n: number = PEAK_BUCKETS): number[] {
	const total = samples.length;
	if (total === 0 || n <= 0) return new Array<number>(Math.max(0, n)).fill(0);

	const out: number[] = [];
	for (let bucket = 0; bucket < n; bucket++) {
		const start = Math.floor((bucket * total) / n);
		const end = Math.min(total, Math.max(start + 1, Math.floor(((bucket + 1) * total) / n)));
		if (start >= total) {
			out.push(0);
			continue;
		}
		let acc = 0;
		for (let i = start; i < end; i++) {
			const v = samples[i]!;
			acc += v * v;
		}
		out.push(Math.sqrt(acc / (end - start)));
	}

	let top = 0;
	for (const v of out) if (v > top) top = v;
	if (top === 0) return new Array<number>(n).fill(0);
	return out.map((v) => Math.round((v / top) * 1000) / 1000);
}

/**
 * Turn the buckets into `cols` column heights, 0..1, for the rail.
 *
 * Mean loudness per column on a dB scale, floored at the 10th percentile minus 12 dB, so
 * the quiet tenth of a track sits at a fifth of the height and the loudest at full. Two
 * thirds height, plus a third of each column's rank among the others: even a dense song
 * keeps some rise and fall.
 */
export function shapeColumns(peaks: readonly number[], cols: number): number[] {
	if (cols <= 0) return [];
	const n = peaks.length;
	if (n === 0) return new Array<number>(cols).fill(0);

	const means: number[] = [];
	for (let c = 0; c < cols; c++) {
		const a = Math.floor((c * n) / cols);
		const b = Math.max(a + 1, Math.floor(((c + 1) * n) / cols));
		let sum = 0;
		for (let i = a; i < b && i < n; i++) sum += peaks[i]!;
		means.push(sum / Math.max(1, Math.min(b, n) - a));
	}

	const db = means.map((v) => 20 * Math.log10(Math.max(v, 1e-6)));
	const sorted = [...db].sort((x, y) => x - y);
	const hi = sorted[cols - 1]!;
	const lo = Math.min(sorted[Math.floor(0.1 * (cols - 1))]!, hi - 12);

	const order = db.map((_, i) => i).sort((a, b) => db[a]! - db[b]!);
	const rank = new Array<number>(cols).fill(0);
	order.forEach((idx, r) => {
		rank[idx] = cols > 1 ? r / (cols - 1) : 0;
	});

	const range = hi - lo;
	return db.map((d, i) => {
		const level = range > 0 ? (d - lo) / range : 1;
		const st = Math.min(1, Math.max(0.04, 0.2 + 0.8 * level));
		return st * 0.65 + (0.2 + 0.8 * rank[i]!) * 0.35;
	});
}

/** Quantise buckets to one byte each and base64 them: ~800 characters in plugin storage. */
export function packPeaks(peaks: readonly number[]): string {
	let binary = "";
	for (const p of peaks) {
		const v = Math.min(1, Math.max(0, Number.isFinite(p) ? p : 0));
		binary += String.fromCharCode(Math.round(v * 255));
	}
	return btoa(binary);
}

/** Inverse of {@link packPeaks}. */
export function unpackPeaks(packed: string): number[] {
	const binary = atob(packed);
	const out: number[] = [];
	for (let i = 0; i < binary.length; i++) out.push(binary.charCodeAt(i) / 255);
	return out;
}
