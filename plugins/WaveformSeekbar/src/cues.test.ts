import assert from "node:assert/strict";
import { test } from "node:test";

import {
	CHECKPOINT_TOLERANCE,
	SLOTS,
	addMarker,
	checkpoints,
	clearSlot,
	emptyMarks,
	formatTime,
	getSlot,
	hasMarks,
	keyForSlot,
	nearestMarkerIndex,
	nextCheckpoint,
	normalizeMarks,
	removeMarkerAt,
	setSlot,
	slotForKey,
} from "./cues.ts";

test("digit keys map to slots, 0 is slot 10", () => {
	assert.equal(slotForKey("1"), 1);
	assert.equal(slotForKey("9"), 9);
	assert.equal(slotForKey("0"), SLOTS);
	assert.equal(slotForKey("x"), undefined);
	assert.equal(slotForKey("10"), undefined);
});

test("keys round-trip through slots", () => {
	for (let slot = 1; slot <= SLOTS; slot++) {
		const key = keyForSlot(slot)!;
		assert.equal(slotForKey(key), slot);
	}
	assert.equal(keyForSlot(0), undefined);
	assert.equal(keyForSlot(SLOTS + 1), undefined);
});

test("setSlot, getSlot, or keep it clean across copies", () => {
	const a = emptyMarks();
	const b = setSlot(a, 3, 61.25);
	assert.equal(getSlot(a, 3), undefined, "original must not change");
	assert.equal(getSlot(b, 3), 61.25);
	const c = setSlot(b, 3, 70);
	assert.equal(getSlot(c, 3), 70, "setting replaces");
});

test("setSlot ignores invalid slots and non-finite times", () => {
	const a = emptyMarks();
	assert.equal(setSlot(a, 0, 10), a);
	assert.equal(setSlot(a, 11, 10), a);
	assert.equal(setSlot(a, 2, Number.NaN), a);
});

test("clearSlot empties only that slot", () => {
	let a = setSlot(emptyMarks(), 1, 5);
	a = setSlot(a, 2, 9);
	const b = clearSlot(a, 1);
	assert.equal(getSlot(b, 1), undefined);
	assert.equal(getSlot(b, 2), 9);
	assert.equal(clearSlot(b, 1), b, "clearing an empty slot is a no-op");
});

test("markers stay sorted and removeMarkerAt removes the right one", () => {
	let m = addMarker(emptyMarks(), 30, "drop");
	m = addMarker(m, 10);
	m = addMarker(m, 20, "intro");
	assert.deepEqual(
		m.markers.map((x) => x.time),
		[10, 20, 30],
	);
	assert.deepEqual(
		m.markers.map((x) => x.label),
		[undefined, "intro", "drop"],
	);
	const after = removeMarkerAt(m, 1);
	assert.deepEqual(
		after.markers.map((x) => x.time),
		[10, 30],
	);
	assert.equal(removeMarkerAt(m, 9), m);
});

test("nearestMarkerIndex finds the closest and ignores slots", () => {
	let m = addMarker(emptyMarks(), 100, "a");
	m = addMarker(m, 300);
	m = setSlot(m, 1, 5);
	assert.equal(nearestMarkerIndex(m, 290), 1);
	assert.equal(nearestMarkerIndex(m, 60), 0);
	assert.equal(nearestMarkerIndex(emptyMarks(), 1), undefined);
});

test("normalizeMarks tolerates missing, short and junk storage", () => {
	const m = normalizeMarks({ slots: [12, "x" as unknown as number, null], markers: [{ time: 5 }, { time: "no" as unknown as number }, { label: "no time" }] });
	assert.equal(m.slots.length, SLOTS);
	assert.equal(m.slots[0], 12);
	assert.equal(m.slots[1], null);
	assert.deepEqual(m.markers, [{ time: 5 }]);
	assert.deepEqual(normalizeMarks(undefined), emptyMarks());
});

test("hasMarks", () => {
	assert.equal(hasMarks(emptyMarks()), false);
	assert.equal(hasMarks(setSlot(emptyMarks(), 1, 3)), true);
	assert.equal(hasMarks(addMarker(emptyMarks(), 3)), true);
});

test("formatTime", () => {
	assert.equal(formatTime(0), "0:00");
	assert.equal(formatTime(59.9), "0:59");
	assert.equal(formatTime(61), "1:01");
	assert.equal(formatTime(3661), "1:01:01");
	assert.equal(formatTime(-5), "0:00");
});

test("checkpoints merges slots and markers, sorted, collapsing ones on top of each other", () => {
	let m = setSlot(emptyMarks(), 2, 60);
	m = addMarker(m, 10);
	m = addMarker(m, 59.95); // on top of the cue: one stop, slot wins
	m = setSlot(m, 1, 120);
	assert.deepEqual(checkpoints(m), [
		{ time: 10 },
		{ time: 60, slot: 2 },
		{ time: 120, slot: 1 },
	]);
	assert.deepEqual(checkpoints(emptyMarks()), []);
});

test("nextCheckpoint steps forward and back skipping what it is sitting on", () => {
	let m = addMarker(emptyMarks(), 10);
	m = addMarker(m, 40);
	m = setSlot(m, 1, 90);

	// From the start, next is the first thing ahead.
	assert.equal(nextCheckpoint(m, 0, 1), 10);
	// Sitting on 40 (within tolerance) with next goes to 90.
	assert.equal(nextCheckpoint(m, 40, 1), 90);
	assert.equal(nextCheckpoint(m, 40.2, 1), 90);
	// Back from 90 goes to 40.
	assert.equal(nextCheckpoint(m, 90, -1), 40);
	assert.equal(nextCheckpoint(m, 90.3, -1), 40);
	// Midway: next is ahead, prev is behind.
	assert.equal(nextCheckpoint(m, 20, 1), 40);
	assert.equal(nextCheckpoint(m, 20, -1), 10);
});

test("nextCheckpoint wraps around when asked and gives undefined when the track has none", () => {
	let m = addMarker(emptyMarks(), 10);
	m = addMarker(m, 40);
	assert.equal(nextCheckpoint(m, 45, 1), 10);
	assert.equal(nextCheckpoint(m, 5, -1), 40);
	assert.equal(nextCheckpoint(m, 45, 1, CHECKPOINT_TOLERANCE, false), undefined);
	assert.equal(nextCheckpoint(m, 5, -1, CHECKPOINT_TOLERANCE, false), undefined);
	assert.equal(nextCheckpoint(emptyMarks(), 5, 1), undefined);
});

test("nextCheckpoint only sees cue slots too", () => {
	let m = setSlot(emptyMarks(), 1, 30);
	m = setSlot(m, 2, 80);
	assert.equal(nextCheckpoint(m, 0, 1), 30);
	assert.equal(nextCheckpoint(m, 30, 1), 80);
	assert.equal(nextCheckpoint(m, 30, -1), 80, "wrap back from the first");
});
