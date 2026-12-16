import assert from "node:assert/strict";
import { test } from "node:test";

import { BAR_GAP, BAR_WIDTH, MIN_BAR_HEIGHT, barsFor, columnCount, fractionAtX } from "./paint.ts";

test("columnCount fits bars and gaps in the width", () => {
	assert.equal(columnCount(300, 2, 1), 100);
	assert.equal(columnCount(303, 2, 1), 101);
	assert.equal(columnCount(2, 2, 1), 1);
	assert.equal(columnCount(1, 2, 1), 0);
	assert.equal(columnCount(0), 0);
});

test("barsFor mirrors bars about the centre and keeps heights even", () => {
	const bars = barsFor([0, 0.5, 1], 30, 20);
	assert.equal(bars.length, 3);
	for (const bar of bars) {
		assert.equal(bar.width, BAR_WIDTH);
		assert.ok(bar.height >= MIN_BAR_HEIGHT);
		assert.ok(bar.height % 2 === 0, `odd height ${bar.height}`);
		assert.ok(bar.y >= 0 && bar.y + bar.height <= 20);
		// mirrored: equal space above and below
		assert.ok(Math.abs(bar.y - (20 - (bar.y + bar.height))) < 1e-9);
	}
	assert.equal(bars[0]!.x, 0);
	assert.equal(bars[1]!.x, BAR_WIDTH + BAR_GAP);
	assert.ok(bars[2]!.height >= bars[1]!.height);
	assert.ok(bars[1]!.height >= bars[0]!.height);
});

test("barsFor never draws past the width or below the minimum", () => {
	const columns = new Array(500).fill(0.001);
	const width = 61;
	const bars = barsFor(columns, width, 20);
	assert.ok(bars.length <= columnCount(width));
	for (const bar of bars) {
		assert.ok(bar.x + bar.width <= width);
		assert.equal(bar.height, MIN_BAR_HEIGHT);
	}
});

test("barsFor on zero width yields no bars", () => {
	assert.deepEqual(barsFor([1, 1], 0, 20), []);
});

test("fractionAtX clamps to 0..1", () => {
	assert.equal(fractionAtX(-10, 200), 0);
	assert.equal(fractionAtX(50, 200), 0.25);
	assert.equal(fractionAtX(300, 200), 1);
	assert.equal(fractionAtX(10, 0), 0);
});
