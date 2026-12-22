import assert from "node:assert/strict";
import { test } from "node:test";

import { checkpointTimeAt, leavesLoopRange, loopBoundsExist, loopShouldRestart, LOOP_RESTART_GUARD_MS, nextLoop } from "./loop.ts";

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

test("checkpointTimeAt reuses a mark only when the playhead is on it", () => {
	const points = [10, 30, 50];
	assert.equal(checkpointTimeAt(points, 30.02), 30);
	assert.equal(checkpointTimeAt(points, 30.2), undefined);
	assert.equal(checkpointTimeAt(points, 0), undefined);
	assert.equal(checkpointTimeAt([30, 30.04], 30.03), 30.04);
});

test("nextLoop cycles saved loops, wraps, starts at the first and handles empty/unknown", () => {
	const loops = [
		{ start: 10, end: 20 },
		{ start: 30, end: 45 },
	];
	assert.deepEqual(nextLoop(loops, undefined), loops[0]);
	assert.deepEqual(nextLoop(loops, { start: 10, end: 20 }), loops[1]);
	assert.deepEqual(nextLoop(loops, { start: 30, end: 45 }), loops[0]);
	assert.deepEqual(nextLoop(loops, { start: 99, end: 100 }), loops[0]);
	assert.equal(nextLoop([], undefined), undefined);
});
