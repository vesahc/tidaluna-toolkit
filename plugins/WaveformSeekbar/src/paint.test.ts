import assert from "node:assert/strict";
import { test } from "node:test";

import { BAR_GAP, BAR_WIDTH, MIN_BAR_HEIGHT, barColor, barsFor, columnCount, fractionAtX, markIndexAtX, markerX, placeBandLabels, powerColor, railBands } from "./paint.ts";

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

test("railBands reserves a band only where a placement needs one", () => {
	assert.deepEqual(railBands(14, "below", "below"), { top: 0, bottom: 14 });
	assert.deepEqual(railBands(14, "below", "beside"), { top: 0, bottom: 14 });
	assert.deepEqual(railBands(14, "above", "beside"), { top: 14, bottom: 0 });
	assert.deepEqual(railBands(14, "above", "below"), { top: 14, bottom: 14 });
	assert.deepEqual(railBands(14, "below", "above"), { top: 14, bottom: 14 });
	assert.deepEqual(railBands(14, "above", "above"), { top: 14, bottom: 0 });
	assert.deepEqual(railBands(0, "above", "above"), { top: 0, bottom: 0 });
});

const overlaps = (a: { x: number; width: number }, b: { x: number; width: number }, gap = 0) => a.x < b.x + b.width + gap && a.x + a.width + gap > b.x;

test("placeBandLabels centres a lone label on its mark", () => {
	assert.deepEqual(placeBandLabels([{ center: 250, width: 12 }], 500), [244]);
});

test("placeBandLabels fans clustered marks out instead of stacking them", () => {
	const centers = [100, 101, 102, 104, 106, 107];
	const requests = centers.map((center) => ({ center, width: 6 }));
	const placed = placeBandLabels(requests, 300, [], 4, 2);
	const rects = placed.map((x) => (x === undefined ? undefined : { x, width: 6 }));
	for (const rect of rects) assert.ok(rect !== undefined, "every single-digit badge fits");
	for (let i = 0; i < rects.length; i++) {
		assert.ok(rects[i]!.x >= 4 && rects[i]!.x + 6 <= 296);
		for (let j = i + 1; j < rects.length; j++) assert.equal(overlaps(rects[i]!, rects[j]!, 2), false, `labels ${i} and ${j} overlap`);
	}
});

test("placeBandLabels avoids the time labels in the same band", () => {
	const avoid = [
		{ x: 4, width: 34 },
		{ x: 462, width: 34 },
	];
	const requests = [
		{ center: 8, width: 6 }, // mark inside the left time area
		{ center: 16, width: 6 }, // second mark also in the left time area
		{ center: 492, width: 6 }, // mark inside the right time area
		{ center: 252, width: 6 },
	];
	const placed = placeBandLabels(requests, 500, avoid, 4, 2);
	for (const x of placed) assert.ok(x !== undefined);
	const rects = placed.map((x, i) => ({ x: x!, width: requests[i]!.width }));
	const all = [...avoid, ...rects];
	for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) assert.equal(overlaps(all[i]!, all[j]!, 2), false, `rects ${i} and ${j} overlap`);
	assert.ok(placed[0]! >= 40, "first mark in the time area sits just right of the elapsed time");
	assert.ok(placed[1]! >= 40 && placed[1] !== placed[0], "second mark in the time area sits beside the first, not on it");
	assert.equal(placed[3], 249, "a mark away from the times stays centred");
});

test("placeBandLabels places the priority label first and hides a label wider than the band", () => {
	const requests = [
		{ center: 100, width: 20 },
		{ center: 104, width: 20 },
	];
	const placed = placeBandLabels(requests, 300, [], 4, 3, 1);
	assert.equal(placed[1], 94, "priority label keeps its own centre");
	assert.ok(placed[0] !== undefined && !overlaps({ x: placed[0], width: 20 }, { x: 94, width: 20 }, 3));
	assert.deepEqual(placeBandLabels([{ center: 50, width: 200 }], 100), [undefined]);
});
