import assert from "node:assert/strict";
import { test } from "node:test";

import { alignLift, extendLeftEdge, LIFT_BREATHING_OPTIONS, MAX_FOOTER_GROWTH, STACK_BOTTOM_MARGIN, STACK_MIDDLE_MARGIN, STACK_TOP_MARGIN, stackedFooterHeight } from "./layout.ts";

test("stackedFooterHeight is buttons + rail + 2 px top + 6 px middle + 3 px bottom", () => {
	// Stock TIDAL footer probe: playback row 40 px, rail = waveform + 14 px label band.
	assert.equal(STACK_TOP_MARGIN, 2);
	assert.equal(STACK_BOTTOM_MARGIN, 3);
	assert.equal(STACK_MIDDLE_MARGIN, 6);
	assert.equal(stackedFooterHeight(40, 40 + 14), 105);
	// Each +4 px of setting grows the waveform → footers 109 / 113 / 117 / 121.
	assert.equal(stackedFooterHeight(40, 44 + 14), 109);
	assert.equal(stackedFooterHeight(40, 56 + 14), 121);
	assert.ok(121 - 88 <= MAX_FOOTER_GROWTH);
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
