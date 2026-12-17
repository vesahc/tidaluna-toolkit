import assert from "node:assert/strict";
import { test } from "node:test";

import { alignLift, LIFT_BREATHING_OPTIONS } from "./layout.ts";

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
