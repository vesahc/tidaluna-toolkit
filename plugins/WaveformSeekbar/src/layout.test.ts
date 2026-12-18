import assert from "node:assert/strict";
import { test } from "node:test";

import { alignLift, centeredLift, extendLeftEdge, footerGrowthTarget, LIFT_BREATHING_OPTIONS, MAX_FOOTER_GROWTH } from "./layout.ts";

test("centeredLift keeps equal top and bottom margins on a grown footer", () => {
	// Stock footer grown to 126 / 134 / 150 at lift 4 / 8 / 16: headroom 19/23/31, rail 4/8/16 px
	// inside the footer bottom → lift 15 every time, margins 6/10/18 top and bottom, 20 px gap.
	assert.equal(centeredLift(19, -4), 15);
	assert.equal(centeredLift(23, -8), 15);
	assert.equal(centeredLift(31, -16), 15);
});

test("footerGrowthTarget grows a stock 88 px footer so the rail fits below the controls", () => {
	// Stock TIDAL footer measured 2026-12: 88 px tall, controls 747..787, seekbar row centre 812,
	// footer bottom 833 → the 54 px rail overhangs the footer bottom by 15 px → +30 px fit.
	// None (lift 0) leaves TIDAL's footer alone.
	assert.equal(footerGrowthTarget(0, 15, 0), 0);
	assert.equal(footerGrowthTarget(0, 15, 4), 38);
	assert.ok(38 <= MAX_FOOTER_GROWTH);
});

test("footerGrowthTarget adds 2 px of footer height per px of extra lift on top of the fit", () => {
	// Stock footer at the default 8 px breathing: 30 fit + 16 lift = 46 → footer 88 → 134.
	assert.equal(footerGrowthTarget(0, 15, 8), 46);
	assert.equal(footerGrowthTarget(0, 15, 16), 62);
	// Already grown 46 px: rail sits 8 px inside → fit correction is 46 - 16 = 30 → stays 46.
	assert.equal(footerGrowthTarget(46, -8, 8), 46);
});

test("footerGrowthTarget leaves a footer that is already tall enough untouched at every lift", () => {
	// 123 px genres/date footer where the rail already fits: no growth, the lift moves the controls inside it.
	assert.equal(footerGrowthTarget(0, -10, 4), 0);
	assert.equal(footerGrowthTarget(0, -10, 8), 0);
	assert.equal(footerGrowthTarget(0, -10, 0), 0);
});

test("LIFT_BREATHING_OPTIONS offers the default 8 px among ascending choices", () => {
	assert.deepEqual([...LIFT_BREATHING_OPTIONS], [0, 4, 8, 12, 16]);
});

test("alignLift returns 0 when the row is already level with the target", () => {
	assert.equal(alignLift({ top: 623, height: 40 }, { top: 623, height: 40 }, 603), 0);
});

test("alignLift lifts a lower row by the centre difference", () => {
	// Now Playing footer: utility row at y643..683, playback row at y623..663
	assert.equal(alignLift({ top: 643, height: 40 }, { top: 623, height: 40 }, 603), 20);
});

test("alignLift aligns centres when the boxes have different heights", () => {
	// utility buttons 32 px centred at 663; playback row 40 px centred at 643
	assert.equal(alignLift({ top: 647, height: 32 }, { top: 623, height: 40 }, 603), 20);
});

test("alignLift never asks for more lift than the room above the row", () => {
	assert.equal(alignLift({ top: 648, height: 40 }, { top: 603, height: 40 }, 643), 5);
});

test("alignLift goes negative when the row sits above the target so the lift settles back", () => {
	assert.equal(alignLift({ top: 613, height: 40 }, { top: 633, height: 40 }, 603), -20);
});

test("extendLeftEdge starts just past the info block when it gains real room", () => {
	// 1304-wide window: info block ends x306, scrubber row starts x457
	assert.equal(extendLeftEdge(457, 306, 8), 314);
});

test("extendLeftEdge keeps the row's own left edge when the gap is too small", () => {
	// 8 px past the info block leaves under 16 px of gain → not worth moving the edge
	assert.equal(extendLeftEdge(320, 306, 8), 320);
	// at the 1046-wide viewport (info ends 306, row starts 338) there is a 24 px gain → extends
	assert.equal(extendLeftEdge(338, 306, 8), 314);
});

test("extendLeftEdge ignores an info block that overlaps the row", () => {
	assert.equal(extendLeftEdge(338, 400, 8), 338);
});
