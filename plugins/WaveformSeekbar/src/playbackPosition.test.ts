import assert from "node:assert/strict";
import { test } from "node:test";

import { MAX_EXTRAPOLATION_MS, positionAt } from "./playbackPosition.ts";

test("paused holds the anchored position however long the anchor has aged", () => {
	assert.equal(positionAt(90, 0, false, 300), 90);
	assert.equal(positionAt(90, 600_000, false, 300), 90);
});

test("playing advances with elapsed time up to the cap", () => {
	assert.ok(Math.abs(positionAt(90, 500, true, 300) - 90.5) < 1e-9);
	assert.ok(Math.abs(positionAt(90, MAX_EXTRAPOLATION_MS, true, 300) - (90 + MAX_EXTRAPOLATION_MS / 1000)) < 1e-9);
});

test("a stale anchor (long pause or dropped signal) never runs away", () => {
	const held = positionAt(90, 180_000, true, 300);
	assert.ok(held <= 90 + MAX_EXTRAPOLATION_MS / 1000, `ran away to ${held}`);
	assert.ok(held < 100);
});

test("position is clamped to the track duration", () => {
	assert.equal(positionAt(299.5, 5000, true, 300), 300);
});

test("junk inputs stay finite and non-negative", () => {
	assert.equal(positionAt(Number.NaN, 500, true, 300), 0.5);
	assert.equal(positionAt(-5, 500, true, 300), 0.5);
	assert.equal(positionAt(90, -1, true, 300), 90);
	assert.equal(positionAt(90, Number.NaN, true, 300), 90);
	assert.equal(positionAt(90, 500, true, 0), 90.5);
	assert.equal(positionAt(90, 500, true, Number.NaN), 90.5);
});
