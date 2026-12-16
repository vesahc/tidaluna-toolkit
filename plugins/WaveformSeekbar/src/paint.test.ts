import assert from "node:assert/strict";
import { test } from "node:test";

import { BAR_GAP, BAR_WIDTH, MIN_BAR_HEIGHT, barColor, barsFor, columnCount, fractionAtX, markIndexAtX, markerX, powerColor } from "./paint.ts";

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

test("powerColor is a TidaLuna cyan ramp: light for quiet, dark and saturated for loud", () => {
	const quiet = powerColor(0, true);
	const loud = powerColor(1, true);
	const num = (c: string, re: RegExp) => Number(re.exec(c)![1]);
	assert.ok(quiet.startsWith("hsl("), quiet);
	assert.ok(loud.startsWith("hsl("), loud);
	const qHue = num(quiet, /hsl\((\d+)/), lHue = num(loud, /hsl\((\d+)/);
	assert.ok(qHue >= 180 && qHue <= 195, `quiet hue ${qHue}`);
	assert.ok(lHue >= 195 && lHue <= 215, `loud hue ${lHue}`);
	const qL = num(quiet, /hsl\(\d+, \d+%, (\d+)%\)/), lL = num(loud, /hsl\(\d+, \d+%, (\d+)%\)/);
	assert.ok(qL - lL >= 30, `quiet ${qL}% should be much lighter than loud ${lL}%`);
	const qS = num(quiet, /hsl\(\d+, (\d+)%/), lS = num(loud, /hsl\(\d+, (\d+)%/);
	assert.ok(lS > qS, `loud saturation ${lS} should exceed quiet ${qS}`);
	// unplayed bars are hsla with alpha < 1
	assert.ok(powerColor(0.5, false).startsWith("hsla("));
	assert.ok(/0\.\d+\)$/.test(powerColor(0.5, false)));
	// out-of-range levels clamp rather than throw
	assert.equal(powerColor(5, true), powerColor(1, true));
	assert.equal(powerColor(Number.NaN, true), powerColor(0, true));
});

test("barColor modes: flat accent and monochrome stay within their palettes", () => {
	assert.equal(barColor(0.5, true, "flat"), "hsl(191, 100%, 60%)");
	assert.ok(barColor(0.5, false, "flat").startsWith("hsla(191"));
	assert.equal(barColor(0, true, "mono"), "hsl(0, 0%, 55%)");
	assert.equal(barColor(1, true, "mono"), "hsl(0, 0%, 85%)");
	assert.equal(barColor(0.5, true), barColor(0.5, true, "power"));
	assert.ok(barColor(0.5, false, "mono").startsWith("hsla(0, 0%"));
});

test("markerX sits on the pixel grid and clamps to the rail", () => {
	assert.equal(markerX(0.5, 200), 100.5);
	assert.equal(markerX(-1, 200), 0.5);
	assert.equal(markerX(2, 200), 200.5);
});

test("markIndexAtX finds the nearest marker within the hit distance", () => {
	const markers = [{ frac: 0.25 }, { frac: 0.5 }, { frac: 0.505 }];
	assert.equal(markIndexAtX(markers, 50, 200), 0);
	assert.equal(markIndexAtX(markers, 100, 200), 1, "closer to 0.5 than 0.505");
	assert.equal(markIndexAtX(markers, 101, 200), 2);
	assert.equal(markIndexAtX(markers, 150, 200), undefined, "nothing near 0.75");
	assert.equal(markIndexAtX([], 100, 200), undefined);
	assert.equal(markIndexAtX(markers, 100, 0), undefined);
	// Just outside the default 6 px hit distance
	assert.equal(markIndexAtX(markers, 57, 200), undefined);
});
