/**
 * Auto-analysis (issue #8, light half): derive a cue from the stored loudness peaks instead
 * of the audio itself — no extra downloads or decoding. Looks for a quiet intro followed by
 * the first sustained loud section ("drop") and returns it as a labelled cue.
 *
 * Dependency-free so `node --test` can cover it with synthetic peak arrays.
 */

export interface AutoCue {
	time: number;
	kind: "drop";
	label: string;
}

/** Minimum quiet intro before a drop counts (seconds). */
export const AUTO_MIN_INTRO_S = 2;
/** The loud section has to last at least this long to count as a drop (seconds). */
export const AUTO_MIN_SUSTAIN_S = 2;
/** Smoothing window over the peaks, so one transient bucket is not a drop (seconds). */
export const AUTO_SMOOTH_S = 1;
/** Smoothed loudness (0..1 of the track's loudest bucket) that counts as loud. */
export const AUTO_LOUD_LEVEL = 0.55;
/** The intro's mean loudness must stay at or below this for it to count as a quiet intro. */
export const AUTO_QUIET_INTRO_LEVEL = 0.45;
/** The loud section must be at least this much louder than the intro on average. */
export const AUTO_MIN_JUMP = 0.15;

function mean(values: ArrayLike<number>, start: number, end: number): number {
	let sum = 0;
	const count = Math.max(0, end - start);
	for (let i = start; i < end; i++) sum += values[i] ?? 0;
	return count === 0 ? 0 : sum / count;
}

/** Trailing moving average over `window` buckets. */
function trailingMean(peaks: readonly number[], window: number): number[] {
	const out = new Array<number>(peaks.length).fill(0);
	let sum = 0;
	for (let i = 0; i < peaks.length; i++) {
		sum += peaks[i] ?? 0;
		if (i >= window) sum -= peaks[i - window] ?? 0;
		out[i] = sum / Math.min(window, i + 1);
	}
	return out;
}

/**
 * Cues detected from `peaks` (one value per bucket, normalised 0..1) for a track of
 * `duration` seconds. Currently just the first quiet-intro drop; empty when the track
 * starts loud, never gets sustained loud, or the intro is too short.
 */
export function detectAutoCues(peaks: readonly number[], duration: number): AutoCue[] {
	const n = peaks.length;
	if (duration <= 0 || n === 0) return [];
	const bucket = duration / n;
	const smoothBuckets = Math.max(1, Math.round(AUTO_SMOOTH_S / bucket));
	const sustainBuckets = Math.max(1, Math.ceil(AUTO_MIN_SUSTAIN_S / bucket));
	const levels = trailingMean(peaks, smoothBuckets);

	// First run of `sustainBuckets` consecutive smoothed values at/above the loud level
	let runStart = -1;
	for (let i = 0; i <= n - sustainBuckets; i++) {
		if (levels[i]! < AUTO_LOUD_LEVEL) continue;
		let sustained = true;
		for (let j = i + 1; j < i + sustainBuckets; j++) {
			if (levels[j]! < AUTO_LOUD_LEVEL) {
				sustained = false;
				break;
			}
		}
		if (sustained) {
			runStart = i;
			break;
		}
	}
	if (runStart < 0) return [];

	// The trailing average reaches the loud threshold about half a window after the real onset
	const onsetBucket = Math.max(0, runStart - Math.floor((smoothBuckets - 1) / 2));
	const onset = onsetBucket * bucket;
	if (onset < AUTO_MIN_INTRO_S) return [];

	const introMean = mean(peaks, 0, onsetBucket);
	if (introMean > AUTO_QUIET_INTRO_LEVEL) return [];
	const loudEnd = Math.min(n, onsetBucket + Math.max(sustainBuckets, smoothBuckets));
	const loudMean = mean(peaks, onsetBucket, loudEnd);
	if (loudMean < AUTO_LOUD_LEVEL || loudMean - introMean < AUTO_MIN_JUMP) return [];

	return [{ time: Math.round(onset * 1000) / 1000, kind: "drop", label: "drop" }];
}
