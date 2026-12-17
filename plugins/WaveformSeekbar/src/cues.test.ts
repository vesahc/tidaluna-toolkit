import assert from "node:assert/strict";
import { test } from "node:test";

import {
	CHECKPOINT_TOLERANCE,
	SLOTS,
	addLoop,
	addMarker,
	checkpoints,
	clearSlot,
	emptyMarks,
	formatTime,
	getSlot,
	getSlotLabel,
	hasMarks,
	keyForSlot,
	moveMarker,
	nearestMark,
	nearestMarkerIndex,
	nextCheckpoint,
	normalizeMarks,
	promoteMarkers,
	removeLoop,
	removeMarkerAt,
	setMarkerLabel,
	setSlot,
	setSlotLabel,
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

test("moveMarker moves and re-sorts while keeping the label", () => {
	let m = addMarker(emptyMarks(), 10, "intro");
	m = addMarker(m, 20, "drop");
	m = setSlot(m, 1, 30);
	const moved = moveMarker(m, 0, 25);
	assert.deepEqual(moved.markers, [
		{ time: 20, label: "drop" },
		{ time: 25, label: "intro" },
	]);
	assert.equal(getSlot(moved, 1), 30, "hot cues are left alone");
	assert.equal(m.markers[0]!.time, 10, "original must not change");
	assert.equal(moveMarker(m, 0, 10), m, "no movement is a no-op");
	assert.equal(moveMarker(m, 5, 40), m, "bad index is a no-op");
	assert.equal(moveMarker(m, 0, Number.NaN), m);
});

test("setMarkerLabel trims, cuts, removes on empty and ignores unchanged values", () => {
	let m = addMarker(emptyMarks(), 10);
	const labelled = setMarkerLabel(m, 0, "  chorus  ");
	assert.deepEqual(labelled.markers, [{ time: 10, label: "chorus" }]);
	assert.equal(setMarkerLabel(labelled, 0, "chorus"), labelled, "same label is a no-op");
	const long = setMarkerLabel(m, 0, "x".repeat(100));
	assert.equal(long.markers[0]!.label!.length, 32);
	const cleared = setMarkerLabel(labelled, 0, "   ");
	assert.deepEqual(cleared.markers, [{ time: 10 }]);
	assert.equal(setMarkerLabel(m, 3, "nope"), m);
});

test("hot cue labels live in slotLabels: set, clear with the slot, normalise and survive other edits", () => {
	let m = setSlot(emptyMarks(), 2, 10);
	m = setSlotLabel(m, 2, " Drop ");
	assert.equal(getSlotLabel(m, 2), "Drop");
	assert.equal(getSlotLabel(m, 1), undefined, "empty slot has no label");
	assert.equal(getSlotLabel(m, 3), undefined);
	assert.equal(setSlotLabel(m, 2, "Drop"), m, "same label is a no-op");
	assert.equal(setSlotLabel(m, 9, "nope"), m, "cannot label an empty slot");
	const plain = setSlot(emptyMarks(), 2, 10);
	assert.equal(setSlotLabel(plain, 2, undefined), plain, "clearing an unlabelled cue is a no-op");
	assert.equal("slotLabels" in setSlotLabel(m, 2, undefined), false, "clearing the last label drops the field");
	// Other edits carry the labels along
	const withMarker = addMarker(m, 20, "x");
	assert.equal(getSlotLabel(withMarker, 2), "Drop");
	assert.equal(getSlotLabel(moveMarker(withMarker, 0, 30), 2), "Drop");
	assert.equal(getSlotLabel(removeMarkerAt(withMarker, 0), 2), "Drop");
	assert.equal(getSlotLabel(setSlot(withMarker, 5, 99), 2), "Drop");
	// Clearing the slot drops its label; an all-empty label list is omitted again
	const cleared = clearSlot(m, 2);
	assert.equal(getSlotLabel(cleared, 2), undefined);
	assert.equal("slotLabels" in cleared, false);
	const long = setSlotLabel(m, 2, "x".repeat(50));
	assert.equal(getSlotLabel(long, 2)!.length, 32);
	// normalizeMarks reads slotLabels defensively
	const norm = normalizeMarks({ slots: [1, 2, 3], slotLabels: ["  intro ", "", 42], markers: [] });
	assert.equal(getSlotLabel(norm, 1), "intro");
	assert.equal(getSlotLabel(norm, 2), undefined);
	assert.equal(getSlotLabel(norm, 3), undefined);
	assert.equal("slotLabels" in normalizeMarks({ slots: [null], slotLabels: ["ghost"] }), false, "label on an empty slot is dropped");
});

test("promoteMarkers carries marker labels onto the new hot cues", () => {
	let m = setSlot(emptyMarks(), 2, 100);
	m = addMarker(m, 10, "drop");
	m = addMarker(m, 20);
	m = addMarker(m, 30, "outro");
	const next = promoteMarkers(m);
	assert.equal(getSlotLabel(next, 1), "drop");
	assert.equal(getSlotLabel(next, 3), undefined, "unlabelled marker gives an unlabelled cue");
	assert.equal(getSlotLabel(next, 4), "outro");
	assert.equal(getSlotLabel(next, 2), undefined);
	// Unlabelled promotion leaves no slotLabels field
	const bare = promoteMarkers(addMarker(setSlot(emptyMarks(), 2, 50), 10));
	assert.equal("slotLabels" in bare, false);
});

test("promoteMarkers fills the lowest free slots, earliest markers first, and leaves the rest", () => {
	// Slots 2 and 10 taken; markers at 5, 10, 20, 30 → slots 1, 3, 4, 5 fill earliest-first
	let m = setSlot(emptyMarks(), 2, 100);
	m = setSlot(m, 10, 110);
	m = addMarker(m, 30, "c");
	m = addMarker(m, 5, "a");
	m = addMarker(m, 20, "b");
	m = addMarker(m, 10, "aa");
	const next = promoteMarkers(m);
	assert.deepEqual(next.slots, [5, 100, 10, 20, 30, null, null, null, null, 110]);
	assert.deepEqual(next.markers, []);
	// No markers: returns the same object
	const noMarkers = setSlot(emptyMarks(), 1, 3);
	assert.equal(promoteMarkers(noMarkers), noMarkers);
	// More markers than free slots: earliest fill the gaps, the rest stay markers
	let few = emptyMarks();
	for (let s = 1; s <= 9; s++) few = setSlot(few, s, s * 10);
	few = addMarker(addMarker(addMarker(few, 50, "late"), 5, "early"), 20, "mid");
	const promoted = promoteMarkers(few);
	assert.equal(promoted.slots[9], 5, "only slot 10 is free, so the earliest marker takes it");
	assert.deepEqual(promoted.markers, [
		{ time: 20, label: "mid" },
		{ time: 50, label: "late" },
	]);
	// All slots full: no-op
	let full = emptyMarks();
	for (let s = 1; s <= SLOTS; s++) full = setSlot(full, s, s);
	const blocked = addMarker(full, 99, "x");
	assert.equal(promoteMarkers(blocked), blocked);
});

test("addLoop/removeLoop keep saved loops sorted, deduped and drop empty fields", () => {
	let marks = emptyMarks();
	marks = addLoop(marks, 30.0004, 45);
	marks = addLoop(marks, 10, 20);
	assert.deepEqual(marks.loops, [
		{ start: 10, end: 20 },
		{ start: 30, end: 45 },
	]);
	// duplicate and invalid bounds are no-ops
	assert.equal(addLoop(marks, 10, 20), marks);
	assert.equal(addLoop(marks, 20, 10), marks);
	marks = removeLoop(marks, 10, 20);
	assert.deepEqual(marks.loops, [{ start: 30, end: 45 }]);
	assert.equal(removeLoop(marks, 1, 2), marks);
	assert.equal(removeLoop(removeLoop(marks, 30, 45), 30, 45).loops, undefined);
});

test("marker and cue edits carry saved loops, and loops alone count as marks", () => {
	let marks = addLoop(addMarker(emptyMarks(), 10), 10, 30);
	marks = setSlot(marks, 1, 5);
	marks = setMarkerLabel(marks, 0, "A");
	marks = moveMarker(marks, 0, 12);
	marks = addMarker(marks, 40);
	marks = removeMarkerAt(marks, 1);
	assert.deepEqual(marks.loops, [{ start: 10, end: 30 }]);
	const loopsOnly = { ...emptyMarks(), loops: [{ start: 1, end: 2 }] };
	assert.equal(hasMarks(loopsOnly), true);
	assert.deepEqual(normalizeMarks(loopsOnly).loops, [{ start: 1, end: 2 }]);
	assert.deepEqual(normalizeMarks({ loops: [{ start: 5, end: 5 }, { start: 1, end: 2 }, { start: 1, end: 2 }, { start: "x", end: 2 }] }).loops, [{ start: 1, end: 2 }]);
});

test("nearestMark picks the closest mark, hot cue winning ties, and honours maxDistance", () => {
	let m = addMarker(emptyMarks(), 10);
	m = addMarker(m, 50);
	m = setSlot(m, 2, 50); // on top of the marker at 50
	assert.deepEqual(nearestMark(m, 49), { time: 50, slot: 2 });
	assert.deepEqual(nearestMark(m, 10.4), { time: 10, markerIndex: 0 });
	assert.deepEqual(nearestMark(m, 29), { time: 10, markerIndex: 0 }, "10 is closer than 50");
	assert.deepEqual(nearestMark(m, 30), { time: 50, slot: 2 }, "at a tie the hot cue wins");
	assert.equal(nearestMark(m, 100, 2), undefined, "nothing within 2 s");
	assert.deepEqual(nearestMark(m, 100, 55), { time: 50, slot: 2 });
	assert.equal(nearestMark(emptyMarks(), 0), undefined);
});
