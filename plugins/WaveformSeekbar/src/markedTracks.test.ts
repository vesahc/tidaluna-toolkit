import assert from "node:assert/strict";
import { test } from "node:test";

import { addMarker, buildMarkedRows, emptyMarks, filterMarkedRows, rowSummary, setSlot } from "./cues.ts";

test("buildMarkedRows lists only tracks with marks, sorted by title, with sorted chips", () => {
	let b = setSlot(emptyMarks(), 1, 42);
	b = addMarker(b, 10, "intro");
	b = addMarker(b, 30);
	let a = addMarker(emptyMarks(), 5);
	const rows = buildMarkedRows(
		{ "2": b, "1": a, "3": emptyMarks() },
		{ "2": { title: "zeta", artist: "Artist B", duration: 200 }, "1": { title: "Alpha", artist: "Artist A", duration: 100 } },
	);
	assert.deepEqual(
		rows.map((r) => r.title),
		["Alpha", "zeta"],
	);
	assert.equal(rows[0]!.id, "1");
	assert.equal(rows[0]!.duration, 100);
	const zeta = rows[1]!;
	assert.equal(zeta.artist, "Artist B");
	assert.deepEqual(zeta.chips, [
		{ kind: "marker", badge: "M1", time: 10, timeText: "0:10", label: "intro" },
		{ kind: "marker", badge: "M2", time: 30, timeText: "0:30" },
		{ kind: "slot", badge: "1", time: 42, timeText: "0:42" },
	]);
});

test("buildMarkedRows falls back for missing or blank metadata and broken marks", () => {
	const rows = buildMarkedRows(
		{ "99": { slots: [1, null], markers: [{ time: 2 }, { time: 3 }] }, "50": { markers: [{ time: 1 }] } },
		{ "99": { title: "   ", artist: "", duration: 0 }, "50": { title: "Known", duration: -5 } },
	);
	// "Known" sorts before the fallback "Track 99"
	assert.equal(rows[0]!.title, "Known");
	assert.equal(rows[0]!.duration, 0);
	assert.equal(rows[1]!.title, "Track 99");
	assert.equal(rows[1]!.artist, "");
	assert.equal(rows[1]!.duration, 0);
	assert.equal(rows[1]!.chips[0]!.kind, "slot", "cue at 1 s sorts before marker at 2 s");
	assert.equal(buildMarkedRows({}, {}).length, 0);
});

test("filterMarkedRows requires every token to match title, artist or id", () => {
	const rows = buildMarkedRows(
		{ "10": setSlot(emptyMarks(), 1, 1), "20": setSlot(emptyMarks(), 2, 2) },
		{ "10": { title: "Blue Monday" }, "20": { title: "New Dawn", artist: "Blue Sky" } },
	);
	assert.equal(filterMarkedRows(rows, "").length, 2);
	assert.equal(filterMarkedRows(rows, "  ").length, 2);
	assert.deepEqual(
		filterMarkedRows(rows, "blue").map((r) => r.id),
		["10", "20"],
	);
	assert.deepEqual(
		filterMarkedRows(rows, "blue monday").map((r) => r.id),
		["10"],
	);
	assert.deepEqual(
		filterMarkedRows(rows, "sky").map((r) => r.id),
		["20"],
	);
	assert.equal(filterMarkedRows(rows, "zzz").length, 0);
});

test("rowSummary counts cues and markers separately", () => {
	const rows = buildMarkedRows({ "1": { slots: [null, 5], markers: [{ time: 1 }, { time: 2 }] } }, { "1": { title: "T" } });
	assert.equal(rowSummary(rows[0]!), "1 cue · 2 markers");
	const onlyMarkers = buildMarkedRows({ "2": { markers: [{ time: 1 }] } }, { "2": { title: "T" } });
	assert.equal(rowSummary(onlyMarkers[0]!), "1 marker");
	assert.equal(rows[0]!.chips.length, 3);
});
