import assert from "node:assert/strict";
import { test } from "node:test";

import { alignLift, extendLeftEdge, footerGrowthFor, LIFT_BREATHING_OPTIONS, MAX_FOOTER_GROWTH } from "./layout.ts";

test("footerGrowthFor grows a stock 88 px footer so the rail fits below the controls", () => {
	// Stock TIDAL footer measured 2026-12: 88 px tall, controls 747..787, seekbar row centre 812,
	// footer bottom 833 → no headroom above the controls, rail overhangs the footer by 15 px.
	// With the default 8 px breathing the rail-fit need (15) dominates → 2*15 = 30 px.
	assert.equal(footerGrowthFor(0, 15, 8), 30);
	assert.ok(30 <= MAX_FOOTER_GROWTH);
});

test("footerGrowthFor shrinks back (negative) when the footer already has room to spare", () => {
	// 123 px footer with the genres rows: ~20 px headroom, rail 5 px inside the footer.
	// Lift asks for 12 px less, bottom has 5 px slack → the smaller shrink wins.
	assert.equal(footerGrowthFor(20, -5, 8), -10);
});

test("footerGrowthFor grows for the lift alone when the rail already fits", () => {
	// Only 4 px of headroom for an 8 px breathing target → 4 px more, 8 px of footer height.
	assert.equal(footerGrowthFor(4, -20, 8), 8);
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
