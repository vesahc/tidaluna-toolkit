import assert from "node:assert/strict";
import { test } from "node:test";

import { PEAK_BUCKETS, packPeaks, peakBuckets, shapeColumns, unpackPeaks } from "./peaks.ts";

/** A sine-ish signal whose amplitude doubles halfway through. */
function twoLevelSignal(length = 8000): Float32Array {
	const out = new Float32Array(length);
	for (let i = 0; i < length; i++) out[i] = Math.sin(i / 10) * (i < length / 2 ? 0.25 : 0.5);
	return out;
}

test("peakBuckets: silence is zeros", () => {
	const peaks = peakBuckets(new Float32Array(4000), 10);
	assert.deepEqual(peaks, new Array(10).fill(0));
});

test("peakBuckets: empty input still returns n buckets", () => {
	assert.deepEqual(peakBuckets([], 4), [0, 0, 0, 0]);
});

test("peakBuckets: normalises the loudest bucket to 1", () => {
	const peaks = peakBuckets(twoLevelSignal(), 10);
	assert.equal(Math.max(...peaks), 1);
	assert.equal(peaks.length, 10);
	// The quiet half is half as loud in amplitude, so ~0.5 of the loud half.
	assert.ok(peaks[1]! > 0.45 && peaks[1]! < 0.55, `quiet bucket was ${peaks[1]}`);
	assert.ok(peaks[8]! > 0.95, `loud bucket was ${peaks[8]}`);
});

test("peakBuckets: RMS, not the single loudest sample", () => {
	// A lone full-scale spike in a quiet signal has an RMS of ~0.03, six times quieter
	// than ordinary 0.5-amplitude audio, so it must not be drawn as loud as one.
	const samples = new Float32Array(2000).fill(0.001);
	samples[10] = 1;
	for (let i = 1000; i < 2000; i++) samples[i] = Math.sin(i / 10) * 0.5;
	const peaks = peakBuckets(samples, 2);
	assert.ok(peaks[0]! < 0.15, `a lone peak filled the bucket: ${peaks[0]}`);
	assert.ok(peaks[1]! > 0.95);
});

test("peakBuckets: default bucket count is PEAK_BUCKETS", () => {
	assert.equal(peakBuckets(twoLevelSignal(48000)).length, PEAK_BUCKETS);
});

test("shapeColumns: returns cols values in 0..1", () => {
	const peaks = peakBuckets(twoLevelSignal(), PEAK_BUCKETS);
	const cols = shapeColumns(peaks, 120);
	assert.equal(cols.length, 120);
	for (const v of cols) assert.ok(v >= 0 && v <= 1, `out of range: ${v}`);
	// The louder second half is drawn taller on average than the first.
	const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
	assert.ok(avg(cols.slice(70)) > avg(cols.slice(10, 60)));
});

test("shapeColumns: flat loud input still varies a little (rank term)", () => {
	const flat = new Array(600).fill(0.001);
	const cols = shapeColumns(flat, 40);
	assert.equal(cols.length, 40);
	const min = Math.min(...cols);
	const max = Math.max(...cols);
	assert.ok(max - min > 0.05, `flat track had no rise and fall: ${min}..${max}`);
});

test("shapeColumns: empty peaks is zeros, cols <= 0 is empty", () => {
	assert.deepEqual(shapeColumns([], 5), [0, 0, 0, 0, 0]);
	assert.deepEqual(shapeColumns([0.5, 0.5], 0), []);
});

test("packPeaks/unpackPeaks round-trip within one byte", () => {
	const peaks = peakBuckets(twoLevelSignal(), 50);
	const unpacked = unpackPeaks(packPeaks(peaks));
	assert.equal(unpacked.length, peaks.length);
	for (let i = 0; i < peaks.length; i++) assert.ok(Math.abs(unpacked[i]! - peaks[i]!) <= 1 / 255 + 1e-9);
});

test("packPeaks clamps out-of-range values", () => {
	const packed = packPeaks([-1, 0, 2, Number.NaN]);
	const unpacked = unpackPeaks(packed);
	assert.deepEqual(unpacked, [0, 0, 1, 0]);
});
