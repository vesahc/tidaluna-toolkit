import assert from "node:assert/strict";
import { test } from "node:test";

import { detectAutoCues } from "./autoCues.ts";

/** Build a 1200-bucket shape: `intro` level for `introSeconds`, then `loud` level. */
function testPeaks(introSeconds: number, duration: number, intro = 0.15, loud = 0.9): number[] {
	const n = 1200;
	const boundary = Math.round((introSeconds / duration) * n);
	return Array.from({ length: n }, (_, i) => (i < boundary ? intro : loud));
}

test("detects a quiet intro followed by a drop within a few buckets", () => {
	const duration = 240;
	const peaks = testPeaks(30, duration);
	const cues = detectAutoCues(peaks, duration);
	assert.equal(cues.length, 1);
	assert.equal(cues[0]!.label, "drop");
	assert.equal(cues[0]!.kind, "drop");
	assert.ok(Math.abs(cues[0]!.time - 30) <= 0.5, `drop at ${cues[0]!.time}, expected ~30`);
});

test("scales with track duration", () => {
	const duration = 600;
	const peaks = testPeaks(120, duration);
	const cues = detectAutoCues(peaks, duration);
	assert.equal(cues.length, 1);
	assert.ok(Math.abs(cues[0]!.time - 120) <= 1, `drop at ${cues[0]!.time}, expected ~120`);
});

test("no cue when the track starts loud", () => {
	assert.deepEqual(detectAutoCues(testPeaks(0, 200), 200), []);
});

test("no cue when the intro is shorter than the minimum", () => {
	assert.deepEqual(detectAutoCues(testPeaks(1, 200), 200), []);
});

test("no cue for a quiet track that never gets loud", () => {
	const peaks = new Array<number>(1200).fill(0.2);
	assert.deepEqual(detectAutoCues(peaks, 240), []);
});

test("a brief loud blip inside a quiet intro is not a drop", () => {
	const duration = 240;
	const peaks = testPeaks(60, duration);
	// 1 second of loud, then quiet again
	const blipStart = Math.round((20 / duration) * 1200);
	const blipEnd = Math.round((21 / duration) * 1200);
	for (let i = blipStart; i < blipEnd; i++) peaks[i] = 0.95;
	const cues = detectAutoCues(peaks, duration);
	assert.equal(cues.length, 1);
	assert.ok(Math.abs(cues[0]!.time - 60) <= 0.5, `blip won at ${cues[0]!.time}, expected ~60`);
});

test("no cue when the intro is loud enough to not count as quiet", () => {
	const duration = 240;
	const peaks = testPeaks(30, duration, 0.5, 0.9);
	assert.deepEqual(detectAutoCues(peaks, duration), []);
});

test("empty or invalid input returns no cues", () => {
	assert.deepEqual(detectAutoCues([], 240), []);
	assert.deepEqual(detectAutoCues([0.1, 0.9], 0), []);
});
