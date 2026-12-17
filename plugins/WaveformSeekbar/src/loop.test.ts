import assert from "node:assert/strict";
import { test } from "node:test";

import { leavesLoopRange, loopBoundsExist, loopRangeFor, loopShouldRestart, LOOP_RESTART_GUARD_MS } from "./loop.ts";

test("loopRangeFor picks the two checkpoints around the playhead", () => {
	const points = [10, 30, 50];
	assert.deepEqual(loopRangeFor(points, 20), { start: 10, end: 30 });
	assert.deepEqual(loopRangeFor(points, 40), { start: 30, end: 50 });
});

test("loopRangeFor loops the first pair before the first mark and the last pair after the last", () => {
	const points = [10, 30, 50];
	assert.deepEqual(loopRangeFor(points, 0), { start: 10, end: 30 });
	assert.deepEqual(loopRangeFor(points, 90), { start: 30, end: 50 });
});

test("loopRangeFor treats the playhead sitting on a checkpoint as the start of that segment", () => {
	const points = [10, 30, 50];
	assert.deepEqual(loopRangeFor(points, 30), { start: 30, end: 50 });
});

test("loopRangeFor needs at least two checkpoints and sorts its input", () => {
	assert.equal(loopRangeFor([], 10), undefined);
	assert.equal(loopRangeFor([10], 10), undefined);
	assert.deepEqual(loopRangeFor([50, 10, 30], 20), { start: 10, end: 30 });
});

test("loopShouldRestart triggers at the end and respects the guard window", () => {
	const range = { start: 10, end: 30 };
	assert.equal(loopShouldRestart(29.9, range, 0, 10_000), false);
	assert.equal(loopShouldRestart(30, range, 0, 10_000), true);
	assert.equal(loopShouldRestart(31, range, 0, 10_000), true);
	// 100 ms after a jump a stale signal still reporting the old end must not re-trigger
	assert.equal(loopShouldRestart(30.5, range, 10_000, 10_100), false);
	assert.equal(loopShouldRestart(30.5, range, 10_000, 10_000 + LOOP_RESTART_GUARD_MS), true);
});

test("leavesLoopRange detects seeks outside the region and allows the bounds", () => {
	const range = { start: 10, end: 30 };
	assert.equal(leavesLoopRange(20, range), false);
	assert.equal(leavesLoopRange(10.01, range), false);
	assert.equal(leavesLoopRange(29.99, range), false);
	assert.equal(leavesLoopRange(5, range), true);
	assert.equal(leavesLoopRange(45, range), true);
});

test("loopBoundsExist survives edits elsewhere but drops when a bound moves or goes", () => {
	const range = { start: 10, end: 30 };
	assert.equal(loopBoundsExist([10, 30], range), true);
	assert.equal(loopBoundsExist([10, 20, 30], range), true);
	assert.equal(loopBoundsExist([10, 35], range), false);
	assert.equal(loopBoundsExist([30], range), false);
});
